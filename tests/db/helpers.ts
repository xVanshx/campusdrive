import { randomUUID } from 'node:crypto';
import pg from 'pg';

export const TEST_DB_URL =
  process.env.TEST_DATABASE_URL || 'postgresql://postgres@127.0.0.1:55432/campusdrive_test';

export function createAdminPool(): pg.Pool {
  return new pg.Pool({ connectionString: TEST_DB_URL, max: 4 });
}

export async function resetDatabase(pool: pg.Pool): Promise<void> {
  await pool.query(`
    truncate table
      public.activity_logs,
      public.share_links,
      public.file_versions,
      public.files,
      public.storage_objects,
      public.invitations,
      public.tenant_members,
      public.storage_usage_history,
      public.tenants,
      public.rate_limits,
      public.profiles
    restart identity cascade
  `);
  await pool.query('delete from auth.users');
}

export async function createUser(
  pool: pg.Pool,
  options: { email?: string; fullName?: string } = {},
): Promise<{ id: string; email: string }> {
  const email = options.email ?? `user-${randomUUID().slice(0, 8)}@test.local`;
  const fullName = options.fullName ?? 'Test User';
  const result = await pool.query<{ id: string }>(
    `insert into auth.users (email, raw_user_meta_data) values ($1, $2::jsonb) returning id`,
    [email, JSON.stringify({ full_name: fullName })],
  );
  return { id: result.rows[0].id, email };
}

export async function createTenant(
  pool: pg.Pool,
  ownerId: string,
  name = 'Test Workspace',
  type: 'club' | 'department' | 'society' | 'other' = 'club',
): Promise<string> {
  const result = await pool.query<{ id: string }>(
    `insert into public.tenants (name, type, created_by) values ($1, $2, $3) returning id`,
    [name, type, ownerId],
  );
  const tenantId = result.rows[0].id;
  await pool.query(`insert into public.tenant_members (tenant_id, user_id, role) values ($1, $2, 'owner')`, [
    tenantId,
    ownerId,
  ]);
  return tenantId;
}

export async function addMember(pool: pg.Pool, tenantId: string, userId: string, role: 'owner' | 'member' = 'member') {
  await pool.query(`insert into public.tenant_members (tenant_id, user_id, role) values ($1, $2, $3)`, [
    tenantId,
    userId,
    role,
  ]);
}

export type SeededFile = {
  fileId: string;
  versionId: string;
  objectId: string;
  objectPath: string;
  sha256: string;
};

export async function seedFile(
  pool: pg.Pool,
  options: { tenantId: string; userId: string; name: string; sha256: string; sizeBytes: number; mime?: string },
): Promise<SeededFile> {
  const objectId = randomUUID();
  const objectPath = `test/${options.tenantId}/objects/${objectId}`;
  const mime = options.mime ?? 'application/pdf';
  await pool.query(
    `insert into public.storage_objects (id, tenant_id, sha256, size_bytes, mime_type, bucket, object_path)
     values ($1, $2, $3, $4, $5, 'campusdrive', $6)`,
    [objectId, options.tenantId, options.sha256, options.sizeBytes, mime, objectPath],
  );
  const file = await pool.query<{ id: string }>(
    `insert into public.files (tenant_id, name, name_normalized, mime_type, size_bytes, sha256, current_version_number, uploaded_by)
     values ($1, $2, $3, $4, $5, $6, 1, $7) returning id`,
    [options.tenantId, options.name, options.name.toLowerCase(), mime, options.sizeBytes, options.sha256, options.userId],
  );
  const fileId = file.rows[0].id;
  const version = await pool.query<{ id: string }>(
    `insert into public.file_versions (file_id, tenant_id, version_number, storage_object_id, size_bytes, mime_type, sha256, uploaded_by)
     values ($1, $2, 1, $3, $4, $5, $6, $7) returning id`,
    [fileId, options.tenantId, objectId, options.sizeBytes, mime, options.sha256, options.userId],
  );
  return { fileId, versionId: version.rows[0].id, objectId, objectPath, sha256: options.sha256 };
}

export async function claimSettings(client: pg.PoolClient, userId: string | null): Promise<void> {
  if (userId) {
    await client.query(`select set_config('request.jwt.claims', $1, true)`, [
      JSON.stringify({ sub: userId, role: 'authenticated', aud: 'authenticated' }),
    ]);
    await client.query(`select set_config('request.jwt.claim.sub', $1, true)`, [userId]);
  } else {
    await client.query(`select set_config('request.jwt.claims', '', true)`);
    await client.query(`select set_config('request.jwt.claim.sub', '', true)`);
  }
}

/**
 * Run a function inside a transaction as `campusdrive_app` with the user's JWT
 * claims (identical to the app's withUser()). Rolls back by default.
 */
export async function asUser<T>(
  pool: pg.Pool,
  userId: string,
  fn: (client: pg.PoolClient) => Promise<T>,
  options: { commit?: boolean } = {},
): Promise<T> {
  return asRole(pool, 'campusdrive_app', userId, fn, options);
}

export async function asRole<T>(
  pool: pg.Pool,
  role: 'campusdrive_app' | 'authenticated' | 'anon',
  userId: string | null,
  fn: (client: pg.PoolClient) => Promise<T>,
  options: { commit?: boolean } = {},
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('begin');
    await client.query(`set local role ${role}`);
    await claimSettings(client, userId);
    const result = await fn(client);
    await client.query(options.commit ? 'commit' : 'rollback');
    return result;
  } catch (error) {
    await client.query('rollback').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

/** Run SQL as a privileged (table owner) connection without RLS. */
export async function asAdmin<T>(pool: pg.Pool, fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('begin');
    const result = await fn(client);
    await client.query('commit');
    return result;
  } catch (error) {
    await client.query('rollback').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

/** Expect a promise to reject with a PostgreSQL error (optionally of a given code). */
export async function expectPgError(promise: Promise<unknown>, code?: string): Promise<pg.DatabaseError> {
  try {
    await promise;
  } catch (error) {
    const pgError = error as pg.DatabaseError;
    if (code && pgError.code !== code) {
      throw new Error(`Expected PostgreSQL error code ${code}, received ${pgError.code}: ${pgError.message}`);
    }
    return pgError;
  }
  throw new Error('Expected the database operation to fail, but it succeeded.');
}

export const ALL_TABLES = [
  'profiles',
  'tenants',
  'tenant_members',
  'invitations',
  'storage_objects',
  'files',
  'file_versions',
  'share_links',
  'activity_logs',
  'storage_usage_history',
  'rate_limits',
] as const;
