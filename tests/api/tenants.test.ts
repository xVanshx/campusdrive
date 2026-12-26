import { afterAll, describe, expect, it } from 'vitest';
import {
  api,
  createDbPool,
  createInvite,
  createWorkspace,
  joinWithInvite,
  registerUser,
} from '../support/api-helpers';
import { normalizeInviteCode, sha256Hex } from '@/lib/crypto';

const db = createDbPool();
afterAll(async () => {
  await db.end();
});

describe('workspaces (tenants)', () => {
  it('creates a workspace, makes the creator owner and lists it with a 15 MB quota', async () => {
    const owner = await registerUser('Club President');
    const created = await api(owner, '/api/tenants', { method: 'POST', body: { name: 'Robotics Club', type: 'club' } });
    expect(created.status, JSON.stringify(created.json)).toBe(201);
    const tenant = created.data.tenant;
    expect(tenant).toMatchObject({
      name: 'Robotics Club',
      type: 'club',
      role: 'owner',
      quotaBytes: 15 * 1024 * 1024,
      usedBytes: 0,
      remainingBytes: 15 * 1024 * 1024,
      usagePercent: 0,
      fileCount: 0,
      versionCount: 0,
      memberCount: 1,
    });
    expect(tenant.id).toMatch(/^[0-9a-f-]{36}$/);

    const list = await api(owner, '/api/tenants');
    expect(list.status).toBe(200);
    expect(list.data.tenants.map((t: any) => t.id)).toContain(tenant.id);

    const single = await api(owner, `/api/tenants/${tenant.id}`);
    expect(single.status).toBe(200);
    expect(single.data.tenant.id).toBe(tenant.id);
    expect(single.data.role).toBe('owner');

    // The creator cannot be impersonated via body fields.
    const sneaky = await registerUser('Other User');
    const sneakyTenant = await api(sneaky, '/api/tenants', {
      method: 'POST',
      body: { name: 'Sneaky Club', type: 'club', created_by: owner.userId, role: 'owner' },
    });
    expect(sneakyTenant.status).toBe(201);
    expect(sneakyTenant.data.tenant.role).toBe('owner');
    expect(sneakyTenant.data.tenant.memberCount).toBe(1);
    const ownerView = await api(owner, `/api/tenants/${sneakyTenant.data.tenant.id}`);
    expect(ownerView.status).toBe(404);
  });

  it('validates workspace name and type', async () => {
    const owner = await registerUser();
    const cases: unknown[] = [
      { name: 'A', type: 'club' },
      { name: 'x'.repeat(61), type: 'club' },
      { name: 'Valid Name', type: 'fraternity' },
      { name: 'Valid Name' },
      { type: 'club' },
      {},
    ];
    for (const body of cases) {
      const response = await api(owner, '/api/tenants', { method: 'POST', body });
      expect(response.status, JSON.stringify(body)).toBe(400);
      expect(response.error.code).toBe('validation_error');
    }
    const notJson = await fetch(`${process.env.TEST_BASE_URL}/api/tenants`, {
      method: 'POST',
      headers: { Cookie: owner.cookie, 'Content-Type': 'application/json' },
      body: '{not json',
    });
    expect(notJson.status).toBe(400);
    expect((await notJson.json()).error.code).toBe('invalid_json');
  });

  it('lets owners update the workspace but not members or outsiders', async () => {
    const owner = await registerUser('Workspace Owner');
    const tenant = await createWorkspace(owner, { name: 'Design Society', type: 'society' });
    const invite = await createInvite(owner, tenant.id);
    const member = await registerUser('Workspace Member');
    expect((await joinWithInvite(member, invite.data.code)).status).toBe(200);
    const outsider = await registerUser('Outsider');

    const updated = await api(owner, `/api/tenants/${tenant.id}`, {
      method: 'PATCH',
      body: { name: 'Design & Media Society', type: 'society' },
    });
    expect(updated.status).toBe(200);
    expect(updated.data.tenant.name).toBe('Design & Media Society');

    const memberAttempt = await api(member, `/api/tenants/${tenant.id}`, { method: 'PATCH', body: { name: 'Member Rename' } });
    expect(memberAttempt.status).toBe(403);
    expect(memberAttempt.error.code).toBe('forbidden');
    expect(memberAttempt.error.message).toMatch(/owner/i);

    const outsiderAttempt = await api(outsider, `/api/tenants/${tenant.id}`, { method: 'PATCH', body: { name: 'Outsider Rename' } });
    expect(outsiderAttempt.status).toBe(404);

    const empty = await api(owner, `/api/tenants/${tenant.id}`, { method: 'PATCH', body: {} });
    expect(empty.status).toBe(400);
    const badType = await api(owner, `/api/tenants/${tenant.id}`, { method: 'PATCH', body: { type: 'cult' } });
    expect(badType.status).toBe(400);

    // Members can still read the workspace.
    expect((await api(member, `/api/tenants/${tenant.id}`)).status).toBe(200);
    expect((await api(outsider, `/api/tenants/${tenant.id}`)).status).toBe(404);
  });

  it('enforces the workspace-creation rate limit', async () => {
    const owner = await registerUser('Prolific Creator');
    for (let i = 0; i < 10; i += 1) {
      const response = await api(owner, '/api/tenants', { method: 'POST', body: { name: `Club ${i}`, type: 'club' } });
      expect(response.status, `creation ${i + 1}`).toBe(201);
    }
    const blocked = await api(owner, '/api/tenants', { method: 'POST', body: { name: 'Club 11', type: 'club' } });
    expect(blocked.status).toBe(429);
    expect(blocked.error.code).toBe('rate_limited');
    expect(blocked.headers.get('retry-after')).toBeTruthy();
  });
});

describe('invite codes', () => {
  it('generates a strong, hashed, owner-only invite code', async () => {
    const owner = await registerUser('Invite Owner');
    const tenant = await createWorkspace(owner);
    const invite = await createInvite(owner, tenant.id, { maxUses: 3, expiresInHours: 48 });
    expect(invite.status, JSON.stringify(invite.json)).toBe(201);
    const { code, invite: summary } = invite.data;
    expect(code).toMatch(/^[A-Z2-9]{4}(-[A-Z2-9]{4}){3}$/);
    expect(code).not.toMatch(/[01IO]/);
    expect(summary).toMatchObject({ status: 'active', maxUses: 3, usedCount: 0, role: 'member' });

    // Only the SHA-256 hash of the canonical code is stored.
    const row = (await db.query(`select code_hash, role, max_uses, used_count, created_by from public.invitations where id = $1`, [summary.id])).rows[0];
    expect(row.code_hash).toBe(sha256Hex(normalizeInviteCode(code)));
    expect(row.code_hash).not.toBe(code);
    expect(row.code_hash).toHaveLength(64);
    expect(row.role).toBe('member');

    // Members and outsiders cannot create or list invites.
    const member = await registerUser('Regular Member');
    expect((await joinWithInvite(member, code)).status).toBe(200);
    const memberCreate = await api(member, `/api/tenants/${tenant.id}/invites`, { method: 'POST', body: { maxUses: 1 } });
    expect(memberCreate.status).toBe(403);
    expect(memberCreate.error.message).toMatch(/owners/i);
    const memberList = await api(member, `/api/tenants/${tenant.id}/invites`);
    expect(memberList.status).toBe(403);

    const outsider = await registerUser('Outsider');
    expect((await api(outsider, `/api/tenants/${tenant.id}/invites`, { method: 'POST', body: { maxUses: 1 } })).status).toBe(404);

    // The owner sees invite metadata (but never the plaintext code).
    const list = await api(owner, `/api/tenants/${tenant.id}/invites`);
    expect(list.status).toBe(200);
    expect(list.data.invites[0]).toMatchObject({ id: summary.id, status: 'active', maxUses: 3, usedCount: 1 });
    expect(list.text).not.toContain(code);
    expect(list.text).not.toContain('code_hash');
  });

  it('validates invite creation parameters', async () => {
    const owner = await registerUser();
    const tenant = await createWorkspace(owner);
    for (const body of [
      { expiresInHours: 0, maxUses: 1 },
      { expiresInHours: 169, maxUses: 1 },
      { expiresInHours: 24, maxUses: 0 },
      { expiresInHours: 24, maxUses: 51 },
      { expiresInHours: 'soon', maxUses: 1 },
    ]) {
      const response = await api(owner, `/api/tenants/${tenant.id}/invites`, { method: 'POST', body });
      expect(response.status, JSON.stringify(body)).toBe(400);
    }
  });

  it('joins with a valid code, records membership and rejects reuse by the same user', async () => {
    const owner = await registerUser('Owner Alpha');
    const tenant = await createWorkspace(owner, { name: 'Coding Club' });
    const invite = await createInvite(owner, tenant.id, { maxUses: 1 });
    const joiner = await registerUser('New Joiner');

    const joined = await joinWithInvite(joiner, invite.data.code.toLowerCase());
    expect(joined.status, JSON.stringify(joined.json)).toBe(200);
    expect(joined.data.tenant).toMatchObject({ id: tenant.id, name: 'Coding Club', role: 'member', memberCount: 2 });

    const again = await joinWithInvite(joiner, invite.data.code);
    expect(again.status).toBe(409);
    expect(again.error.code).toBe('already_member');

    // Single-use code is now exhausted for everyone else.
    const second = await registerUser('Second Joiner');
    const exhausted = await joinWithInvite(second, invite.data.code);
    expect(exhausted.status).toBe(410);
    expect(exhausted.error.code).toBe('invite_exhausted');

    const members = await api(joiner, `/api/tenants/${tenant.id}/members`);
    expect(members.status).toBe(200);
    expect(members.data.role).toBe('member');
    expect(members.data.members.map((m: any) => [m.role, m.fullName])).toEqual([
      ['owner', 'Owner Alpha'],
      ['member', 'New Joiner'],
    ]);
  });

  it('rejects invalid, expired and revoked codes with clear errors', async () => {
    const owner = await registerUser('Owner Beta');
    const tenant = await createWorkspace(owner);
    const joiner = await registerUser('Hopeful Joiner');

    const invalid = await joinWithInvite(joiner, 'ZZZZ-ZZZZ-ZZZZ-ZZZZ');
    expect(invalid.status).toBe(400);
    expect(invalid.error.code).toBe('invalid_invite');
    expect(invalid.error.message).toBe('That invite code is not valid.');

    const short = await joinWithInvite(joiner, 'abcd');
    expect(short.status).toBe(400);
    expect(short.error.code).toBe('invalid_invite');

    // Expired invite (backdated through the database).
    const expiring = await createInvite(owner, tenant.id);
    await db.query(
      `update public.invitations set created_at = now() - interval '2 hours', expires_at = now() - interval '1 hour' where id = $1`,
      [expiring.data.invite.id],
    );
    const expired = await joinWithInvite(joiner, expiring.data.code);
    expect(expired.status).toBe(410);
    expect(expired.error.code).toBe('invite_expired');
    expect(expired.error.message).toMatch(/expired/i);

    // Revoked invite.
    const revocable = await createInvite(owner, tenant.id);
    const revokedResponse = await api(owner, `/api/tenants/${tenant.id}/invites/${revocable.data.invite.id}`, { method: 'DELETE' });
    expect(revokedResponse.status).toBe(200);
    expect(revokedResponse.data.revokedAt).toBeTruthy();
    const revoked = await joinWithInvite(joiner, revocable.data.code);
    expect(revoked.status).toBe(410);
    expect(revoked.error.code).toBe('invite_revoked');

    // Revoking again is a conflict; revoking an unknown invite is 404.
    const again = await api(owner, `/api/tenants/${tenant.id}/invites/${revocable.data.invite.id}`, { method: 'DELETE' });
    expect(again.status).toBe(409);
    const unknown = await api(owner, `/api/tenants/${tenant.id}/invites/00000000-0000-4000-8000-000000000000`, { method: 'DELETE' });
    expect(unknown.status).toBe(404);

    // Non-owner cannot revoke.
    const member = await registerUser('Member Revoker');
    const usable = await createInvite(owner, tenant.id);
    expect((await joinWithInvite(member, usable.data.code)).status).toBe(200);
    const memberRevoke = await api(member, `/api/tenants/${tenant.id}/invites/${usable.data.invite.id}`, { method: 'DELETE' });
    expect(memberRevoke.status).toBe(403);

    // Joiner never became a member.
    expect((await api(joiner, `/api/tenants/${tenant.id}`)).status).toBe(404);
  });

  it('honours multi-use codes and blocks the 11th attempt in a minute', async () => {
    const owner = await registerUser('Owner Multi');
    const tenant = await createWorkspace(owner);
    const invite = await createInvite(owner, tenant.id, { maxUses: 2 });
    const first = await registerUser();
    const second = await registerUser();
    const third = await registerUser();
    expect((await joinWithInvite(first, invite.data.code)).status).toBe(200);
    expect((await joinWithInvite(second, invite.data.code)).status).toBe(200);
    const thirdJoin = await joinWithInvite(third, invite.data.code);
    expect(thirdJoin.status).toBe(410);
    expect(thirdJoin.error.code).toBe('invite_exhausted');

    // Brute-force guard: 10 attempts per minute per user.
    const attacker = await registerUser('Code Guesser');
    for (let i = 0; i < 10; i += 1) {
      const attempt = await joinWithInvite(attacker, `AAAA-BBBB-CCCC-${String(2200 + i)}`);
      expect(attempt.status).toBe(400);
    }
    const blocked = await joinWithInvite(attacker, 'AAAA-BBBB-CCCC-9999');
    expect(blocked.status).toBe(429);
    expect(blocked.error.code).toBe('rate_limited');
    expect(blocked.headers.get('retry-after')).toBe('60');
  });
});

describe('member management', () => {
  it('lets owners remove members, lets members leave, and protects owners', async () => {
    const owner = await registerUser('Team Owner');
    const tenant = await createWorkspace(owner, { name: 'Team Space' });

    const inviteMember = await createInvite(owner, tenant.id);
    const member = await registerUser('Team Member');
    expect((await joinWithInvite(member, inviteMember.data.code)).status).toBe(200);

    const inviteMember2 = await createInvite(owner, tenant.id);
    const member2 = await registerUser('Second Member');
    expect((await joinWithInvite(member2, inviteMember2.data.code)).status).toBe(200);

    const inviteMember3 = await createInvite(owner, tenant.id);
    const member3 = await registerUser('Third Member');
    expect((await joinWithInvite(member3, inviteMember3.data.code)).status).toBe(200);

    // A member cannot remove another member or the owner.
    const removeOther = await api(member, `/api/tenants/${tenant.id}/members/${member2.userId}`, { method: 'DELETE' });
    expect(removeOther.status).toBe(403);
    const removeOwner = await api(member, `/api/tenants/${tenant.id}/members/${owner.userId}`, { method: 'DELETE' });
    expect(removeOwner.status).toBe(403);

    // The owner cannot leave (no orphaned workspaces) and cannot be removed.
    const ownerLeave = await api(owner, `/api/tenants/${tenant.id}/members/${owner.userId}`, { method: 'DELETE' });
    expect(ownerLeave.status).toBe(400);
    expect(ownerLeave.error.code).toBe('owner_cannot_leave');

    // Owner removes a member.
    const removed = await api(owner, `/api/tenants/${tenant.id}/members/${member2.userId}`, { method: 'DELETE' });
    expect(removed.status).toBe(200);
    expect(removed.data).toMatchObject({ removed: true, left: false, userId: member2.userId });
    expect((await api(member2, `/api/tenants/${tenant.id}`)).status).toBe(404);
    expect((await api(member2, `/api/tenants/${tenant.id}/members`)).status).toBe(404);

    // A member leaves on their own.
    const left = await api(member3, `/api/tenants/${tenant.id}/members/${member3.userId}`, { method: 'DELETE' });
    expect(left.status).toBe(200);
    expect(left.data.left).toBe(true);
    expect((await api(member3, `/api/tenants/${tenant.id}`)).status).toBe(404);

    // Remaining members: owner + original member.
    const members = await api(member, `/api/tenants/${tenant.id}/members`);
    expect(members.status).toBe(200);
    expect(members.data.members).toHaveLength(2);
    expect(members.data.members.filter((m: any) => m.role === 'owner')).toHaveLength(1);
    expect(members.data.members.find((m: any) => m.role === 'owner')).toMatchObject({
      userId: owner.userId,
      fullName: 'Team Owner',
      email: owner.email,
    });

    // Removing an unknown member → 404.
    const unknown = await api(owner, `/api/tenants/${tenant.id}/members/${randomUserId()}`, { method: 'DELETE' });
    expect(unknown.status).toBe(404);
  });
});

function randomUserId(): string {
  return '00000000-0000-4000-8000-000000000001';
}
