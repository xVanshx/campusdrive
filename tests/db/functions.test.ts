import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type pg from 'pg';
import { normalizeInviteCode, sha256Hex } from '@/lib/crypto';
import {
  addMember,
  asAdmin,
  asRole,
  asUser,
  createAdminPool,
  createTenant,
  createUser,
  expectPgError,
  resetDatabase,
  seedFile,
} from './helpers';

let pool: pg.Pool;

beforeAll(() => {
  pool = createAdminPool();
});

afterAll(async () => {
  await pool.end();
});

beforeEach(async () => {
  await resetDatabase(pool);
});

async function setupTenant() {
  const suffix = randomUUID().slice(0, 8);
  const owner = await createUser(pool, { fullName: 'Owner', email: `owner-${suffix}@test.local` });
  const tenantId = await createTenant(pool, owner.id, `Alpha Club ${suffix}`, 'club');
  return { owner, tenantId };
}

async function insertInvite(options: {
  tenantId: string;
  createdBy: string;
  code: string;
  maxUses?: number;
  createdAgo?: string;
  expiresIn?: string;
  revoked?: boolean;
  role?: 'member';
}): Promise<string> {
  const createdAt = options.createdAgo ? `now() - interval '${options.createdAgo}'` : 'now()';
  const expiresIn = options.expiresIn ?? '1 day';
  const result = await pool.query<{ id: string }>(
    `insert into public.invitations (tenant_id, code_hash, role, created_by, max_uses, created_at, expires_at, revoked_at)
     values ($1, $2, 'member', $3, $4, ${createdAt}, now() + interval '${expiresIn}', ${options.revoked ? 'now()' : 'null'})
     returning id`,
    [options.tenantId, sha256Hex(normalizeInviteCode(options.code)), options.createdBy, options.maxUses ?? 1],
  );
  return result.rows[0].id;
}

async function redeem(userId: string, code: string, options: { commit?: boolean } = {}) {
  return asUser(
    pool,
    userId,
    async (tx) => {
      const result = await tx.query<{ status: string; tenant_id: string | null; tenant_name: string | null; role: string | null }>(
        `select status, tenant_id, tenant_name, role from public.app_redeem_invite($1)`,
        [sha256Hex(normalizeInviteCode(code))],
      );
      return result.rows[0];
    },
    { commit: options.commit ?? true },
  );
}

async function resolveAnonymous(token: string, options: { commit?: boolean } = {}) {
  return asRole(
    pool,
    'campusdrive_app',
    null,
    async (tx) => {
      const result = await tx.query(
        `select status, share_link_id, tenant_id, file_id, file_name, mime_type, size_bytes::text as size_bytes,
                bucket, object_path, expires_at
           from public.app_resolve_share_link($1)`,
        [sha256Hex(token)],
      );
      return result.rows[0];
    },
    { commit: options.commit ?? false },
  );
}

async function seedShareLink(options: {
  tenantId: string;
  fileId: string;
  createdBy: string;
  token: string;
  state?: 'active' | 'expired' | 'revoked';
}): Promise<string> {
  const state = options.state ?? 'active';
  const createdAgo = state === 'expired' ? `now() - interval '20 minutes'` : 'now()';
  const expiresAt = state === 'expired' ? `now() - interval '10 minutes'` : `now() + interval '10 minutes'`;
  const result = await pool.query<{ id: string }>(
    `insert into public.share_links (tenant_id, file_id, token_hash, created_by, created_at, expires_at, revoked_at)
     values ($1, $2, $3, $4, ${createdAgo}, ${expiresAt}, ${state === 'revoked' ? 'now()' : 'null'})
     returning id`,
    [options.tenantId, options.fileId, sha256Hex(options.token), options.createdBy],
  );
  return result.rows[0].id;
}

describe('app_redeem_invite', () => {
  it('atomically joins a workspace, consumes one use and records the member_joined event', async () => {
    const { owner, tenantId } = await setupTenant();
    const joiner = await createUser(pool, { fullName: 'New Member', email: `join-${randomUUID().slice(0, 8)}@test.local` });
    const code = 'ABCD-EFGH-JKLM-NPQR';
    const inviteId = await insertInvite({ tenantId, createdBy: owner.id, code, maxUses: 1 });

    const first = await redeem(joiner.id, code);
    expect(first).toEqual({
      status: 'joined',
      tenant_id: tenantId,
      tenant_name: expect.stringMatching(/^Alpha Club/),
      role: 'member',
    });

    const membership = await pool.query(`select role from public.tenant_members where tenant_id = $1 and user_id = $2`, [tenantId, joiner.id]);
    expect(membership.rows[0]).toEqual({ role: 'member' });
    const invite = await pool.query(`select used_count, max_uses from public.invitations where id = $1`, [inviteId]);
    expect(invite.rows[0]).toEqual({ used_count: 1, max_uses: 1 });
    const activity = await pool.query(`select action, user_id from public.activity_logs where tenant_id = $1 and user_id = $2`, [tenantId, joiner.id]);
    expect(activity.rows).toEqual([{ action: 'member_joined', user_id: joiner.id }]);

    // Redeeming again reports already_member without consuming the invite.
    const second = await redeem(joiner.id, code);
    expect(second.status).toBe('already_member');
    expect(second.tenant_id).toBe(tenantId);
    expect((await pool.query(`select used_count from public.invitations where id = $1`, [inviteId])).rows[0].used_count).toBe(1);

    // A different user finds the single-use code exhausted.
    const other = await createUser(pool);
    const third = await redeem(other.id, code);
    expect(third.status).toBe('exhausted');
    const otherMembership = await pool.query(`select 1 from public.tenant_members where tenant_id = $1 and user_id = $2`, [tenantId, other.id]);
    expect(otherMembership.rowCount).toBe(0);
  });

  it('accepts codes typed in lower case or with extra separators', async () => {
    const { owner, tenantId } = await setupTenant();
    const joiner = await createUser(pool);
    const code = 'WXYZ-2345-6789-ABCD';
    await insertInvite({ tenantId, createdBy: owner.id, code });
    const result = await redeem(joiner.id, '  wxyz 2345-6789 abcd ');
    expect(result.status).toBe('joined');
  });

  it('rejects unknown, expired, revoked and exhausted codes without creating a membership', async () => {
    const { owner, tenantId } = await setupTenant();
    const joiner = await createUser(pool);
    const { randomBytes } = await import('node:crypto');
    const unknownCode = randomBytes(16).toString('hex');

    expect((await redeem(joiner.id, unknownCode)).status).toBe('invalid');

    const expiredCode = 'EXPD-EXPD-EXPD-EXPD';
    await insertInvite({ tenantId, createdBy: owner.id, code: expiredCode, createdAgo: '2 hours', expiresIn: '-1 hour' });
    expect((await redeem(joiner.id, expiredCode)).status).toBe('expired');

    const revokedCode = 'RVKD-RVKD-RVKD-RVKD';
    await insertInvite({ tenantId, createdBy: owner.id, code: revokedCode, revoked: true });
    expect((await redeem(joiner.id, revokedCode)).status).toBe('revoked');

    const exhaustedCode = 'USED-USED-USED-USED';
    await insertInvite({ tenantId, createdBy: owner.id, code: exhaustedCode, maxUses: 1 });
    await asAdmin(pool, async (tx) => {
      await tx.query(`update public.invitations set used_count = 1 where code_hash = $1`, [sha256Hex(normalizeInviteCode(exhaustedCode))]);
    });
    expect((await redeem(joiner.id, exhaustedCode)).status).toBe('exhausted');

    const membership = await pool.query(`select 1 from public.tenant_members where tenant_id = $1 and user_id = $2`, [tenantId, joiner.id]);
    expect(membership.rowCount).toBe(0);
  });

  it('honours multi-use codes up to max_uses', async () => {
    const { owner, tenantId } = await setupTenant();
    const code = 'MULT-IUSE-CODE-2345';
    await insertInvite({ tenantId, createdBy: owner.id, code, maxUses: 3 });
    const statuses: string[] = [];
    for (let i = 0; i < 4; i += 1) {
      const user = await createUser(pool);
      statuses.push((await redeem(user.id, code)).status);
    }
    expect(statuses).toEqual(['joined', 'joined', 'joined', 'exhausted']);
    const invite = await pool.query(`select used_count from public.invitations where code_hash = $1`, [
      sha256Hex(normalizeInviteCode(code)),
    ]);
    expect(invite.rows[0].used_count).toBe(3);
  });

  it('never exceeds max_uses under concurrent redemptions', async () => {
    const { owner, tenantId } = await setupTenant();
    const code = 'RACE-COND-CODE-2345';
    const inviteId = await insertInvite({ tenantId, createdBy: owner.id, code, maxUses: 1 });
    const users = await Promise.all([createUser(pool), createUser(pool), createUser(pool)]);

    const results = await Promise.all(users.map((user) => redeem(user.id, code)));
    const statuses = results.map((r) => r.status).sort();
    expect(statuses).toEqual(['exhausted', 'exhausted', 'joined']);

    const invite = await pool.query(`select used_count from public.invitations where id = $1`, [inviteId]);
    expect(invite.rows[0].used_count).toBe(1);
    const members = await pool.query(`select count(*)::int as count from public.tenant_members where tenant_id = $1 and role = 'member'`, [tenantId]);
    expect(members.rows[0].count).toBe(1);
  });
});

describe('app_resolve_share_link / app_record_share_download', () => {
  async function setupShare(state: 'active' | 'expired' | 'revoked' = 'active') {
    const { owner, tenantId } = await setupTenant();
    const file = await seedFile(pool, {
      tenantId,
      userId: owner.id,
      name: 'minutes.pdf',
      sha256: 'a'.repeat(64),
      sizeBytes: 1234,
    });
    const token = `public-share-token-${randomUUID()}`;
    const linkId = await seedShareLink({ tenantId, fileId: file.fileId, createdBy: owner.id, token, state });
    return { owner, tenantId, file, token, linkId };
  }

  it('returns file details only for an active link', async () => {
    const { tenantId, file, token, linkId } = await setupShare('active');
    const resolved = await resolveAnonymous(token);
    expect(resolved).toMatchObject({
      status: 'ok',
      share_link_id: linkId,
      tenant_id: tenantId,
      file_id: file.fileId,
      file_name: 'minutes.pdf',
      mime_type: 'application/pdf',
      size_bytes: '1234',
      bucket: 'campusdrive',
      object_path: file.objectPath,
    });
    expect(resolved.expires_at).toBeTruthy();
  });

  it('never leaks file details for unknown, expired or revoked tokens', async () => {
    const { owner, tenantId } = await setupTenant();
    const file = await seedFile(pool, { tenantId, userId: owner.id, name: 'secret-plan.pdf', sha256: 'b'.repeat(64), sizeBytes: 99 });
    const expiredToken = 'expired-token-value';
    const revokedToken = 'revoked-token-value';
    await seedShareLink({ tenantId, fileId: file.fileId, createdBy: owner.id, token: expiredToken, state: 'expired' });
    await seedShareLink({ tenantId, fileId: file.fileId, createdBy: owner.id, token: revokedToken, state: 'revoked' });

    for (const [token, expected] of [
      [expiredToken, 'expired'],
      [revokedToken, 'revoked'],
      ['completely-unknown-token', 'not_found'],
    ] as const) {
      const resolved = await resolveAnonymous(token);
      expect(resolved.status).toBe(expected);
      expect(resolved.file_name).toBeNull();
      expect(resolved.file_id).toBeNull();
      expect(resolved.object_path).toBeNull();
      expect(resolved.share_link_id).toBeNull();
    }
  });

  it('counts a download and appends an anonymous download activity event', async () => {
    const { tenantId, file, token, linkId } = await setupShare('active');
    const resolved = await resolveAnonymous(token, { commit: true });
    expect(resolved.status).toBe('ok');

    const recorded = await asRole(
      pool,
      'campusdrive_app',
      null,
      async (tx) => (await tx.query(`select public.app_record_share_download($1) as ok`, [linkId])).rows[0].ok,
      { commit: true },
    );
    expect(recorded).toBe(true);

    const link = await pool.query(`select access_count, last_accessed_at from public.share_links where id = $1`, [linkId]);
    expect(link.rows[0].access_count).toBe(1);
    expect(link.rows[0].last_accessed_at).toBeTruthy();

    const activity = await pool.query(
      `select action, user_id, file_id, metadata from public.activity_logs where tenant_id = $1 and action = 'download'`,
      [tenantId],
    );
    expect(activity.rows).toHaveLength(1);
    expect(activity.rows[0].user_id).toBeNull();
    expect(activity.rows[0].file_id).toBe(file.fileId);
    expect(activity.rows[0].metadata).toMatchObject({ via: 'share_link', shareLinkId: linkId, fileName: 'minutes.pdf' });
  });

  it('refuses to record downloads for expired or revoked links', async () => {
    const expired = await setupShare('expired');
    const revoked = await setupShare('revoked');
    for (const link of [expired, revoked]) {
      const ok = await asRole(
        pool,
        'campusdrive_app',
        null,
        async (tx) => (await tx.query(`select public.app_record_share_download($1) as ok`, [link.linkId])).rows[0].ok,
        { commit: true },
      );
      expect(ok).toBe(false);
      const row = await pool.query(`select access_count from public.share_links where id = $1`, [link.linkId]);
      expect(row.rows[0].access_count).toBe(0);
    }
  });
});

describe('app_rate_limit', () => {
  async function hit(key: string, limit: number, windowSeconds: number): Promise<boolean> {
    return asRole(
      pool,
      'campusdrive_app',
      null,
      async (tx) => (await tx.query(`select public.app_rate_limit($1, $2, $3) as allowed`, [key, limit, windowSeconds])).rows[0].allowed,
      { commit: true },
    );
  }

  it('allows up to the limit per window, then blocks until the window resets', async () => {
    expect(await hit('test:key', 1, 60)).toBe(true);
    expect(await hit('test:key', 1, 60)).toBe(false);

    // Rewind the window to simulate time passing.
    await pool.query(`update public.rate_limits set window_start = now() - interval '2 minutes' where key = 'test:key'`);
    expect(await hit('test:key', 1, 60)).toBe(true);
    expect(await hit('test:key', 1, 60)).toBe(false);
  });

  it('keys are independent and invalid limits always deny', async () => {
    expect(await hit('key:a', 1, 60)).toBe(true);
    expect(await hit('key:a', 1, 60)).toBe(false);
    expect(await hit('key:b', 1, 60)).toBe(true);
    expect(await hit('key:zero', 0, 60)).toBe(false);
    expect(await hit('key:negative', -5, 60)).toBe(false);
  });
});

describe('triggers and constraints', () => {
  it('maintains storage_objects.ref_count from file_versions inserts and deletes', async () => {
    const { owner, tenantId } = await setupTenant();
    const objectId = randomUUID();
    const objectPath = `test/${tenantId}/objects/${objectId}`;
    const fileId = randomUUID();

    await asAdmin(pool, async (tx) => {
      await tx.query(
        `insert into public.storage_objects (id, tenant_id, sha256, size_bytes, mime_type, object_path)
         values ($1, $2, $3, 100, 'application/pdf', $4)`,
        [objectId, tenantId, 'c'.repeat(64), objectPath],
      );
      await tx.query(
        `insert into public.files (id, tenant_id, name, name_normalized, mime_type, size_bytes, sha256, uploaded_by)
         values ($1, $2, 'doc.pdf', 'doc.pdf', 'application/pdf', 100, $3, $4)`,
        [fileId, tenantId, 'c'.repeat(64), owner.id],
      );
      const refCount = async () =>
        (await tx.query(`select ref_count from public.storage_objects where id = $1`, [objectId])).rows[0].ref_count;
      expect(await refCount()).toBe(0);

      const insertVersion = (number: number) =>
        tx.query(
          `insert into public.file_versions (file_id, tenant_id, version_number, storage_object_id, size_bytes, mime_type, sha256, uploaded_by)
           values ($1, $2, $3, $4, 100, 'application/pdf', $5, $6)`,
          [fileId, tenantId, number, objectId, 'c'.repeat(64), owner.id],
        );

      await insertVersion(1);
      expect(await refCount()).toBe(1);
      await insertVersion(2);
      expect(await refCount()).toBe(2);
      await tx.query(`delete from public.file_versions where file_id = $1 and version_number = 1`, [fileId]);
      expect(await refCount()).toBe(1);
      await tx.query(`delete from public.file_versions where file_id = $1 and version_number = 2`, [fileId]);
      expect(await refCount()).toBe(0);

      await expectPgError(tx.query(`update public.storage_objects set ref_count = -1 where id = $1`, [objectId]), '23514');
    });
  });

  it('forces the 15 MB quota and keeps it immutable', async () => {
    const owner = await createUser(pool);
    const result = await pool.query<{ id: string; quota_bytes: string }>(
      `insert into public.tenants (name, type, quota_bytes, created_by) values ('Quota Check', 'club', 1, $1) returning id, quota_bytes::text as quota_bytes`,
      [owner.id],
    );
    expect(result.rows[0].quota_bytes).toBe('15728640');
    await pool.query(`update public.tenants set quota_bytes = 999999 where id = $1`, [result.rows[0].id]);
    const after = await pool.query(`select quota_bytes::text as quota_bytes from public.tenants where id = $1`, [result.rows[0].id]);
    expect(after.rows[0].quota_bytes).toBe('15728640');
  });

  it('rejects storage objects whose only version belongs to another tenant', async () => {
    const a = await setupTenant();
    const b = await setupTenant();
    const otherFile = await seedFile(pool, { tenantId: b.tenantId, userId: b.owner.id, name: 'b.pdf', sha256: 'd'.repeat(64), sizeBytes: 50 });
    await expectPgError(
      pool.query(
        `insert into public.file_versions (file_id, tenant_id, version_number, storage_object_id, size_bytes, mime_type, sha256, uploaded_by)
         values ($1, $2, 2, $3, 50, 'application/pdf', $4, $5)`,
        [otherFile.fileId, a.tenantId, otherFile.objectId, 'd'.repeat(64), a.owner.id],
      ),
      '23503',
    ).catch((error) => {
      throw error;
    });
    await addMember(pool, a.tenantId, (await createUser(pool)).id, 'member');
  });
});
