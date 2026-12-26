import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { APP_CONFIG, type TenantType } from '@/config/app-config';
import { ApiError, apiErrors } from '@/lib/api/errors';
import { generateInviteCode, hashInviteCode, normalizeInviteCode } from '@/lib/crypto';
import { withUser, type Tx } from '@/lib/db/pool';
import { usagePercent } from '@/lib/format';
import { logActivity } from './activity';
import { consumeRateLimit, RATE_LIMITS } from './rate-limit';
import { getMembership, recordUsageSnapshot, requireOwner, type WorkspaceRole } from './usage';

export type TenantSummary = {
  id: string;
  name: string;
  type: TenantType;
  role: WorkspaceRole;
  quotaBytes: number;
  usedBytes: number;
  remainingBytes: number;
  usagePercent: number;
  fileCount: number;
  versionCount: number;
  memberCount: number;
  createdAt: string;
  updatedAt: string;
};

export type TenantMember = {
  userId: string;
  fullName: string;
  email: string;
  role: WorkspaceRole;
  joinedAt: string;
};

export type InviteStatus = 'active' | 'expired' | 'exhausted' | 'revoked';

export type InviteSummary = {
  id: string;
  role: 'member';
  status: InviteStatus;
  createdAt: string;
  expiresAt: string;
  maxUses: number;
  usedCount: number;
  revokedAt: string | null;
  createdByName: string;
};

// ---------------------------------------------------------------------------
// Validation schemas (shared by the API routes)
// ---------------------------------------------------------------------------
export const createTenantSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Workspace name must be at least 2 characters.')
    .max(APP_CONFIG.tenant.maxNameLength, `Workspace name must be at most ${APP_CONFIG.tenant.maxNameLength} characters.`),
  type: z.enum(APP_CONFIG.tenantTypes, { message: 'Choose a valid workspace type.' }),
});

export const updateTenantSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, 'Workspace name must be at least 2 characters.')
      .max(APP_CONFIG.tenant.maxNameLength, `Workspace name must be at most ${APP_CONFIG.tenant.maxNameLength} characters.`)
      .optional(),
    type: z.enum(APP_CONFIG.tenantTypes, { message: 'Choose a valid workspace type.' }).optional(),
  })
  .refine((value) => value.name !== undefined || value.type !== undefined, {
    message: 'Provide a workspace name or type to update.',
  });

export const joinTenantSchema = z.object({
  code: z.string().trim().min(4, 'Enter a valid invite code.').max(64, 'That invite code is too long.'),
});

export const createInviteSchema = z.object({
  expiresInHours: z.coerce
    .number()
    .int()
    .min(1, 'Expiry must be at least 1 hour.')
    .max(APP_CONFIG.invite.maxExpiryHours, `Expiry can be at most ${APP_CONFIG.invite.maxExpiryHours} hours.`)
    .default(APP_CONFIG.invite.defaultExpiryHours),
  maxUses: z.coerce
    .number()
    .int()
    .min(1, 'An invite code must allow at least one use.')
    .max(APP_CONFIG.invite.maxUses, `An invite code can be used at most ${APP_CONFIG.invite.maxUses} times.`)
    .default(APP_CONFIG.invite.defaultMaxUses),
});

// ---------------------------------------------------------------------------
// SQL helpers
// ---------------------------------------------------------------------------
type TenantRow = {
  id: string;
  name: string;
  type: TenantType;
  quota_bytes: string;
  created_at: string;
  updated_at: string;
  role: WorkspaceRole;
  member_count: number;
  file_count: number;
  version_count: number;
  used_bytes: string;
};

const TENANT_SELECT = `
  select t.id, t.name, t.type, t.quota_bytes::text as quota_bytes, t.created_at, t.updated_at,
         tm.role,
         (select count(*)::int from public.tenant_members m2 where m2.tenant_id = t.id) as member_count,
         (select count(*)::int from public.files f where f.tenant_id = t.id) as file_count,
         (select count(*)::int from public.file_versions fv where fv.tenant_id = t.id) as version_count,
         coalesce((select sum(so.size_bytes) from public.storage_objects so
                    where so.tenant_id = t.id and so.ref_count > 0), 0)::text as used_bytes
    from public.tenants t
    join public.tenant_members tm on tm.tenant_id = t.id and tm.user_id = $1
`;

function mapTenantRow(row: TenantRow): TenantSummary {
  const quotaBytes = Number(row.quota_bytes);
  const usedBytes = Number(row.used_bytes);
  return {
    id: row.id,
    name: row.name,
    type: row.type,
    role: row.role,
    quotaBytes,
    usedBytes,
    remainingBytes: Math.max(0, quotaBytes - usedBytes),
    usagePercent: usagePercent(usedBytes, quotaBytes),
    fileCount: row.file_count,
    versionCount: row.version_count,
    memberCount: row.member_count,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function fetchTenantSummary(tx: Tx, tenantId: string, userId: string): Promise<TenantSummary> {
  const result = await tx.query<TenantRow>(`${TENANT_SELECT} where t.id = $2`, [userId, tenantId]);
  const row = result.rows[0];
  if (!row) {
    throw apiErrors.notFound('Workspace not found.');
  }
  return mapTenantRow(row);
}

// ---------------------------------------------------------------------------
// Tenants
// ---------------------------------------------------------------------------
export async function listTenants(userId: string): Promise<TenantSummary[]> {
  return withUser(userId, async (tx) => {
    const result = await tx.query<TenantRow>(`${TENANT_SELECT} order by tm.joined_at asc, t.created_at asc`, [userId]);
    return result.rows.map(mapTenantRow);
  });
}

export async function getTenant(userId: string, tenantId: string): Promise<{ tenant: TenantSummary; role: WorkspaceRole }> {
  return withUser(userId, async (tx) => {
    const tenant = await fetchTenantSummary(tx, tenantId, userId);
    return { tenant, role: tenant.role };
  });
}

export async function createTenant(userId: string, input: z.infer<typeof createTenantSchema>): Promise<TenantSummary> {
  // Committed separately so every attempt counts, even if the insert fails.
  await consumeRateLimit({
    userId,
    key: `tenant-create:${userId}`,
    rule: RATE_LIMITS.tenantCreate,
    message: 'You are creating workspaces too quickly. Please try again later.',
  });

  return withUser(userId, async (tx) => {
    // The DB trigger forces quota_bytes to the configured 15 MB and created_by
    // to auth.uid(); passing the configured values keeps intent explicit.
    //
    // The id is generated here because INSERT ... RETURNING would require the
    // SELECT policy (membership) to already pass, and the owner membership is
    // created in the very next statement.
    const tenantId = randomUUID();
    await tx.query(
      `insert into public.tenants (id, name, type, quota_bytes, created_by)
       values ($1, $2, $3, $4, $5)`,
      [tenantId, input.name, input.type, APP_CONFIG.tenantQuotaBytes, userId],
    );

    // RLS only allows this owner membership when created_by = auth.uid().
    await tx.query(
      `insert into public.tenant_members (tenant_id, user_id, role) values ($1, $2, 'owner')`,
      [tenantId, userId],
    );

    await logActivity(tx, {
      tenantId,
      userId,
      action: 'workspace_created',
      metadata: { name: input.name, type: input.type },
    });
    await recordUsageSnapshot(tx, tenantId, APP_CONFIG.tenantQuotaBytes, 'workspace_created');

    return fetchTenantSummary(tx, tenantId, userId);
  });
}

export async function updateTenant(
  userId: string,
  tenantId: string,
  input: z.infer<typeof updateTenantSchema>,
): Promise<TenantSummary> {
  return withUser(userId, async (tx) => {
    const membership = await requireOwner(tx, tenantId, userId);
    const nextName = input.name ?? membership.tenantName;
    const nextType = input.type ?? membership.tenantType;
    await tx.query(`update public.tenants set name = $2, type = $3 where id = $1`, [tenantId, nextName, nextType]);
    await logActivity(tx, {
      tenantId,
      userId,
      action: 'workspace_updated',
      metadata: {
        ...(input.name !== undefined ? { name: nextName } : {}),
        ...(input.type !== undefined ? { type: nextType } : {}),
      },
    });
    return fetchTenantSummary(tx, tenantId, userId);
  });
}

// ---------------------------------------------------------------------------
// Invite codes
// ---------------------------------------------------------------------------
export async function joinTenant(userId: string, input: z.infer<typeof joinTenantSchema>): Promise<TenantSummary> {
  // Brute-force protection: committed in its own transaction so invalid codes count.
  await consumeRateLimit({
    userId,
    key: `invite-redeem:${userId}`,
    rule: RATE_LIMITS.inviteRedeem,
    message: 'Too many invite attempts. Please wait a minute and try again.',
  });

  return withUser(userId, async (tx) => {
    const canonical = normalizeInviteCode(input.code);
    if (canonical.length !== APP_CONFIG.inviteCodeLength) {
      throw apiErrors.badRequest('That invite code is not valid.', 'invalid_invite');
    }

    // app_redeem_invite() locks the invitation row, checks expiry/revocation/
    // usage limit, increments used_count and inserts the membership atomically.
    const result = await tx.query<{ status: string; tenant_id: string | null; tenant_name: string | null; role: string | null }>(
      `select status, tenant_id, tenant_name, role from public.app_redeem_invite($1)`,
      [hashInviteCode(input.code)],
    );
    const row = result.rows[0];

    switch (row?.status) {
      case 'joined': {
        return fetchTenantSummary(tx, row.tenant_id as string, userId);
      }
      case 'already_member':
        throw apiErrors.conflict('already_member', 'You are already a member of this workspace.');
      case 'expired':
        throw new ApiError(410, 'invite_expired', 'This invite code has expired. Ask a workspace owner for a new one.');
      case 'exhausted':
        throw new ApiError(410, 'invite_exhausted', 'This invite code has already reached its usage limit.');
      case 'revoked':
        throw new ApiError(410, 'invite_revoked', 'This invite code has been revoked.');
      case 'unauthenticated':
        throw apiErrors.unauthorized();
      default:
        throw apiErrors.badRequest('That invite code is not valid.', 'invalid_invite');
    }
  });
}

export async function listInvites(
  userId: string,
  tenantId: string,
): Promise<{ role: WorkspaceRole; invites: InviteSummary[] }> {
  return withUser(userId, async (tx) => {
    const membership = await getMembership(tx, tenantId, userId);
    if (membership.role !== 'owner') {
      throw apiErrors.forbidden('Only workspace owners can manage invite codes.');
    }
    const result = await tx.query<{
      id: string;
      role: 'member';
      status: InviteStatus;
      created_at: string;
      expires_at: string;
      max_uses: number;
      used_count: number;
      revoked_at: string | null;
      created_by_name: string;
    }>(
      `select i.id, i.role,
              case
                when i.revoked_at is not null then 'revoked'
                when i.expires_at <= now() then 'expired'
                when i.used_count >= i.max_uses then 'exhausted'
                else 'active'
              end as status,
              i.created_at, i.expires_at, i.max_uses, i.used_count, i.revoked_at,
              coalesce(p.full_name, 'Workspace owner') as created_by_name
         from public.invitations i
         left join public.profiles p on p.id = i.created_by
        where i.tenant_id = $1
        order by i.created_at desc
        limit 100`,
      [tenantId],
    );
    return {
      role: membership.role,
      invites: result.rows.map((row) => ({
        id: row.id,
        role: row.role,
        status: row.status,
        createdAt: row.created_at,
        expiresAt: row.expires_at,
        maxUses: row.max_uses,
        usedCount: row.used_count,
        revokedAt: row.revoked_at,
        createdByName: row.created_by_name,
      })),
    };
  });
}

export async function createInvite(
  userId: string,
  tenantId: string,
  input: z.infer<typeof createInviteSchema>,
): Promise<{ invite: InviteSummary; code: string }> {
  await consumeRateLimit({
    userId,
    key: `invite-create:${userId}`,
    rule: RATE_LIMITS.inviteCreate,
    message: 'You are generating invite codes too quickly. Please try again later.',
  });

  return withUser(userId, async (tx) => {
    await requireOwner(tx, tenantId, userId);

    const { code, hash } = generateInviteCode();
    const result = await tx.query<{
      id: string;
      role: 'member';
      created_at: string;
      expires_at: string;
      max_uses: number;
    }>(
      `insert into public.invitations (tenant_id, code_hash, role, created_by, expires_at, max_uses)
       values ($1, $2, 'member', $3, now() + make_interval(hours => $4::int), $5)
       returning id, role, created_at, expires_at, max_uses`,
      [tenantId, hash, userId, input.expiresInHours, input.maxUses],
    );
    const row = result.rows[0];

    await logActivity(tx, {
      tenantId,
      userId,
      action: 'invite_created',
      metadata: { inviteId: row.id, expiresAt: row.expires_at, maxUses: row.max_uses },
    });

    return {
      invite: {
        id: row.id,
        role: row.role,
        status: 'active',
        createdAt: row.created_at,
        expiresAt: row.expires_at,
        maxUses: row.max_uses,
        usedCount: 0,
        revokedAt: null,
        createdByName: 'You',
      },
      // The plaintext code is returned exactly once; only its hash is stored.
      code,
    };
  });
}

export async function revokeInvite(
  userId: string,
  tenantId: string,
  inviteId: string,
): Promise<{ id: string; revokedAt: string }> {
  return withUser(userId, async (tx) => {
    await requireOwner(tx, tenantId, userId);

    const updated = await tx.query<{ id: string; revoked_at: string }>(
      `update public.invitations
          set revoked_at = now()
        where id = $1 and tenant_id = $2 and revoked_at is null and expires_at > now()
        returning id, revoked_at`,
      [inviteId, tenantId],
    );
    const row = updated.rows[0];
    if (!row) {
      const existing = await tx.query<{ id: string }>(
        `select id from public.invitations where id = $1 and tenant_id = $2`,
        [inviteId, tenantId],
      );
      if (!existing.rowCount) {
        throw apiErrors.notFound('Invite code not found.');
      }
      throw apiErrors.conflict('invite_not_active', 'This invite code is no longer active.');
    }

    await logActivity(tx, {
      tenantId,
      userId,
      action: 'invite_revoked',
      metadata: { inviteId },
    });
    return { id: row.id, revokedAt: row.revoked_at };
  });
}

// ---------------------------------------------------------------------------
// Members
// ---------------------------------------------------------------------------
export async function listMembers(
  userId: string,
  tenantId: string,
): Promise<{ role: WorkspaceRole; members: TenantMember[] }> {
  return withUser(userId, async (tx) => {
    const membership = await getMembership(tx, tenantId, userId);
    const result = await tx.query<{
      user_id: string;
      role: WorkspaceRole;
      joined_at: string;
      full_name: string;
      email: string;
    }>(
      `select tm.user_id, tm.role, tm.joined_at,
              coalesce(p.full_name, '') as full_name, coalesce(p.email, '') as email
         from public.tenant_members tm
         left join public.profiles p on p.id = tm.user_id
        where tm.tenant_id = $1
        order by case when tm.role = 'owner' then 0 else 1 end, tm.joined_at asc`,
      [tenantId],
    );
    return {
      role: membership.role,
      members: result.rows.map((row) => ({
        userId: row.user_id,
        fullName: row.full_name,
        email: row.email,
        role: row.role,
        joinedAt: row.joined_at,
      })),
    };
  });
}

export async function removeMember(
  userId: string,
  tenantId: string,
  targetUserId: string,
): Promise<{ removed: true; userId: string; left: boolean }> {
  return withUser(userId, async (tx) => {
    const membership = await getMembership(tx, tenantId, userId);
    const target = await tx.query<{ user_id: string; role: WorkspaceRole; full_name: string | null }>(
      `select tm.user_id, tm.role, p.full_name
         from public.tenant_members tm
         left join public.profiles p on p.id = tm.user_id
        where tm.tenant_id = $1 and tm.user_id = $2`,
      [tenantId, targetUserId],
    );
    const targetRow = target.rows[0];
    if (!targetRow) {
      throw apiErrors.notFound('Member not found.');
    }
    if (targetRow.role === 'owner') {
      if (targetUserId === userId) {
        throw apiErrors.badRequest('Workspace owners cannot leave their own workspace.', 'owner_cannot_leave');
      }
      throw apiErrors.forbidden('Workspace owners cannot be removed.');
    }
    if (targetUserId !== userId && membership.role !== 'owner') {
      throw apiErrors.forbidden('Only workspace owners can remove other members.');
    }

    // Log first: when a member leaves on their own, the activity policy requires
    // them to still be a member at the moment the log row is inserted.
    await logActivity(tx, {
      tenantId,
      userId,
      action: 'member_removed',
      metadata: {
        removedUserId: targetUserId,
        removedName: targetRow.full_name ?? '',
        left: targetUserId === userId,
      },
    });

    // RLS also restricts this DELETE to members removing themselves or owners
    // removing member rows.
    await tx.query(`delete from public.tenant_members where tenant_id = $1 and user_id = $2 and role = 'member'`, [
      tenantId,
      targetUserId,
    ]);
    return { removed: true, userId: targetUserId, left: targetUserId === userId };
  });
}
