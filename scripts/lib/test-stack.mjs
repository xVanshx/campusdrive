/**
 * Test stack orchestrator used by `npm run test:api` and `npm run test:ui`.
 *
 * 1. resets the disposable local PostgreSQL database and applies migrations
 * 2. builds the real Next.js production bundle (test env baked for NEXT_PUBLIC_*)
 * 3. starts the test-only Supabase emulator (Auth + Storage) on 127.0.0.1:54321
 * 4. starts `next start` on 127.0.0.1:3100 against PostgreSQL + the emulator
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, openSync, closeSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const TEST_TMP = path.join(ROOT, '.tmp');
export const APP_PORT = 3100;
export const FAKE_PORT = 54321;
// The browser app is served on `localhost` (Next's middleware pins its internal
// requestURL hostname to localhost; using the same host keeps redirects and
// session cookies on one origin, exactly like local development).
export const APP_URL = `http://localhost:${APP_PORT}`;
export const FAKE_URL = `http://127.0.0.1:${FAKE_PORT}`;
export const TEST_DB_URL = 'postgresql://postgres@127.0.0.1:55432/campusdrive_test';
export const TEST_ANON_KEY = 'test-anon-key';
export const TEST_SERVICE_KEY = 'test-service-key';
export const EXPECTED_ROLL_NO = 'TEST-ROLL-1290';
export const EXPECTED_COMMIT = 'api-e2e-commit-7f3a9c2';

const NEXT_BIN = path.join(ROOT, 'node_modules', 'next', 'dist', 'bin', 'next');
const VITEST_BIN = path.join(ROOT, 'node_modules', 'vitest', 'vitest.mjs');

function portInUse(port) {
  return new Promise((resolve) => {
    const socket = net.connect({ port, host: '127.0.0.1' });
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('error', () => resolve(false));
  });
}

async function waitForHttp(url, timeoutMs, label, children) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    for (const child of children) {
      if (child.exitCode !== null) {
        throw new Error(`${label}: process exited early with code ${child.exitCode}. See logs in .tmp/`);
      }
    }
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(1500) });
      if (response.ok) return;
    } catch {
      // keep polling
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

function logFile(name) {
  mkdirSync(TEST_TMP, { recursive: true });
  const fd = openSync(path.join(TEST_TMP, name), 'a');
  return fd;
}

function killChild(child) {
  return new Promise((resolve) => {
    if (!child || child.exitCode !== null) return resolve();
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
    }, 4000);
    child.once('exit', () => {
      clearTimeout(timer);
      resolve();
    });
    child.kill('SIGTERM');
  });
}

export async function startTestStack({ build = true, resetDb = true, fakePort = FAKE_PORT, appPort = APP_PORT } = {}) {
  mkdirSync(TEST_TMP, { recursive: true });
  const appUrl = `http://localhost:${appPort}`;
  const fakeUrl = `http://127.0.0.1:${fakePort}`;

  for (const [port, label] of [[appPort, 'app'], [fakePort, 'fake Supabase']]) {
    if (await portInUse(port)) {
      throw new Error(`Port ${port} (${label}) is already in use. Stop the process using it and retry.`);
    }
  }

  if (resetDb) {
    const reset = spawnSync(process.execPath, ['scripts/local-db.mjs', 'reset', 'test'], { cwd: ROOT, stdio: 'inherit' });
    if (reset.status !== 0) throw new Error('Failed to reset the local test database.');
  }

  if (build) {
    console.log('\n[stack] Building Next.js production bundle (test env) ...');
    const buildResult = spawnSync(process.execPath, [NEXT_BIN, 'build'], {
      cwd: ROOT,
      stdio: 'inherit',
      env: {
        ...process.env,
        NEXT_TELEMETRY_DISABLED: '1',
        NEXT_PUBLIC_SUPABASE_URL: fakeUrl,
        NEXT_PUBLIC_SUPABASE_ANON_KEY: TEST_ANON_KEY,
        NEXT_PUBLIC_APP_URL: appUrl,
        // Never leak a real commit from the host shell into the test build.
        VERCEL_GIT_COMMIT_SHA: '',
        GIT_COMMIT_SHA: '',
      },
    });
    if (buildResult.status !== 0) throw new Error('Next.js build failed.');
  } else if (!existsSync(path.join(ROOT, '.next', 'BUILD_ID'))) {
    throw new Error('No production build found. Run without --skip-build first.');
  }

  const fakeLog = logFile('test-fake-supabase.log');
  const nextLog = logFile('test-next.log');

  const fake = spawn(process.execPath, ['tests/support/fake-supabase.mjs'], {
    cwd: ROOT,
    stdio: ['ignore', fakeLog, fakeLog],
    env: {
      ...process.env,
      FAKE_DB_URL: TEST_DB_URL,
      FAKE_APP_URL: appUrl,
      FAKE_SUPABASE_PORT: String(fakePort),
      FAKE_ANON_KEY: TEST_ANON_KEY,
      FAKE_SERVICE_KEY: TEST_SERVICE_KEY,
    },
  });

  const nextEnv = {
    ...process.env,
    NODE_ENV: 'production',
    NEXT_TELEMETRY_DISABLED: '1',
    NEXT_PUBLIC_SUPABASE_URL: fakeUrl,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: TEST_ANON_KEY,
    NEXT_PUBLIC_APP_URL: appUrl,
    SUPABASE_SERVICE_ROLE_KEY: TEST_SERVICE_KEY,
    DATABASE_URL: TEST_DB_URL,
    ROLL_NO: EXPECTED_ROLL_NO,
    VERCEL_GIT_COMMIT_SHA: EXPECTED_COMMIT,
  };

  const spawnNext = () => {
    const logFd = logFile('test-next.log');
    const child = spawn(process.execPath, [NEXT_BIN, 'start', '-p', String(appPort)], {
      cwd: ROOT,
      stdio: ['ignore', logFd, logFd],
      env: nextEnv,
    });
    closeFd(logFd);
    return child;
  };

  let next = spawnNext();
  closeFd(fakeLog);
  closeFd(nextLog);

  const stop = async () => {
    await Promise.all([killChild(next), killChild(fake)]);
  };

  /** Restart only the Next.js server: PostgreSQL and object storage keep their state. */
  const restartApp = async () => {
    await killChild(next);
    next = spawnNext();
    await waitForHttp(`${appUrl}/health`, 45000, 'Next.js server (restart)', [next, fake]);
  };

  try {
    await waitForHttp(`${fakeUrl}/__health`, 20000, 'fake Supabase', [fake]);
    await waitForHttp(`${appUrl}/health`, 45000, 'Next.js server', [next, fake]);
  } catch (error) {
    await stop();
    throw error;
  }

  return {
    appUrl,
    fakeUrl,
    dbUrl: TEST_DB_URL,
    rollNo: EXPECTED_ROLL_NO,
    commit: EXPECTED_COMMIT,
    fakePort,
    appPort,
    restartApp,
    stop,
  };
}

function closeFd(fd) {
  try {
    closeSync(fd);
  } catch {
    // ignore
  }
}

export function runVitest(args, extraEnv = {}) {
  return spawnSync(process.execPath, [VITEST_BIN, 'run', ...args], {
    cwd: ROOT,
    stdio: 'inherit',
    env: { ...process.env, NEXT_TELEMETRY_DISABLED: '1', ...extraEnv },
  });
}
