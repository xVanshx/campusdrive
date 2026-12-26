#!/usr/bin/env node
/**
 * npm run test:ui [-- --skip-build] [-- --grep <pattern>]
 *
 * Boots the isolated test stack and runs the Playwright browser tests against
 * the production Next.js build.
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { ROOT, startTestStack } from './lib/test-stack.mjs';

const passthrough = process.argv.slice(2);
const skipBuild = passthrough.includes('--skip-build');
const forwarded = passthrough.filter((arg) => arg !== '--skip-build');

let stack;
let exitCode = 1;

try {
  stack = await startTestStack({ build: !skipBuild, resetDb: true });
  console.log(`\n[ui-tests] stack ready at ${stack.appUrl}\n`);
  const playwrightBin = path.join(ROOT, 'node_modules', '@playwright', 'test', 'cli.js');
  const result = spawnSync(process.execPath, [playwrightBin, 'test', ...forwarded], {
    cwd: ROOT,
    stdio: 'inherit',
    env: {
      ...process.env,
      TEST_BASE_URL: stack.appUrl,
      FAKE_URL: stack.fakeUrl,
      TEST_DB_URL: stack.dbUrl,
      EXPECTED_ROLL_NO: stack.rollNo,
      EXPECTED_COMMIT: stack.commit,
    },
  });
  exitCode = result.status ?? 1;
} catch (error) {
  console.error('\n[ui-tests] failed to run:', error.message);
  exitCode = 1;
} finally {
  if (stack) await stack.stop();
}

process.exit(exitCode);
