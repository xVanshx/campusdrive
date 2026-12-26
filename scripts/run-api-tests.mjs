#!/usr/bin/env node
/**
 * npm run test:api [-- --skip-build]
 *
 * Boots the isolated test stack (PostgreSQL + Supabase emulator + production
 * Next.js build) and runs the API/security test suite against it.
 */
import { runVitest, startTestStack } from './lib/test-stack.mjs';

const skipBuild = process.argv.includes('--skip-build');
let stack;
let exitCode = 1;

try {
  stack = await startTestStack({ build: !skipBuild, resetDb: true });
  console.log(`\n[api-tests] stack ready at ${stack.appUrl}\n`);
  const result = runVitest(['--config', 'vitest.api.config.ts'], {
    TEST_BASE_URL: stack.appUrl,
    FAKE_URL: stack.fakeUrl,
    TEST_DB_URL: stack.dbUrl,
    EXPECTED_ROLL_NO: stack.rollNo,
    EXPECTED_COMMIT: stack.commit,
  });
  exitCode = result.status ?? 1;
} catch (error) {
  console.error('\n[api-tests] failed to run:', error.message);
  exitCode = 1;
} finally {
  if (stack) await stack.stop();
}

process.exit(exitCode);
