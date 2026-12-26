import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type pg from 'pg';
import {
  ALL_TABLES,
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

const hx = (char: string) => char.repeat(64);

let pool: pg.Pool;

type World = {
  ownerA: { id: string; email: string };
  memberA: { id: string; email: string };
  ownerB: { id: string; email: string };
  outsider: { id: string; email: string };
  tenantA: string;
  tenantB: string;
  fileA: { fileId: string; versionId: string; objectId: string; objectPath: string; sha256: string };
  fileB: { fileId: string; versionId: string; objectId: string; objectPath: string; sha256: string };
  linkAId: string;
  linkBId: string;
  inviteAId: string;
  activityAId: string;
};

async function seedWorld(): Promise<World> {
  const ownerA = await createUser(pool, { fullName: 'Owner Alpha', email: 'owner-a@test.local' });
  const memberA = await createUser(pool, { fullName: 'Member Alpha', email: 'member-a@test.local' });
  const ownerB = await createUser(pool, { fullName: 'Owner Beta', email: 'owner-b@test.local' });
  const outsider = await createUser(pool, { fullName: 'Outsider', email: 'outsider@test.local' });

  const tenantA = await createTenant(pool, ownerA.id, 'Alpha Robotics Club', 'club');
  const tenantB = await createTenant(pool, ownerB.id, 'Beta Design Society', 'society');
  await addMember(pool, tenantA, memberA.id, 'member');

  const fileA = await seedFile(pool, {
    tenantId: tenantA,
    userId: ownerA.id,
    name: 'alpha-secret.pdf',
    sha256: hx('a'),
    sizeBytes: 2048,
  });
  const fileB = await seedFile(pool, {
    tenantId: tenantB,
    userId: ownerB.id,
    name: 'beta-plan.pdf',
    sha256: hx('d'),
    sizeBytes: 4096,
  });

  const linkA = await pool.query<{ id: string }>(
    `insert into public.share_links (tenant_id, file_id, token_hash, created_by, created_at, expires_at)
     values ($1, $2, $3, $4, now(), now() + interval '10 minutes') returning id`,
    [tenantA, fileA.fileId, hx('b'), ownerA.id],
  );
  const linkB = await pool.query<{ id: string }>(
    `insert into public.share_links (tenant_id, file_id, token_hash, created_by, created_at, expires_at)
     values ($1, $2, $3, $4, now(), now() + interval '10 minutes') returning id`,
    [tenantB, fileB.fileId, hx('e'), ownerB.id],
  );

  const inviteA = await pool.query<{ id: string }>(
    `insert into public.invitations (tenant_id, code_hash, created_by, expires_at)
     values ($1, $2, $3, now() + interval '1 day') returning id`,
    [tenantA, hx('c'), ownerA.id],
  );

  const activityA = await pool.query<{ id: string }>(
    `insert into public.activity_logs (tenant_id, user_id, action, file_id, metadata)
     values ($1, $2, 'upload', $3, '{"fileName":"alpha-secret.pdf"}') returning id::text as id`,
    [tenantA, ownerA.id, fileA.fileId],
  );

  await pool.query(
    `insert into public.storage_usage_history (tenant_id, used_bytes, object_count, file_count, version_count, reason)
     values ($1, 2048, 1, 1, 1, 'test')`,
    [tenantA],
  );

  return {
    ownerA,
    memberA,
    ownerB,
    outsider,
    tenantA,
    tenantB,
    fileA,
    fileB,
    linkAId: linkA.rows[0].id,
    linkBId: linkB.rows[0].id,
    inviteAId: inviteA.rows[0].id,
    activityAId: activityA.rows[0].id,
  };
}

async function count(client: pg.PoolClient, sql: string, params: unknown[] = []): Promise<number> {
  const result = await client.query<{ count: string }>(`select count(*)::text as count from (${sql}) q`, params);
  return Number(result.rows[0].count);
}

beforeAll(() => {
  pool = createAdminPool();
});

afterAll(async () => {
  await pool.end();
});

beforeEach(async () => {
  await resetDatabase(pool);
});

describe('row level security', () => {
  it('is enabled on every application table', async () => {
    const result = await pool.query<{ relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean }>(
      `select relname, relrowsecurity, relforcerowsecurity
         from pg_class
        where relnamespace = 'public'::regnamespace and relname = any($1::text[])`,
      [ALL_TABLES],
    );
    expect(result.rows).toHaveLength(ALL_TABLES.length);
    for (const row of result.rows) {
      expect(row.relrowsecurity, `${row.relname} should have RLS enabled`).toBe(true);
    }
  });

  it('hides every tenant-owned row from users of other tenants', async () => {
    const w = await seedWorld();

    await asUser(pool, w.ownerB.id, async (tx) => {
      // None of tenant A's rows are visible, even with the exact tenant/file ids.
      expect(await count(tx, 'select 1 from public.files where tenant_id = $1', [w.tenantA])).toBe(0);
      expect(await count(tx, 'select 1 from public.file_versions where tenant_id = $1', [w.tenantA])).toBe(0);
      expect(await count(tx, 'select 1 from public.storage_objects where tenant_id = $1', [w.tenantA])).toBe(0);
      expect(await count(tx, 'select 1 from public.share_links where tenant_id = $1', [w.tenantA])).toBe(0);
      expect(await count(tx, 'select 1 from public.activity_logs where tenant_id = $1', [w.tenantA])).toBe(0);
      expect(await count(tx, 'select 1 from public.storage_usage_history where tenant_id = $1', [w.tenantA])).toBe(0);
      expect(await count(tx, 'select 1 from public.tenant_members where tenant_id = $1', [w.tenantA])).toBe(0);
      expect(await count(tx, 'select 1 from public.invitations where tenant_id = $1', [w.tenantA])).toBe(0);
      expect(await count(tx, 'select 1 from public.tenants where id = $1', [w.tenantA])).toBe(0);
      expect(await count(tx, 'select 1 from public.profiles where id = $1', [w.ownerA.id])).toBe(0);
      expect(await count(tx, 'select 1 from public.profiles where id = $1', [w.memberA.id])).toBe(0);

      // Their own workspace is fully visible.
      expect(await count(tx, 'select 1 from public.files')).toBe(1);
      expect(await count(tx, 'select 1 from public.files where tenant_id = $1', [w.tenantB])).toBe(1);
      expect(await count(tx, 'select 1 from public.tenants')).toBe(1);
      expect(await count(tx, 'select 1 from public.profiles')).toBe(1); // self only
    });

    // A member of tenant A sees tenant A rows and co-members' profiles only.
    await asUser(pool, w.memberA.id, async (tx) => {
      expect(await count(tx, 'select 1 from public.files where tenant_id = $1', [w.tenantA])).toBe(1);
      expect(await count(tx, 'select 1 from public.file_versions where tenant_id = $1', [w.tenantA])).toBe(1);
      expect(await count(tx, 'select 1 from public.storage_objects where tenant_id = $1', [w.tenantA])).toBe(1);
      expect(await count(tx, 'select 1 from public.share_links where tenant_id = $1', [w.tenantA])).toBe(1);
      expect(await count(tx, 'select 1 from public.activity_logs where tenant_id = $1', [w.tenantA])).toBe(1);
      expect(await count(tx, 'select 1 from public.storage_usage_history where tenant_id = $1', [w.tenantA])).toBe(1);
      expect(await count(tx, 'select 1 from public.tenants where id = $1', [w.tenantA])).toBe(1);
      expect(await count(tx, 'select 1 from public.profiles')).toBe(2); // self + owner A
      expect(await count(tx, 'select 1 from public.files where tenant_id = $1', [w.tenantB])).toBe(0);
      expect(await count(tx, 'select 1 from public.invitations where tenant_id = $1', [w.tenantA])).toBe(0);
    });

    // The outsider (no memberships) sees nothing at all.
    await asUser(pool, w.outsider.id, async (tx) => {
      expect(await count(tx, 'select 1 from public.files')).toBe(0);
      expect(await count(tx, 'select 1 from public.tenants')).toBe(0);
      expect(await count(tx, 'select 1 from public.profiles')).toBe(1); // own profile
      expect(await count(tx, 'select 1 from public.tenant_members')).toBe(0);
    });
  });

  it('blocks one tenant from writing, updating or deleting another tenant’s rows', async () => {
    const w = await seedWorld();
    const fileId = randomUUID();

    await asUser(pool, w.ownerB.id, async (tx) => {
      await expectPgError(
        tx.query(
          `insert into public.files (id, tenant_id, name, name_normalized, mime_type, size_bytes, sha256, uploaded_by)
           values ($1, $2, 'injected.pdf', 'injected.pdf', 'application/pdf', 10, $3, $4)`,
          [fileId, w.tenantA, hx('f'), w.ownerB.id],
        ),
        '42501',
      );
      await tx.query('rollback');
    });

    await asUser(pool, w.ownerB.id, async (tx) => {
      await expectPgError(
        tx.query(
          `insert into public.file_versions (file_id, tenant_id, version_number, storage_object_id, size_bytes, mime_type, sha256, uploaded_by)
           values ($1, $2, 2, $3, 2048, 'application/pdf', $4, $5)`,
          [w.fileA.fileId, w.tenantA, w.fileA.objectId, hx('a'), w.ownerB.id],
        ),
        '42501',
      );
      await tx.query('rollback');
    });

    await asUser(pool, w.ownerB.id, async (tx) => {
      await expectPgError(
        tx.query(
          `insert into public.share_links (tenant_id, file_id, token_hash, created_by, expires_at)
           values ($1, $2, $3, $4, now() + interval '10 minutes')`,
          [w.tenantA, w.fileA.fileId, hx('9'), w.ownerB.id],
        ),
        '42501',
      );
      await tx.query('rollback');
    });

    await asUser(pool, w.ownerB.id, async (tx) => {
      await expectPgError(
        tx.query(
          `insert into public.storage_objects (tenant_id, sha256, size_bytes, mime_type, object_path)
           values ($1, $2, 10, 'application/pdf', $3)`,
          [w.tenantA, hx('8'), `test/${randomUUID()}`],
        ),
        '42501',
      );
      await tx.query('rollback');
    });

    await asUser(pool, w.ownerB.id, async (tx) => {
      await expectPgError(
        tx.query(
          `insert into public.activity_logs (tenant_id, user_id, action, metadata) values ($1, $2, 'upload', '{}')`,
          [w.tenantA, w.ownerB.id],
        ),
        '42501',
      );
      await tx.query('rollback');
    });

    await asUser(pool, w.ownerB.id, async (tx) => {
      await expectPgError(
        tx.query(`insert into public.storage_usage_history (tenant_id, used_bytes, object_count, file_count, version_count, reason) values ($1, 1, 1, 1, 1, 'forged')`, [
          w.tenantA,
        ]),
        '42501',
      );
      await tx.query('rollback');
    });

    await asUser(pool, w.ownerB.id, async (tx) => {
      await expectPgError(
        tx.query(`insert into public.tenant_members (tenant_id, user_id, role) values ($1, $2, 'member')`, [
          w.tenantA,
          w.ownerB.id,
        ]),
        '42501',
      );
      await tx.query('rollback');
    });

    await asUser(pool, w.ownerB.id, async (tx) => {
      await expectPgError(
        tx.query(`insert into public.tenant_members (tenant_id, user_id, role) values ($1, $2, 'owner')`, [
          w.tenantA,
          w.ownerB.id,
        ]),
        '42501',
      );
      await tx.query('rollback');
    });

    await asUser(pool, w.ownerB.id, async (tx) => {
      await expectPgError(
        tx.query(`insert into public.invitations (tenant_id, code_hash, created_by, expires_at) values ($1, $2, $3, now() + interval '1 day')`, [
          w.tenantA,
          hx('7'),
          w.ownerB.id,
        ]),
        '42501',
      );
      await tx.query('rollback');
    });

    await asUser(pool, w.ownerB.id, async (tx) => {
      // Updates and deletes simply match zero rows.
      expect((await tx.query(`update public.files set name = 'hacked.pdf' where id = $1`, [w.fileA.fileId])).rowCount).toBe(0);
      expect((await tx.query(`delete from public.files where id = $1`, [w.fileA.fileId])).rowCount).toBe(0);
      expect((await tx.query(`update public.files set tenant_id = $2 where id = $1`, [w.fileA.fileId, w.tenantB])).rowCount).toBe(0);
      expect((await tx.query(`delete from public.file_versions where id = $1`, [w.fileA.versionId])).rowCount).toBe(0);
      expect((await tx.query(`delete from public.storage_objects where id = $1`, [w.fileA.objectId])).rowCount).toBe(0);
      expect((await tx.query(`delete from public.share_links where id = $1`, [w.linkAId])).rowCount).toBe(0);
      expect((await tx.query(`update public.share_links set revoked_at = now() where id = $1`, [w.linkAId])).rowCount).toBe(0);
      expect((await tx.query(`update public.tenants set name = 'hacked' where id = $1`, [w.tenantA])).rowCount).toBe(0);
      expect((await tx.query(`delete from public.tenants where id = $1`, [w.tenantA])).rowCount).toBe(0);
      expect((await tx.query(`update public.profiles set full_name = 'hacked' where id = $1`, [w.ownerA.id])).rowCount).toBe(0);
      expect((await tx.query(`delete from public.activity_logs where tenant_id = $1`, [w.tenantA])).rowCount).toBe(0);
      expect((await tx.query(`delete from public.invitations where id = $1`, [w.inviteAId])).rowCount).toBe(0);
    });

    // Owner A cannot move their own file into tenant B either.
    await asUser(pool, w.ownerA.id, async (tx) => {
      await expectPgError(tx.query(`update public.files set tenant_id = $2 where id = $1`, [w.fileA.fileId, w.tenantB]), '42501');
      await tx.query('rollback');
    });

    // Verify tenant A's data is untouched.
    const check = await pool.query(
      `select f.name, f.tenant_id, t.name as tenant_name, p.full_name
         from public.files f join public.tenants t on t.id = f.tenant_id join public.profiles p on p.id = $2
        where f.id = $1`,
      [w.fileA.fileId, w.ownerA.id],
    );
    expect(check.rows[0]).toEqual({
      name: 'alpha-secret.pdf',
      tenant_id: w.tenantA,
      tenant_name: 'Alpha Robotics Club',
      full_name: 'Owner Alpha',
    });
  });

  it('restricts members to member operations inside their own tenant', async () => {
    const w = await seedWorld();
    const member2 = await createUser(pool, { fullName: 'Second Member', email: 'member2@test.local' });
    await addMember(pool, w.tenantA, member2.id, 'member');

    await asUser(pool, w.memberA.id, async (tx) => {
      // Members can read everything in their tenant.
      expect(await count(tx, 'select 1 from public.files where tenant_id = $1', [w.tenantA])).toBe(1);
      expect(await count(tx, 'select 1 from public.tenants where id = $1', [w.tenantA])).toBe(1);
      // ...but cannot delete files (owner-only).
      expect((await tx.query(`delete from public.files where id = $1`, [w.fileA.fileId])).rowCount).toBe(0);
      // ...cannot edit workspace settings.
      expect((await tx.query(`update public.tenants set name = 'Renamed by member' where id = $1`, [w.tenantA])).rowCount).toBe(0);
      // ...cannot see or create invitations.
      expect(await count(tx, 'select 1 from public.invitations where tenant_id = $1', [w.tenantA])).toBe(0);
      await expectPgError(
        tx.query(`insert into public.invitations (tenant_id, code_hash, created_by, expires_at) values ($1, $2, $3, now() + interval '1 day')`, [
          w.tenantA,
          hx('6'),
          w.memberA.id,
        ]),
        '42501',
      );
      await tx.query('rollback');
    });

    await asUser(pool, w.memberA.id, async (tx) => {
      // Append-only history cannot be rewritten even by a member.
      expect((await tx.query(`update public.activity_logs set action = 'delete', user_id = $2 where tenant_id = $1`, [w.tenantA, w.memberA.id])).rowCount).toBe(0);
      expect((await tx.query(`delete from public.activity_logs where tenant_id = $1`, [w.tenantA])).rowCount).toBe(0);
      expect((await tx.query(`update public.storage_usage_history set used_bytes = 0 where tenant_id = $1`, [w.tenantA])).rowCount).toBe(0);
      expect((await tx.query(`delete from public.storage_usage_history where tenant_id = $1`, [w.tenantA])).rowCount).toBe(0);
      // Cannot forge an event attributed to another user.
      await expectPgError(
        tx.query(`insert into public.activity_logs (tenant_id, user_id, action, metadata) values ($1, $2, 'upload', '{}')`, [
          w.tenantA,
          w.ownerA.id,
        ]),
        '42501',
      );
      await tx.query('rollback');
    });

    await asUser(pool, w.memberA.id, async (tx) => {
      // Cannot create files attributed to someone else...
      await expectPgError(
        tx.query(
          `insert into public.files (tenant_id, name, name_normalized, mime_type, size_bytes, sha256, uploaded_by)
           values ($1, 'forged.pdf', 'forged.pdf', 'application/pdf', 10, $2, $3)`,
          [w.tenantA, hx('5'), w.ownerA.id],
        ),
        '42501',
      );
      await tx.query('rollback');
    });

    await asUser(pool, w.memberA.id, async (tx) => {
      // Cannot remove the owner or other members...
      expect((await tx.query(`delete from public.tenant_members where tenant_id = $1 and user_id = $2`, [w.tenantA, w.ownerA.id])).rowCount).toBe(0);
      expect((await tx.query(`delete from public.tenant_members where tenant_id = $1 and user_id = $2`, [w.tenantA, member2.id])).rowCount).toBe(0);
      // ...but can leave the workspace themselves.
      expect((await tx.query(`delete from public.tenant_members where tenant_id = $1 and user_id = $2`, [w.tenantA, w.memberA.id])).rowCount).toBe(1);
    });

    // An outsider cannot add themselves as a member or owner.
    await asUser(pool, w.outsider.id, async (tx) => {
      await expectPgError(
        tx.query(`insert into public.tenant_members (tenant_id, user_id, role) values ($1, $2, 'owner')`, [w.tenantA, w.outsider.id]),
        '42501',
      );
      await tx.query('rollback');
    });

    // The owner can still remove member2.
    await asUser(pool, w.ownerA.id, async (tx) => {
      expect((await tx.query(`delete from public.tenant_members where tenant_id = $1 and user_id = $2`, [w.tenantA, member2.id])).rowCount).toBe(1);
    });
  });

  it('keeps audit logs and usage history append-only for owners too', async () => {
    const w = await seedWorld();
    await asUser(pool, w.ownerA.id, async (tx) => {
      expect((await tx.query(`update public.activity_logs set action = 'delete' where tenant_id = $1`, [w.tenantA])).rowCount).toBe(0);
      expect((await tx.query(`delete from public.activity_logs where tenant_id = $1`, [w.tenantA])).rowCount).toBe(0);
      expect((await tx.query(`update public.storage_usage_history set used_bytes = 0 where tenant_id = $1`, [w.tenantA])).rowCount).toBe(0);
      expect((await tx.query(`delete from public.storage_usage_history where tenant_id = $1`, [w.tenantA])).rowCount).toBe(0);
      // Owners cannot attribute logs to another user or to nobody directly.
      await expectPgError(
        tx.query(`insert into public.activity_logs (tenant_id, user_id, action, metadata) values ($1, null, 'download', '{}')`, [w.tenantA]),
        '42501',
      );
      await tx.query('rollback');
    });
    await asUser(pool, w.ownerA.id, async (tx) => {
      await expectPgError(
        tx.query(`insert into public.activity_logs (tenant_id, user_id, action, metadata) values ($1, $2, 'upload', '{}')`, [w.tenantA, w.memberA.id]),
        '42501',
      );
      await tx.query('rollback');
    });
  });

  it('enforces tenant creation rules and protects quota/owner columns', async () => {
    const w = await seedWorld();
    const forgedTenantId = randomUUID();
    const secondTenantId = randomUUID();

    // Creating a workspace on behalf of another user is rejected.
    await asUser(pool, w.ownerA.id, async (tx) => {
      await expectPgError(
        tx.query(`insert into public.tenants (id, name, type, quota_bytes, created_by) values ($1, 'Forged', 'club', 15728640, $2)`, [
          randomUUID(),
          w.ownerB.id,
        ]),
        '42501',
      );
      await tx.query('rollback');
    });

    // Passing a huge quota is overridden by the DB trigger; created_by stays
    // the authenticated user (attempts to forge it are rejected above).
    await asUser(
      pool,
      w.ownerA.id,
      async (tx) => {
        await tx.query(`insert into public.tenants (id, name, type, quota_bytes, created_by) values ($1, 'Quota Attempt', 'club', 999999999, $2)`, [
          forgedTenantId,
          w.ownerA.id,
        ]);
        await tx.query(`insert into public.tenant_members (tenant_id, user_id, role) values ($1, $2, 'owner')`, [forgedTenantId, w.ownerA.id]);
        const inserted = await tx.query(`select quota_bytes::text as quota_bytes, created_by from public.tenants where id = $1`, [forgedTenantId]);
        expect(inserted.rows[0]).toEqual({ quota_bytes: '15728640', created_by: w.ownerA.id });

        await tx.query(`update public.tenants set quota_bytes = 1, created_by = $2, name = 'Renamed' where id = $1`, [forgedTenantId, w.ownerB.id]);
        const updated = await tx.query(`select quota_bytes::text as quota_bytes, created_by, name from public.tenants where id = $1`, [forgedTenantId]);
        expect(updated.rows[0]).toEqual({ quota_bytes: '15728640', created_by: w.ownerA.id, name: 'Renamed' });

        // No DELETE policy exists for tenants.
        expect((await tx.query(`delete from public.tenants where id = $1`, [forgedTenantId])).rowCount).toBe(0);

        // A workspace creator can only bootstrap themselves as OWNER.
        await tx.query(`insert into public.tenants (id, name, type, quota_bytes, created_by) values ($1, 'Role Attempt', 'club', 15728640, $2)`, [
          secondTenantId,
          w.ownerA.id,
        ]);
      },
      { commit: true },
    );

    await asUser(pool, w.ownerA.id, async (tx) => {
      await expectPgError(
        tx.query(`insert into public.tenant_members (tenant_id, user_id, role) values ($1, $2, 'member')`, [secondTenantId, w.ownerA.id]),
        '42501',
      );
      await tx.query('rollback');
    });
  });

  it('caps share-link lifetimes at 10 minutes and restricts revocation', async () => {
    const w = await seedWorld();
    const extraMember = await createUser(pool, { fullName: 'Extra Member', email: 'extra@test.local' });
    await addMember(pool, w.tenantA, extraMember.id, 'member');

    await asUser(pool, w.memberA.id, async (tx) => {
      // A 20-minute link violates the policy.
      await expectPgError(
        tx.query(
          `insert into public.share_links (tenant_id, file_id, token_hash, created_by, created_at, expires_at)
           values ($1, $2, $3, $4, now(), now() + interval '20 minutes')`,
          [w.tenantA, w.fileA.fileId, hx('1'), w.memberA.id],
        ),
        '42501',
      );
      await tx.query('rollback');
    });

    let memberLinkId = '';
    let creatorLinkId = '';
    await asUser(
      pool,
      w.memberA.id,
      async (tx) => {
        const ok = await tx.query<{ id: string }>(
          `insert into public.share_links (tenant_id, file_id, token_hash, created_by, created_at, expires_at)
           values ($1, $2, $3, $4, now(), now() + interval '10 minutes') returning id`,
          [w.tenantA, w.fileA.fileId, hx('2'), w.memberA.id],
        );
        memberLinkId = ok.rows[0].id;
        const second = await tx.query<{ id: string }>(
          `insert into public.share_links (tenant_id, file_id, token_hash, created_by, created_at, expires_at)
           values ($1, $2, $3, $4, now(), now() + interval '10 minutes') returning id`,
          [w.tenantA, w.fileA.fileId, hx('3'), w.memberA.id],
        );
        creatorLinkId = second.rows[0].id;
      },
      { commit: true },
    );

    // Another member cannot revoke someone else's link.
    await asUser(pool, extraMember.id, async (tx) => {
      expect((await tx.query(`update public.share_links set revoked_at = now() where id = $1`, [memberLinkId])).rowCount).toBe(0);
    });

    // The creator can revoke their own link.
    await asUser(
      pool,
      w.memberA.id,
      async (tx) => {
        expect((await tx.query(`update public.share_links set revoked_at = now() where id = $1`, [creatorLinkId])).rowCount).toBe(1);
      },
      { commit: true },
    );

    // A workspace owner can revoke any link in the tenant.
    await asUser(
      pool,
      w.ownerA.id,
      async (tx) => {
        expect((await tx.query(`update public.share_links set revoked_at = now() where id = $1`, [memberLinkId])).rowCount).toBe(1);
      },
      { commit: true },
    );
  });

  it('keeps workflow functions and rate-limit state private to the server role', async () => {
    const w = await seedWorld();
    const signatures = [
      'public.app_rate_limit(text, integer, integer)',
      'public.app_redeem_invite(text)',
      'public.app_resolve_share_link(text)',
      'public.app_record_share_download(uuid)',
    ];
    for (const signature of signatures) {
      const result = await pool.query<{ anon: boolean; authenticated: boolean; app: boolean }>(
        `select has_function_privilege('anon', $1, 'execute') as anon,
                has_function_privilege('authenticated', $1, 'execute') as authenticated,
                has_function_privilege('campusdrive_app', $1, 'execute') as app`,
        [signature],
      );
      expect(result.rows[0], signature).toEqual({ anon: false, authenticated: false, app: true });
    }

    // Even with a valid user JWT, the authenticated role cannot call them.
    await asRole(pool, 'authenticated', w.ownerA.id, async (tx) => {
      await expectPgError(tx.query(`select * from public.app_resolve_share_link($1)`, [hx('b')]), '42501');
      await tx.query('rollback');
    });
    await asRole(pool, 'authenticated', w.ownerA.id, async (tx) => {
      await expectPgError(tx.query(`select * from public.app_redeem_invite($1)`, [hx('c')]), '42501');
      await tx.query('rollback');
    });

    // The standard Supabase `authenticated` role is also isolated by RLS.
    await asRole(pool, 'authenticated', w.ownerB.id, async (tx) => {
      expect(await count(tx, 'select 1 from public.files')).toBe(1);
      expect(await count(tx, 'select 1 from public.files where tenant_id = $1', [w.tenantA])).toBe(0);
      expect(await count(tx, 'select 1 from public.tenants where id = $1', [w.tenantA])).toBe(0);
    });

    // `anon` sees no application rows.
    await asRole(pool, 'anon', null, async (tx) => {
      for (const table of ['tenants', 'tenant_members', 'files', 'file_versions', 'storage_objects', 'share_links', 'activity_logs', 'invitations', 'storage_usage_history']) {
        expect(await count(tx, `select 1 from public.${table}`), table).toBe(0);
      }
    });

    // Anonymous server context cannot read any table directly...
    await asRole(pool, 'campusdrive_app', null, async (tx) => {
      expect(await count(tx, 'select 1 from public.files')).toBe(0);
      expect(await count(tx, 'select 1 from public.tenants')).toBe(0);
      expect(await count(tx, 'select 1 from public.share_links')).toBe(0);
      // rate_limits has no table privileges at all for application roles.
      await expectPgError(tx.query('select 1 from public.rate_limits'), '42501');
      await tx.query('rollback');
    });

    await asRole(pool, 'campusdrive_app', null, async (tx) => {
      // ...but the two narrow share-link functions work.
      const resolved = await tx.query(`select status, file_name from public.app_resolve_share_link($1)`, [hx('b')]);
      expect(resolved.rows[0]).toEqual({ status: 'ok', file_name: 'alpha-secret.pdf' });
      const recorded = await tx.query(`select public.app_record_share_download($1) as ok`, [w.linkAId]);
      expect(recorded.rows[0].ok).toBe(true);
    });

    const after = await pool.query(`select access_count, last_accessed_at from public.share_links where id = $1`, [w.linkAId]);
    expect(after.rows[0].access_count).toBe(0); // rolled back by asRole default
  });
});
