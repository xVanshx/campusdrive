import { Pool, type PoolClient } from 'pg';
import { normalizePgConnectionString } from './connection-string';

/**
 * PostgreSQL access for CampusDrive (Supabase Postgres).
 *
 * In production DATABASE_URL points at Supabase's transaction-mode pooler
 * (Supavisor, port 6543); locally it points at a plain PostgreSQL instance.
 * The pool is cached on globalThis so serverless instances reuse connections.
 */
const globalForDb = globalThis as unknown as { __campusdrivePool?: Pool };

function isLocalConnectionString(connectionString: string): boolean {
  return /(^|[/@])(localhost|127\.0\.0\.1|\[::1\])([:/]|$)/.test(connectionString);
}

export function getPool(): Pool {
  if (!globalForDb.__campusdrivePool) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) {
      throw new Error('DATABASE_URL is not configured.');
    }
    const local = isLocalConnectionString(connectionString) || /sslmode=disable/.test(connectionString);
    const pool = new Pool({
      // `pg` >= 8.16 treats sslmode=require as verify-full; see the helper for
      // why Supabase's pooler URL needs libpq-compatible semantics.
      connectionString: normalizePgConnectionString(connectionString),
      max: Number(process.env.DATABASE_POOL_MAX ?? 3),
      idleTimeoutMillis: 10_000,
      connectionTimeoutMillis: 10_000,
      allowExitOnIdle: true,
      // Supabase presents its own CA; node-postgres needs this for the pooler.
      ssl: local ? false : { rejectUnauthorized: false },
    });
    pool.on('error', (error) => {
      // Do not crash the serverless instance on an idle client error.
      console.error('[db] idle client error:', error.message);
    });
    globalForDb.__campusdrivePool = pool;
  }
  return globalForDb.__campusdrivePool;
}

export type Tx = PoolClient;

/**
 * Run `fn` inside a transaction as the unprivileged `campusdrive_app` role with
 * the user's JWT claims set, so PostgreSQL Row Level Security applies to every
 * statement. SET LOCAL and set_config(..., true) are scoped to the transaction.
 */
async function runScoped<T>(userId: string | null, fn: (tx: Tx) => Promise<T>): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    await client.query('SET LOCAL ROLE campusdrive_app');
    if (userId) {
      await client.query(`SELECT set_config('request.jwt.claims', $1, true)`, [
        JSON.stringify({ sub: userId, role: 'authenticated', aud: 'authenticated' }),
      ]);
      await client.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [userId]);
    } else {
      await client.query(`SELECT set_config('request.jwt.claims', '', true)`);
      await client.query(`SELECT set_config('request.jwt.claim.sub', '', true)`);
    }
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // connection may already be gone; the original error is more useful
    }
    throw error;
  } finally {
    client.release();
  }
}

/** Authenticated, RLS-enforced transaction. */
export function withUser<T>(userId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return runScoped(userId, fn);
}

/**
 * Anonymous, RLS-enforced transaction (no JWT claims). Used by the public share
 * link route: RLS hides every tenant table, and only two narrow SECURITY
 * DEFINER functions are executable for resolving/recording a share link.
 */
export function withAnonymous<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  return runScoped(null, fn);
}

/** Simple liveness probe used by /health. Returns latency in ms or null. */
export async function pingDatabase(timeoutMs = 2500): Promise<number | null> {
  const started = Date.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const probe = getPool().query('select 1 as ok');
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('database ping timeout')), timeoutMs);
    });
    await Promise.race([probe, timeout]);
    return Date.now() - started;
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}
