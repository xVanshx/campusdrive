import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { sha256Hex } from '@/lib/crypto';
import {
  FAKE_URL,
  api,
  createDbPool,
  createInvite,
  createWorkspace,
  fakeObjects,
  joinWithInvite,
  listAllFiles,
  makeFile,
  registerUser,
  uploadFile,
  type Session,
} from '../support/api-helpers';

const db = createDbPool();
afterAll(async () => {
  await db.end();
});

async function setupWorkspaceWithFile() {
  const owner = await registerUser('Share Owner');
  const tenant = await createWorkspace(owner, { name: `Share Club ${randomUUID().slice(0, 6)}` });
  const fileBytes = makeFile('pdf', 1200, 'share me').bytes;
  const uploaded = await uploadFile(owner, tenant.id, 'shared-doc.pdf', fileBytes, 'application/pdf');
  expect(uploaded.status).toBe(201);
  return { owner, tenant, file: uploaded.data.file, fileBytes };
}

async function shareLink(session: Session, fileId: string) {
  const response = await api(session, `/api/files/${fileId}/share`, { method: 'POST' });
  expect(response.status, JSON.stringify(response.json)).toBe(201);
  return response.data.share as { id: string; fileId: string; fileName: string; url: string; path: string; createdAt: string; expiresAt: string; expiresInSeconds: number };
}

describe('expiring share links', () => {
  it('creates a 10-minute link, stores only the token hash and logs the share', async () => {
    const { owner, tenant, file } = await setupWorkspaceWithFile();
    const share = await shareLink(owner, file.id);

    expect(share).toMatchObject({ fileId: file.id, fileName: 'shared-doc.pdf', expiresInSeconds: 600 });
    expect(share.path).toMatch(/^\/s\/[A-Za-z0-9_-]{43}$/);
    expect(share.url).toBe(`${process.env.TEST_BASE_URL}${share.path}`);
    const token = share.path.slice('/s/'.length);

    // The database stores the SHA-256 hash of the token, never the token itself,
    // and the lifetime is exactly 600 seconds.
    const row = (
      await db.query(
        `select token_hash, created_by, extract(epoch from (expires_at - created_at))::int as ttl,
                access_count, revoked_at
           from public.share_links where id = $1`,
        [share.id],
      )
    ).rows[0];
    expect(row).toEqual({ token_hash: sha256Hex(token), created_by: owner.userId, ttl: 600, access_count: 0, revoked_at: null });
    expect(row.token_hash).not.toBe(token);

    // Nothing in the database contains the plaintext token.
    const dump = await db.query(
      `select coalesce(string_agg(sl.token_hash, ''), '') as hashes from public.share_links sl where sl.tenant_id = $1`,
      [tenant.id],
    );
    expect(dump.rows[0].hashes).not.toContain(token);

    const stored = Date.parse(share.expiresAt) - Date.parse(share.createdAt);
    expect(stored).toBe(600_000);

    const activity = await api(owner, `/api/tenants/${tenant.id}/activity?filter=shares`);
    expect(activity.data.items).toHaveLength(1);
    expect(activity.data.items[0]).toMatchObject({ action: 'share', fileName: 'shared-doc.pdf', actor: { fullName: 'Share Owner' } });
    expect(activity.data.items[0].metadata).toMatchObject({ shareLinkId: share.id, expiresAt: share.expiresAt });
  });

  it('serves the file through a valid link without authentication, logs the download, then still allows reuse until expiry', async () => {
    const { owner, tenant, file, fileBytes } = await setupWorkspaceWithFile();
    const share = await shareLink(owner, file.id);

    // Anonymous visitor: no cookies at all.
    const response = await fetch(share.url, { redirect: 'manual' });
    expect(response.status).toBe(302);
    const location = response.headers.get('location') ?? '';
    expect(location).toMatch(new RegExp(`^${FAKE_URL.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/storage/v1/object/sign/campusdrive/tenants/${tenant.id}/objects/`));
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('referrer-policy')).toBe('no-referrer');

    // The signed URL is short-lived, tenant-scoped and serves an attachment.
    const signed = await fetch(location);
    expect(signed.status).toBe(200);
    expect(signed.headers.get('content-disposition')).toMatch(/^attachment/);
    expect(signed.headers.get('content-disposition')).toContain('shared-doc.pdf');
    const bytes = Buffer.from(await signed.arrayBuffer());
    expect(bytes.equals(Buffer.from(fileBytes))).toBe(true);

    // Access is counted and an anonymous `download` event is logged.
    const link = (await db.query(`select access_count, last_accessed_at from public.share_links where id = $1`, [share.id])).rows[0];
    expect(link.access_count).toBe(1);
    expect(link.last_accessed_at).toBeTruthy();

    const downloads = (await db.query(`select action, user_id, file_id, metadata from public.activity_logs where tenant_id = $1 and action = 'download'`, [tenant.id])).rows;
    expect(downloads).toHaveLength(1);
    expect(downloads[0].user_id).toBeNull();
    expect(downloads[0].file_id).toBe(file.id);
    expect(downloads[0].metadata).toMatchObject({ via: 'share_link', shareLinkId: share.id, fileName: 'shared-doc.pdf' });

    // The activity feed shows the anonymous download with no actor.
    const feed = await api(owner, `/api/tenants/${tenant.id}/activity?filter=downloads`);
    expect(feed.data.items[0]).toMatchObject({ action: 'download', fileName: 'shared-doc.pdf', actor: null });

    // The same link still works until it expires; access count increments.
    const second = await fetch(share.url, { redirect: 'manual' });
    expect(second.status).toBe(302);
    expect((await db.query(`select access_count from public.share_links where id = $1`, [share.id])).rows[0].access_count).toBe(2);

    // A tampered signed URL is rejected by storage.
    const tampered = new URL(location);
    tampered.searchParams.set('token', 'tampered-token-value');
    expect((await fetch(tampered)).status).toBe(400);
  });

  it('returns 410 with no file information once the link has expired', async () => {
    const { owner, tenant, file } = await setupWorkspaceWithFile();
    const share = await shareLink(owner, file.id);

    // Move the link's lifetime into the past (expiry is evaluated by the backend).
    await db.query(
      `update public.share_links set created_at = now() - interval '20 minutes', expires_at = now() - interval '10 minutes' where id = $1`,
      [share.id],
    );

    const response = await fetch(share.url, { redirect: 'manual' });
    expect(response.status).toBe(410);
    expect(response.headers.get('content-type')).toContain('text/html');
    expect(response.headers.get('cache-control')).toBe('no-store');
    const html = await response.text();
    expect(html).toContain('This link has expired');
    expect(html).toContain('10 minutes');
    expect(html).not.toContain('shared-doc.pdf');
    expect(html).not.toContain('application/pdf');
    expect(html).not.toContain(owner.email);

    // No access was counted and no download was logged.
    const link = (await db.query(`select access_count, last_accessed_at from public.share_links where id = $1`, [share.id])).rows[0];
    expect(link.access_count).toBe(0);
    expect(link.last_accessed_at).toBeNull();
    const downloads = await db.query(`select 1 from public.activity_logs where tenant_id = $1 and action = 'download'`, [tenant.id]);
    expect(downloads.rowCount).toBe(0);
  });

  it('revokes links (creator or owner only) and serves 410 for revoked links', async () => {
    const owner = await registerUser('Revoke Owner');
    const tenant = await createWorkspace(owner, { name: 'Revoke Club' });
    const invite = await createInvite(owner, tenant.id, { maxUses: 2 });
    const creator = await registerUser('Link Creator');
    const otherMember = await registerUser('Other Member');
    await joinWithInvite(creator, invite.data.code);
    await joinWithInvite(otherMember, invite.data.code);
    const uploaded = await uploadFile(owner, tenant.id, 'revocable.pdf', makeFile('pdf', 900, 'revocable').bytes, 'application/pdf');
    const file = uploaded.data.file;

    const share = await shareLink(creator, file.id);

    // Another member cannot revoke someone else's link.
    const forbidden = await api(otherMember, `/api/share-links/${share.id}`, { method: 'DELETE' });
    expect(forbidden.status).toBe(403);

    // The workspace owner can revoke any link.
    const revoked = await api(owner, `/api/share-links/${share.id}`, { method: 'DELETE' });
    expect(revoked.status).toBe(200);
    expect(revoked.data).toMatchObject({ id: share.id, alreadyRevoked: false });
    expect(revoked.data.revokedAt).toBeTruthy();

    const response = await fetch(share.url, { redirect: 'manual' });
    expect(response.status).toBe(410);
    const html = await response.text();
    expect(html).toContain('This link was revoked');
    expect(html).not.toContain('revocable.pdf');

    // Revoking twice is idempotent; the creator can also revoke their own link.
    const again = await api(owner, `/api/share-links/${share.id}`, { method: 'DELETE' });
    expect(again.status).toBe(200);
    expect(again.data.alreadyRevoked).toBe(true);
    const own = await shareLink(creator, file.id);
    const ownRevoke = await api(creator, `/api/share-links/${own.id}`, { method: 'DELETE' });
    expect(ownRevoke.status).toBe(200);
    expect((await fetch(own.url, { redirect: 'manual' })).status).toBe(410);

    // Members cannot revoke other people's links even via the tenant endpoint.
    const ownerOnly = await api(otherMember, `/api/tenants/${tenant.id}/share-links`);
    expect(ownerOnly.status).toBe(200);
    expect(ownerOnly.data.items.every((item: any) => item.canRevoke === false)).toBe(true);

    // Newest first: revoke own link, create own link, owner revokes first link, create first link.
    const feed = await api(owner, `/api/tenants/${tenant.id}/activity?filter=shares`);
    expect(feed.data.items.map((item: any) => item.action)).toEqual(['share_revoked', 'share', 'share_revoked', 'share']);
  });

  it('never reveals file information for unknown or malformed tokens', async () => {
    const { owner, tenant, file } = await setupWorkspaceWithFile();
    await shareLink(owner, file.id);
    const baseUrl = process.env.TEST_BASE_URL;

    for (const path of [`/s/${'a'.repeat(43)}`, '/s/not-a-token', `/s/${'b'.repeat(60)}`, `/s/${'a'.repeat(42)}!`]) {
      const response = await fetch(`${baseUrl}${path}`, { redirect: 'manual' });
      expect(response.status, path).toBe(404);
      expect(response.headers.get('content-type')).toContain('text/html');
      const html = await response.text();
      expect(html).toContain('Link not found');
      expect(html).not.toContain('shared-doc.pdf');
      expect(html).not.toContain('application/pdf');
      expect(html).not.toContain(tenant.id);
      expect(html).not.toContain('/storage/');
    }
  });

  it('invalidates active share links when the underlying file is deleted', async () => {
    const { owner, file } = await setupWorkspaceWithFile();
    const share = await shareLink(owner, file.id);
    expect((await fetch(share.url, { redirect: 'manual' })).status).toBe(302);

    const deleted = await api(owner, `/api/files/${file.id}`, { method: 'DELETE' });
    expect(deleted.status).toBe(200);

    const gone = await fetch(share.url, { redirect: 'manual' });
    expect(gone.status).toBe(404);
    expect(await gone.text()).not.toContain('shared-doc.pdf');
    expect((await db.query(`select 1 from public.share_links where id = $1`, [share.id])).rowCount).toBe(0);
  });

  it('lists share links with statuses, filters and role-aware revoke permission', async () => {
    const owner = await registerUser('List Owner');
    const tenant = await createWorkspace(owner, { name: 'Links Club' });
    const invite = await createInvite(owner, tenant.id, { maxUses: 2 });
    const creator = await registerUser('Links Creator');
    const member = await registerUser('Links Member');
    await joinWithInvite(creator, invite.data.code);
    await joinWithInvite(member, invite.data.code);
    const uploaded = await uploadFile(owner, tenant.id, 'links.pdf', makeFile('pdf', 1000, 'links').bytes, 'application/pdf');
    const file = uploaded.data.file;

    const active = await shareLink(creator, file.id);
    const revokedLink = await shareLink(creator, file.id);
    const expired = await shareLink(creator, file.id);
    expect((await api(creator, `/api/share-links/${revokedLink.id}`, { method: 'DELETE' })).status).toBe(200);
    await db.query(
      `update public.share_links set created_at = now() - interval '30 minutes', expires_at = now() - interval '20 minutes' where id = $1`,
      [expired.id],
    );

    const creatorList = await api(creator, `/api/tenants/${tenant.id}/share-links`);
    expect(creatorList.status).toBe(200);
    expect(creatorList.data.role).toBe('member');
    const byId = new Map<string, any>(creatorList.data.items.map((item: any) => [item.id, item]));
    expect(byId.get(active.id)).toMatchObject({
      fileId: file.id,
      fileName: 'links.pdf',
      fileType: 'pdf',
      status: 'active',
      accessCount: 0,
      canRevoke: true,
      createdBy: { id: creator.userId, fullName: 'Links Creator' },
    });
    expect(byId.get(revokedLink.id)).toMatchObject({ status: 'revoked', canRevoke: false });
    expect(byId.get(expired.id)).toMatchObject({ status: 'expired', canRevoke: false });

    // Another member sees the same links but cannot revoke them.
    const memberList = await api(member, `/api/tenants/${tenant.id}/share-links`);
    expect(memberList.status).toBe(200);
    expect(memberList.data.items.find((item: any) => item.id === active.id).canRevoke).toBe(false);

    // The owner can revoke any active link.
    const ownerList = await api(owner, `/api/tenants/${tenant.id}/share-links`);
    expect(ownerList.data.items.find((item: any) => item.id === active.id).canRevoke).toBe(true);

    // Status filters.
    const activeOnly = await api(owner, `/api/tenants/${tenant.id}/share-links?status=active`);
    expect(activeOnly.data.items.map((item: any) => item.id)).toEqual([active.id]);
    expect((await api(owner, `/api/tenants/${tenant.id}/share-links?status=revoked`)).data.items.map((item: any) => item.id)).toEqual([revokedLink.id]);
    expect((await api(owner, `/api/tenants/${tenant.id}/share-links?status=expired`)).data.items.map((item: any) => item.id)).toEqual([expired.id]);
    expect((await api(owner, `/api/tenants/${tenant.id}/share-links?status=bogus`)).status).toBe(400);

    // Outsiders cannot list; links in other tenants cannot be revoked.
    const outsider = await registerUser('Links Outsider');
    const otherOwner = await registerUser('Other Links Owner');
    await createWorkspace(otherOwner, { name: 'Other Links Club' });
    expect((await api(outsider, `/api/tenants/${tenant.id}/share-links`)).status).toBe(404);
    expect((await api(otherOwner, `/api/share-links/${active.id}`, { method: 'DELETE' })).status).toBe(404);
    expect((await api(owner, '/api/share-links/00000000-0000-4000-8000-000000000000', { method: 'DELETE' })).status).toBe(404);
    expect((await api(owner, '/api/share-links/not-a-uuid', { method: 'DELETE' })).status).toBe(404);

    // Only members may create links; outsiders get 404 for the file.
    const outsiderFile = await api(outsider, `/api/files/${file.id}/share`, { method: 'POST' });
    expect(outsiderFile.status).toBe(404);
    const otherOwnerFile = await api(otherOwner, `/api/files/${file.id}/share`, { method: 'POST' });
    expect(otherOwnerFile.status).toBe(404);

    // Owner revokes the last active link; it stops working immediately.
    expect((await api(owner, `/api/share-links/${active.id}`, { method: 'DELETE' })).status).toBe(200);
    const after = await fetch(active.url, { redirect: 'manual' });
    expect(after.status).toBe(410);
    expect(await after.text()).toContain('revoked');
  });

  it('rate-limits share-link creation per user and anonymous link opens per token', async () => {
    const { owner, tenant, file } = await setupWorkspaceWithFile();

    // 30 link creations per minute per user.
    for (let i = 0; i < 30; i += 1) {
      const response = await api(owner, `/api/files/${file.id}/share`, { method: 'POST' });
      expect(response.status, `link ${i + 1}`).toBe(201);
    }
    const blocked = await api(owner, `/api/files/${file.id}/share`, { method: 'POST' });
    expect(blocked.status).toBe(429);
    expect(blocked.error.code).toBe('rate_limited');
    expect(blocked.headers.get('retry-after')).toBe('60');

    // A different user still has their own budget.
    const invite = await createInvite(owner, tenant.id);
    const other = await registerUser('Unthrottled Member');
    expect((await joinWithInvite(other, invite.data.code)).status).toBe(200);
    const allowed = await api(other, `/api/files/${file.id}/share`, { method: 'POST' });
    expect(allowed.status).toBe(201);

    // 60 link opens per minute per token; the 61st gets an HTML 429.
    const share = allowed.data.share as { url: string };
    for (let i = 0; i < 60; i += 1) {
      const response = await fetch(share.url, { redirect: 'manual' });
      expect(response.status, `open ${i + 1}`).toBe(302);
    }
    const limited = await fetch(share.url, { redirect: 'manual' });
    expect(limited.status).toBe(429);
    expect(limited.headers.get('retry-after')).toBe('60');
    const html = await limited.text();
    expect(html).toContain('Too many requests');
    expect(html).not.toContain('shared-doc.pdf');

    // A fresh link is unaffected by the other token's limit.
    const fresh = await api(other, `/api/files/${file.id}/share`, { method: 'POST' });
    expect(fresh.status).toBe(201);
    expect((await fetch(fresh.data.share.url, { redirect: 'manual' })).status).toBe(302);
  });
});

describe('adversarial multi-tenant isolation', () => {
  async function twoTenants() {
    const ownerA = await registerUser('Alpha Owner');
    const tenantA = await createWorkspace(ownerA, { name: `Alpha Secret Club ${randomUUID().slice(0, 4)}`, type: 'club' });
    const inviteA = await createInvite(ownerA, tenantA.id, { maxUses: 2 });
    const memberA = await registerUser('Alpha Member');
    await joinWithInvite(memberA, inviteA.data.code);
    const fileAUp = await uploadFile(ownerA, tenantA.id, 'alpha-confidential.pdf', makeFile('pdf', 1100, 'alpha secret').bytes, 'application/pdf');
    expect(fileAUp.status).toBe(201);
    const fileA = fileAUp.data.file;
    const linkA = await shareLink(ownerA, fileA.id);
    const inviteRecordIdA = inviteA.data.invite.id;

    const ownerB = await registerUser('Beta Owner');
    const tenantB = await createWorkspace(ownerB, { name: 'Beta Club', type: 'society' });
    const inviteB = await createInvite(ownerB, tenantB.id, { maxUses: 1 });
    const memberB = await registerUser('Beta Member');
    await joinWithInvite(memberB, inviteB.data.code);
    const fileBUp = await uploadFile(ownerB, tenantB.id, 'beta-public.pdf', makeFile('pdf', 700, 'beta open').bytes, 'application/pdf');
    const fileB = fileBUp.data.file;

    return { ownerA, memberA, tenantA, fileA, linkA, inviteRecordIdA, ownerB, memberB, tenantB, fileB, inviteB };
  }

  it('returns 404 for every cross-tenant read/write attempt and leaks no names', async () => {
    const w = await twoTenants();
    const before = {
      usageA: (await api(w.ownerA, `/api/tenants/${w.tenantA.id}/usage`)).data.usage,
      filesA: await listAllFiles(w.ownerA, w.tenantA.id),
      membersA: (await api(w.ownerA, `/api/tenants/${w.tenantA.id}/members`)).data.members,
      activityA: (await api(w.ownerA, `/api/tenants/${w.tenantA.id}/activity`)).data.items,
    };
    const tenantAId = w.tenantA.id;
    const fileAId = w.fileA.id;

    for (const attacker of [w.ownerB, w.memberB]) {
      const label = attacker.fullName;
      const checks: [string, Promise<{ status: number; json: any; text: string }>][] = [
        ['GET tenant', api(attacker, `/api/tenants/${tenantAId}`)],
        ['PATCH tenant', api(attacker, `/api/tenants/${tenantAId}`, { method: 'PATCH', body: { name: 'Hijacked' } })],
        ['GET usage', api(attacker, `/api/tenants/${tenantAId}/usage`)],
        ['GET activity', api(attacker, `/api/tenants/${tenantAId}/activity`)],
        ['GET analytics', api(attacker, `/api/tenants/${tenantAId}/analytics`)],
        ['GET members', api(attacker, `/api/tenants/${tenantAId}/members`)],
        ['GET invites', api(attacker, `/api/tenants/${tenantAId}/invites`)],
        ['POST invites', api(attacker, `/api/tenants/${tenantAId}/invites`, { method: 'POST', body: { maxUses: 1 } })],
        ['DELETE invite', api(attacker, `/api/tenants/${tenantAId}/invites/${w.inviteRecordIdA}`, { method: 'DELETE' })],
        ['DELETE owner membership', api(attacker, `/api/tenants/${tenantAId}/members/${w.ownerA.userId}`, { method: 'DELETE' })],
        ['DELETE member membership', api(attacker, `/api/tenants/${tenantAId}/members/${w.memberA.userId}`, { method: 'DELETE' })],
        ['GET share-links', api(attacker, `/api/tenants/${tenantAId}/share-links`)],
        ['DELETE share-link', api(attacker, `/api/share-links/${w.linkA.id}`, { method: 'DELETE' })],
        ['LIST files', api(attacker, `/api/files?tenantId=${tenantAId}`)],
        ['GET file', api(attacker, `/api/files/${fileAId}`)],
        ['GET file (with own tenantId param)', api(attacker, `/api/files/${fileAId}?tenantId=${w.tenantB.id}`)],
        ['GET versions', api(attacker, `/api/files/${fileAId}/versions`)],
        ['POST restore', api(attacker, `/api/files/${fileAId}/restore`, { method: 'POST', body: { versionNumber: 1 } })],
        ['POST share', api(attacker, `/api/files/${fileAId}/share`, { method: 'POST' })],
        ['GET download', api(attacker, `/api/files/${fileAId}/download`)],
        ['GET preview', api(attacker, `/api/files/${fileAId}/preview`)],
        ['DELETE file', api(attacker, `/api/files/${fileAId}`, { method: 'DELETE' })],
        ['POST upload-url', api(attacker, '/api/files/upload-url', { method: 'POST', body: { tenantId: tenantAId, fileName: 'evil.pdf', sizeBytes: 1000, mimeType: 'application/pdf' } })],
        ['POST finalize', api(attacker, '/api/files', { method: 'POST', body: { tenantId: tenantAId, fileName: 'evil.pdf', uploadId: randomUUID() } })],
      ];
      for (const [name, promise] of checks) {
        const response = await promise;
        expect(response.status, `${label} → ${name}`).toBe(404);
        expect(response.json?.error?.code, `${label} → ${name}`).toBe('not_found');
        expect(response.text, `${label} → ${name}`).not.toContain('alpha-confidential');
        expect(response.text, `${label} → ${name}`).not.toContain('Alpha Secret Club');
        expect(response.text, `${label} → ${name}`).not.toContain(w.ownerA.email);
      }

      // Multipart upload directly into the other tenant is rejected too.
      const upload = await uploadFile(attacker, tenantAId, 'injected.pdf', makeFile('pdf', 800, 'inject').bytes, 'application/pdf');
      expect(upload.status, `${label} → multipart upload`).toBe(404);
    }

    // Tenant A is completely unchanged after the attacks.
    const after = {
      usageA: (await api(w.ownerA, `/api/tenants/${w.tenantA.id}/usage`)).data.usage,
      filesA: await listAllFiles(w.ownerA, w.tenantA.id),
      membersA: (await api(w.ownerA, `/api/tenants/${w.tenantA.id}/members`)).data.members,
      activityA: (await api(w.ownerA, `/api/tenants/${w.tenantA.id}/activity`)).data.items,
      tenant: (await api(w.ownerA, `/api/tenants/${w.tenantA.id}`)).data.tenant,
      invite: (await api(w.ownerA, `/api/tenants/${w.tenantA.id}/invites`)).data.invites[0],
    };
    expect(after.usageA).toEqual(before.usageA);
    expect(after.filesA.map((f: any) => f.name)).toEqual(['alpha-confidential.pdf']);
    expect(after.filesA).toHaveLength(1);
    expect(after.membersA).toEqual(before.membersA);
    expect(after.activityA.map((a: any) => a.id)).toEqual(before.activityA.map((a: any) => a.id));
    expect(after.tenant.name).toMatch(/^Alpha Secret Club/);
    expect(after.invite.usedCount).toBe(1);
    expect(after.invite.status).toBe('active');

    // Tenant A's share link still works; its content is untouched.
    const publicLink = await fetch(w.linkA.url, { redirect: 'manual' });
    expect(publicLink.status).toBe(302);

    // Tenant A's members cannot touch tenant B either.
    for (const [name, response] of [
      ['tenant', await api(w.memberA, `/api/tenants/${w.tenantB.id}`)],
      ['file', await api(w.memberA, `/api/files/${w.fileB.id}`)],
      ['delete', await api(w.memberA, `/api/files/${w.fileB.id}`, { method: 'DELETE' })],
      ['share', await api(w.memberA, `/api/files/${w.fileB.id}/share`, { method: 'POST' })],
      ['list', await api(w.memberA, `/api/files?tenantId=${w.tenantB.id}`)],
    ] as const) {
      expect(response.status, `Alpha member → Beta ${name}`).toBe(404);
    }
  });

  it('ignores tampered tenant and file identifiers supplied in query strings and bodies', async () => {
    const w = await twoTenants();

    // Extra query parameters cannot widen a listing or redirect a file lookup.
    const ownList = await api(w.ownerB, `/api/files?tenantId=${w.tenantB.id}&tenant_id=${w.tenantA.id}`);
    expect(ownList.status).toBe(200);
    expect(ownList.data.items.map((f: any) => f.name)).toEqual(['beta-public.pdf']);
    expect((await api(w.ownerB, `/api/files/${w.fileB.id}?tenantId=${w.tenantA.id}&fileId=${w.fileA.id}`)).status).toBe(200);
    expect((await api(w.ownerB, `/api/files/${w.fileB.id}?tenantId=${w.tenantA.id}&fileId=${w.fileA.id}`)).data.file.id).toBe(w.fileB.id);

    // Patching tenant B with tenant A's id in the body only updates tenant B.
    const patched = await api(w.ownerB, `/api/tenants/${w.tenantB.id}`, {
      method: 'PATCH',
      body: { id: w.tenantA.id, name: 'Beta Renamed', type: 'other' },
    });
    expect(patched.status).toBe(200);
    expect(patched.data.tenant.id).toBe(w.tenantB.id);
    expect(patched.data.tenant.name).toBe('Beta Renamed');
    expect((await api(w.ownerA, `/api/tenants/${w.tenantA.id}`)).data.tenant.name).toMatch(/^Alpha Secret Club/);

    // The same filename in another tenant is a completely separate file.
    const sameName = await uploadFile(w.ownerB, w.tenantB.id, 'alpha-confidential.pdf', makeFile('pdf', 900, 'beta copy').bytes, 'application/pdf');
    expect(sameName.status).toBe(201);
    expect(sameName.data.file.id).not.toBe(w.fileA.id);
    expect(sameName.data.file.tenantId).toBe(w.tenantB.id);
    expect(sameName.data.file.uuid).toBeUndefined();
    expect(sameName.data.newVersion).toBe(false);
    expect(sameName.data.version.versionNumber).toBe(1);
    expect((await listAllFiles(w.ownerA, w.tenantA.id)).map((f: any) => f.name)).toEqual(['alpha-confidential.pdf']);
    expect((await listAllFiles(w.ownerB, w.tenantB.id)).map((f: any) => f.name).sort()).toEqual(['alpha-confidential.pdf', 'beta-public.pdf']);
    expect((await api(w.ownerA, `/api/tenants/${w.tenantA.id}/usage`)).data.usage.usedBytes).toBe(1100);
    expect((await api(w.ownerB, `/api/tenants/${w.tenantB.id}/usage`)).data.usage.usedBytes).toBe(700 + 900);

    // Cross-tenant invite tampering: a code for tenant B only ever joins tenant B.
    const inviteB = await createInvite(w.ownerB, w.tenantB.id, { maxUses: 1 });
    expect(inviteB.status).toBe(201);
    const intruder = await registerUser('Invite Intruder');
    const joinedB = await joinWithInvite(intruder, inviteB.data.code);
    expect(joinedB.status).toBe(200);
    expect(joinedB.data.tenant.id).toBe(w.tenantB.id);
    expect((await api(intruder, `/api/tenants/${w.tenantA.id}`)).status).toBe(404);
    expect((await api(intruder, `/api/files/${w.fileA.id}`)).status).toBe(404);

    // Storage contains separate objects for each tenant.
    const objects = await fakeObjects();
    expect(objects.filter((o) => o.path.startsWith(`tenants/${w.tenantA.id}/`))).toHaveLength(1);
    expect(objects.filter((o) => o.path.startsWith(`tenants/${w.tenantB.id}/`))).toHaveLength(2);
  });
});
