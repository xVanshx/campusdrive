#!/usr/bin/env node
/**
 * Local PostgreSQL helper for development and automated tests.
 *
 *   node scripts/local-db.mjs start            boot a throwaway cluster (.tmp/pgdata, port 55432)
 *   node scripts/local-db.mjs stop
 *   node scripts/local-db.mjs status
 *   node scripts/local-db.mjs reset <dev|test> recreate a database, load the Supabase auth stub
 *                                              and apply all migrations
 *   node scripts/local-db.mjs psql <dev|test>  open psql against it
 *
 * This is a convenience for offline verification only. CampusDrive itself never
 * uses a local database in production: it always connects to Supabase PostgreSQL.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmpDir = path.join(root, '.tmp');
const dataDir = path.join(tmpDir, 'pgdata');
const logFile = path.join(tmpDir, 'pg.log');
const port = process.env.LOCAL_PG_PORT || '55432';
const host = '127.0.0.1';

const DBS = {
  dev: 'campusdrive_dev',
  test: 'campusdrive_test',
};

function pgBin(name) {
  const candidates = [
    process.env.PG_BIN,
    '/opt/homebrew/opt/postgresql@16/bin',
    '/opt/homebrew/bin',
    '/usr/local/bin',
    '/usr/lib/postgresql/16/bin',
  ].filter(Boolean);
  for (const dir of candidates) {
    const candidate = path.join(dir, name);
    if (existsSync(candidate)) return candidate;
  }
  return name; // fall back to PATH
}

function run(bin, args, options = {}) {
  return spawnSync(pgBin(bin), args, { stdio: 'inherit', ...options });
}

function isRunning() {
  if (!existsSync(path.join(dataDir, 'postmaster.pid'))) return false;
  const result = run('pg_ctl', ['-D', dataDir, 'status'], { stdio: 'ignore' });
  return result.status === 0;
}

function initCluster() {
  mkdirSync(tmpDir, { recursive: true });
  if (existsSync(dataDir)) return;
  console.log('Initialising local PostgreSQL cluster in .tmp/pgdata ...');
  const result = run('initdb', ['-D', dataDir, '-U', 'postgres', '--auth=trust', '--encoding=UTF8', '--locale=C']);
  if (result.status !== 0) {
    console.error('initdb failed. Is PostgreSQL installed? (brew install postgresql@16)');
    process.exit(1);
  }
}

function start() {
  initCluster();
  if (isRunning()) {
    console.log(`Local PostgreSQL already running on ${host}:${port}`);
  } else {
    const result = run('pg_ctl', [
      '-D', dataDir,
      '-l', logFile,
      '-o', `-p ${port} -k ${tmpDir} -c listen_addresses=${host}`,
      'start',
    ]);
    if (result.status !== 0) {
      console.error(`Could not start PostgreSQL. See ${logFile}`);
      process.exit(1);
    }
  }
  for (const db of Object.values(DBS)) {
    const exists = run('psql', ['-h', host, '-p', port, '-U', 'postgres', '-d', 'postgres', '-tAc', `select 1 from pg_database where datname='${db}'`], { stdio: 'pipe', encoding: 'utf8' });
    if (exists.stdout.trim() !== '1') {
      run('createdb', ['-h', host, '-p', port, '-U', 'postgres', db]);
    }
  }
  console.log(`DATABASE_URL=postgresql://postgres@${host}:${port}/${DBS.dev}`);
  console.log(`Test database: postgresql://postgres@${host}:${port}/${DBS.test}`);
}

function stop() {
  if (!existsSync(dataDir)) return;
  run('pg_ctl', ['-D', dataDir, 'stop', '-m', 'fast']);
}

function status() {
  console.log(isRunning() ? `running on ${host}:${port}` : 'stopped');
}

function reset(target = 'test') {
  const db = DBS[target];
  if (!db) {
    console.error(`Unknown database "${target}". Use "dev" or "test".`);
    process.exit(1);
  }
  start();
  run('dropdb', ['-h', host, '-p', port, '-U', 'postgres', '--if-exists', '--force', db]);
  run('createdb', ['-h', host, '-p', port, '-U', 'postgres', db]);
  const stub = run('psql', ['-v', 'ON_ERROR_STOP=1', '-h', host, '-p', port, '-U', 'postgres', '-d', db, '-f', path.join(root, 'scripts', 'sql', 'local-bootstrap.sql')], { stdio: 'inherit' });
  if (stub.status !== 0) process.exit(1);
  const dbUrl = `postgresql://postgres@${host}:${port}/${db}`;
  const migrate = run('node', [path.join(root, 'scripts', 'migrate.mjs'), `--url=${dbUrl}`]);
  if (migrate.status !== 0) process.exit(1);
  console.log(`\n${target} database ready: ${dbUrl}`);
}

const [command, arg] = process.argv.slice(2);
switch (command) {
  case 'start':
    start();
    break;
  case 'stop':
    stop();
    break;
  case 'status':
    status();
    break;
  case 'reset':
    reset(arg);
    break;
  case 'psql': {
    const db = DBS[arg || 'dev'];
    const result = run('psql', ['-h', host, '-p', port, '-U', 'postgres', '-d', db]);
    process.exit(result.status ?? 0);
    break;
  }
  default:
    console.log('Usage: node scripts/local-db.mjs <start|stop|status|reset dev|reset test|psql dev|psql test>');
}
