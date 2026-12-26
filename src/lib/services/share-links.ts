import { z } from 'zod';
import { APP_CONFIG, type AllowedExtension } from '@/config/app-config';
import { apiErrors } from '@/lib/api/errors';
import { generateShareToken, hashShareToken } from '@/lib/crypto';
import { withAnonymous, withUser } from '@/lib/db/pool';
import { fileTypeFromMime } from '@/lib/files/validation';
import { logActivity } from './activity';
import { enforceRateLimit, RATE_LIMITS } from './rate-limit';
import { getMembership, type WorkspaceRole } from './usage';

export type ShareLinkStatus = 'active' | 'expired' | 'revoked';

export type ShareLinkItem = {
  id: string;
  fileId: string;
  fileName: string;
  fileType: AllowedExtension;
  status: ShareLinkStatus;
  createdAt: string;
  expiresAt: string;
  revokedAt: string | null;
  lastAccessedAt: string | null;
  accessCount: number;
  createdBy: { id: string; fullName: string };
  canRevoke: boolean;
};

export type CreatedShareLink = {
  id: string;
  fileId: string;
  fileName: string;
  /** Plaintext token — returned exactly once and never stored. */
  token: string;
  path: string;
  createdAt: string;
  expiresAt: string;
};

export const shareLinksQuerySchema = z.object({
  status: z.enum(['all', 'active', 'expired', 'revoked']).optional().default('all'),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(APP_CONFIG.pagination.sharesMax)
    .optional()
    .default(APP_CONFIG.pagination.sharesDefault),
});

/**
 * Create a share link. The response is the ONLY time the plaintext token
 * exists outside the URL — the database stores just its SHA-256 hash.
 * Expiry is exactly APP_CONFIG.shareLinkTtlSeconds (10 minutes) from creation.
 */
export async function createShareLink(userId: string, fileId: string): Promise<CreatedShareLink> {
  return withUser(userId, async (tx) => {
    await enforceRateLimit(
      tx,
      `share-create:${userId}`,
      RATE_LIMITS.shareCreate,
      'Too many share links created. Please wait a moment and try again.',
    );

    const fileResult = await tx.query<{ id: string; tenant_id: string; name: string }>(
      `select id, tenant_id, name from public.files where id = $1`,
      [fileId],
    );
    const file = fileResult.rows[0];
    if (!file) {
      throw apiErrors.notFound('File not found.');
    }

    const token = generateShareToken();
    const tokenHash = hashShareToken(token);

    // created_at and expires_at are evaluated in one statement so the lifetime
    // is exactly 600 seconds. RLS enforces expires_at <= created_at + 10 min.
    const inserted = await tx.query<{ id: string; created_at: string; expires_at: string }>(
      `insert into public.share_links (tenant_id, file_id, token_hash, created_by, created_at, expires_at)
       values ($1, $2, $3, $4, now(), now() + make_interval(secs => $5::int))
       returning id, created_at, expires_at`,
      [file.tenant_id, file.id, tokenHash, userId, APP_CONFIG.shareLinkTtlSeconds],
    );
    const link = inserted.rows[0];

    await logActivity(tx, {
      tenantId: file.tenant_id,
      userId,
      action: 'share',
      fileId: file.id,
      metadata: { fileName: file.name, shareLinkId: link.id, expiresAt: link.expires_at },
    });

    return {
      id: link.id,
      fileId: file.id,
      fileName: file.name,
      token,
      path: `/s/${token}`,
      createdAt: link.created_at,
      expiresAt: link.expires_at,
    };
  });
}

/** List share links of a workspace (members can view; revoke is role-checked). */
export async function listShareLinks(
  userId: string,
  tenantId: string,
  query: z.infer<typeof shareLinksQuerySchema>,
): Promise<{ role: WorkspaceRole; items: ShareLinkItem[] }> {
  return withUser(userId, async (tx) => {
    const membership = await getMembership(tx, tenantId, userId);

    const statusCondition =
      query.status === 'active'
        ? `and sl.revoked_at is null and sl.expires_at > now()`
        : query.status === 'expired'
          ? `and sl.revoked_at is null and sl.expires_at <= now()`
          : query.status === 'revoked'
            ? `and sl.revoked_at is not null`
            : '';

    const result = await tx.query<{
      id: string;
      file_id: string;
      file_name: string;
      file_mime: string;
      status: ShareLinkStatus;
      created_at: string;
      expires_at: string;
      revoked_at: string | null;
      last_accessed_at: string | null;
      access_count: number;
      created_by: string;
      creator_name: string;
    }>(
      `select sl.id, sl.file_id, f.name as file_name, f.mime_type as file_mime,
              case
                when sl.revoked_at is not null then 'revoked'
                when sl.expires_at <= now() then 'expired'
                else 'active'
              end as status,
              sl.created_at, sl.expires_at, sl.revoked_at, sl.last_accessed_at, sl.access_count,
              sl.created_by, coalesce(p.full_name, '') as creator_name
         from public.share_links sl
         join public.files f on f.id = sl.file_id and f.tenant_id = sl.tenant_id
         left join public.profiles p on p.id = sl.created_by
        where sl.tenant_id = $1 ${statusCondition}
        order by sl.created_at desc
        limit $2`,
      [tenantId, query.limit],
    );

    return {
      role: membership.role,
      items: result.rows.map((row) => ({
        id: row.id,
        fileId: row.file_id,
        fileName: row.file_name,
        fileType: fileTypeFromMime(row.file_mime) ?? 'pdf',
        status: row.status,
        createdAt: row.created_at,
        expiresAt: row.expires_at,
        revokedAt: row.revoked_at,
        lastAccessedAt: row.last_accessed_at,
        accessCount: row.access_count,
        createdBy: { id: row.created_by, fullName: row.creator_name },
        canRevoke: row.status === 'active' && (row.created_by === userId || membership.role === 'owner'),
      })),
    };
  });
}

/** Revoke a share link (creator or workspace owner). */
export async function revokeShareLink(
  userId: string,
  shareLinkId: string,
): Promise<{ id: string; revokedAt: string; alreadyRevoked: boolean }> {
  return withUser(userId, async (tx) => {
    const linkResult = await tx.query<{
      id: string;
      tenant_id: string;
      file_id: string;
      file_name: string;
      created_by: string;
      revoked_at: string | null;
    }>(
      `select sl.id, sl.tenant_id, sl.file_id, f.name as file_name, sl.created_by, sl.revoked_at
         from public.share_links sl
         join public.files f on f.id = sl.file_id and f.tenant_id = sl.tenant_id
        where sl.id = $1`,
      [shareLinkId],
    );
    const link = linkResult.rows[0];
    if (!link) {
      throw apiErrors.notFound('Share link not found.');
    }

    const membership = await getMembership(tx, link.tenant_id, userId);
    if (link.created_by !== userId && membership.role !== 'owner') {
      throw apiErrors.forbidden('Only the link creator or a workspace owner can revoke this link.');
    }
    if (link.revoked_at) {
      return { id: link.id, revokedAt: link.revoked_at, alreadyRevoked: true };
    }

    const updated = await tx.query<{ revoked_at: string }>(
      `update public.share_links set revoked_at = now() where id = $1 returning revoked_at`,
      [link.id],
    );
    await logActivity(tx, {
      tenantId: link.tenant_id,
      userId,
      action: 'share_revoked',
      fileId: link.file_id,
      metadata: { fileName: link.file_name, shareLinkId: link.id },
    });
    return { id: link.id, revokedAt: updated.rows[0].revoked_at, alreadyRevoked: false };
  });
}

export type ShareResolveResult =
  | { status: 'rate_limited' }
  | { status: 'not_found' | 'expired' | 'revoked' | 'file_missing' }
  | {
      status: 'ok';
      shareLinkId: string;
      fileName: string;
      mimeType: string;
      sizeBytes: number;
      bucket: string;
      objectPath: string;
      expiresAt: string;
    };

/**
 * Validate a public share token as the anonymous RLS role. RLS hides every
 * tenant table; only app_resolve_share_link() and app_record_share_download()
 * are callable. A successful resolution atomically counts the access and
 * appends a `download` activity event.
 */
export async function resolvePublicShareToken(token: string): Promise<ShareResolveResult> {
  const tokenHash = hashShareToken(token);
  return withAnonymous(async (tx) => {
    const allowed = await tx.query<{ allowed: boolean }>(`select public.app_rate_limit($1, $2, $3) as allowed`, [
      `share-resolve:${tokenHash}`,
      RATE_LIMITS.shareResolve.limit,
      RATE_LIMITS.shareResolve.windowSeconds,
    ]);
    if (allowed.rows[0]?.allowed !== true) {
      return { status: 'rate_limited' as const };
    }

    const resolved = await tx.query<{
      status: string;
      share_link_id: string | null;
      file_name: string | null;
      mime_type: string | null;
      size_bytes: string | null;
      bucket: string | null;
      object_path: string | null;
      expires_at: string | null;
    }>(
      `select status, share_link_id, file_name, mime_type, size_bytes::text as size_bytes,
              bucket, object_path, expires_at
         from public.app_resolve_share_link($1)`,
      [tokenHash],
    );
    const row = resolved.rows[0];
    if (!row || row.status !== 'ok' || !row.share_link_id) {
      const status = row?.status;
      if (status === 'expired' || status === 'revoked' || status === 'file_missing') {
        return { status };
      }
      return { status: 'not_found' as const };
    }

    const recorded = await tx.query<{ ok: boolean }>(`select public.app_record_share_download($1) as ok`, [
      row.share_link_id,
    ]);
    if (recorded.rows[0]?.ok !== true) {
      return { status: 'file_missing' as const };
    }

    return {
      status: 'ok' as const,
      shareLinkId: row.share_link_id,
      fileName: row.file_name ?? 'download',
      mimeType: row.mime_type ?? 'application/octet-stream',
      sizeBytes: Number(row.size_bytes ?? 0),
      bucket: row.bucket ?? APP_CONFIG.storageBucket,
      objectPath: row.object_path ?? '',
      expiresAt: row.expires_at ?? new Date().toISOString(),
    };
  });
}
