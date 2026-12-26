import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/**
 * Prepare a disposable PostgreSQL database for the DB-level tests.
 * Default: boot/reset the local throwaway cluster via scripts/local-db.mjs.
 * Custom: set TEST_DATABASE_URL (localhost only unless ALLOW_REMOTE_DB_TESTS=1).
 */
export default async function globalSetup() {
  const custom = process.env.TEST_DATABASE_URL;
  if (custom) {
    const isLocal = /(^|[/@])(localhost|127\.0\.0\.1|\[::1\])([:/]|$)/.test(custom);
    if (!isLocal && process.env.ALLOW_REMOTE_DB_TESTS !== '1') {
      throw new Error(
        'Refusing to run destructive DB tests against a remote database. Set ALLOW_REMOTE_DB_TESTS=1 only if you are sure TEST_DATABASE_URL is a disposable test project.',
      );
    }
    // Make sure the schema is current.
    execFileSync(process.execPath, [path.join(root, 'scripts', 'migrate.mjs'), `--url=${custom}`], { stdio: 'inherit' });
    return;
  }

  execFileSync(process.execPath, [path.join(root, 'scripts', 'local-db.mjs'), 'reset', 'test'], { stdio: 'inherit' });
}
