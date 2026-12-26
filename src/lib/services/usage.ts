import { apiErrors } from '@/lib/api/errors';
import { withUser, type Tx } from '@/lib/db/pool';
import { usagePercent } from '@/lib/format';

export type WorkspaceRole = 'owner' | 'member';

export type Membership = {
  role: WorkspaceRole;
  quotaBytes: number;
  tenantName: string;
  tenantType: string;
};

export type UsageSummary = {
  usedBytes: number;
  quotaBytes: number;
  remainingBytes: number;
  usagePercent: number;
  objectCount: number;
  fileCount: number;
  versionCount: number;
};

/**
 * Authoritative membership lookup for the current transaction (RLS is also in
 * force). Non-members receive 404 so the API never confirms that a tenant id
 * belongs to someone else.
 */
export async function getMembership(tx: Tx, tenantId: string, userId: string): Promise<Membership> {
  const result = await tx.query<{ role: WorkspaceRole; quota_bytes: string; name: string; type: string }>(
    `select tm.role, t.quota_bytes::text as quota_bytes, t.name, t.type
       from public.tenant_members tm
       join public.tenants t on t.id = tm.tenant_id
      where tm.tenant_id = $1 and tm.user_id = $2`,
    [tenantId, userId],
  );
  const row = result.rows[0];
  if (!row) {
    throw apiErrors.notFound('Workspace not found.');
  }
  return {
    role: row.role,
    quotaBytes: Number(row.quota_bytes),
    tenantName: row.name,
    tenantType: row.type,
  };
}

/** Assert that the caller holds a given role in the tenant. */
export async function requireOwner(tx: Tx, tenantId: string, userId: string): Promise<Membership> {
  const membership = await getMembership(tx, tenantId, userId);
  if (membership.role !== 'owner') {
    throw apiErrors.forbidden('Only workspace owners can perform this action.');
  }
  return membership;
}

/**
 * Lightweight membership check for multi-step flows (e.g. verifying a caller
 * belongs to a tenant before reading a staging upload from Storage).
 */
export async function assertTenantMembership(userId: string, tenantId: string): Promise<void> {
  await withUser(userId, async (tx) => {
    await getMembership(tx, tenantId, userId);
  });
}

/** Storage usage from authoritative database records (never from the client). */
export async function getUsage(tx: Tx, tenantId: string, quotaBytes: number): Promise<UsageSummary> {
  const objects = await tx.query<{ used: string; object_count: number }>(
    `select coalesce(sum(size_bytes), 0)::text as used, count(*)::int as object_count
       from public.storage_objects
      where tenant_id = $1 and ref_count > 0`,
    [tenantId],
  );
  const counts = await tx.query<{ file_count: number; version_count: number }>(
    `select (select count(*)::int from public.files where tenant_id = $1) as file_count,
            (select count(*)::int from public.file_versions where tenant_id = $1) as version_count`,
    [tenantId],
  );
  const usedBytes = Number(objects.rows[0]?.used ?? 0);
  const quota = Number(quotaBytes);
  return {
    usedBytes,
    quotaBytes: quota,
    remainingBytes: Math.max(0, quota - usedBytes),
    usagePercent: usagePercent(usedBytes, quota),
    objectCount: Number(objects.rows[0]?.object_count ?? 0),
    fileCount: Number(counts.rows[0]?.file_count ?? 0),
    versionCount: Number(counts.rows[0]?.version_count ?? 0),
  };
}

/**
 * Append a real usage snapshot after every storage-changing operation. The
 * analytics endpoint derives its historical series from these rows.
 */
export async function recordUsageSnapshot(
  tx: Tx,
  tenantId: string,
  quotaBytes: number,
  reason: string,
): Promise<UsageSummary> {
  const usage = await getUsage(tx, tenantId, quotaBytes);
  await tx.query(
    `insert into public.storage_usage_history
       (tenant_id, used_bytes, object_count, file_count, version_count, reason)
     values ($1, $2, $3, $4, $5, $6)`,
    [tenantId, usage.usedBytes, usage.objectCount, usage.fileCount, usage.versionCount, reason],
  );
  return usage;
}
