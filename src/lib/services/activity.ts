import { z } from 'zod';
import { APP_CONFIG } from '@/config/app-config';
import { withUser, type Tx } from '@/lib/db/pool';
import { getMembership } from './usage';

export type ActivityAction =
  | 'upload'
  | 'download'
  | 'share'
  | 'restore'
  | 'delete'
  | 'share_revoked'
  | 'invite_created'
  | 'invite_revoked'
  | 'member_joined'
  | 'member_removed'
  | 'workspace_created'
  | 'workspace_updated';

export type LogActivityInput = {
  tenantId: string;
  userId: string | null;
  action: ActivityAction;
  fileId?: string | null;
  metadata?: Record<string, unknown>;
};

/** Append an activity event. activity_logs is append-only (no update/delete policies). */
export async function logActivity(tx: Tx, input: LogActivityInput): Promise<string> {
  const result = await tx.query<{ id: string }>(
    `insert into public.activity_logs (tenant_id, user_id, action, file_id, metadata)
     values ($1, $2, $3, $4, $5::jsonb)
     returning id::text as id`,
    [input.tenantId, input.userId, input.action, input.fileId ?? null, JSON.stringify(input.metadata ?? {})],
  );
  return result.rows[0].id;
}

export const listActivityQuerySchema = z.object({
  filter: z
    .enum(['all', 'uploads', 'downloads', 'shares', 'restores', 'deletes', 'workspace'])
    .optional()
    .default('all'),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(APP_CONFIG.pagination.activityMax, `limit can be at most ${APP_CONFIG.pagination.activityMax}.`)
    .optional()
    .default(APP_CONFIG.pagination.activityDefault),
  cursor: z
    .string()
    .regex(/^\d+$/, 'cursor must be a numeric activity id.')
    .optional(),
});

export type ActivityItem = {
  id: string;
  action: ActivityAction;
  fileName: string | null;
  fileId: string | null;
  actor: { fullName: string; email: string } | null;
  metadata: Record<string, unknown>;
  createdAt: string;
};

const ACTIVITY_FILTERS: Record<string, ActivityAction[] | null> = {
  all: null,
  uploads: ['upload'],
  downloads: ['download'],
  shares: ['share', 'share_revoked'],
  restores: ['restore'],
  deletes: ['delete'],
  workspace: [
    'member_joined',
    'member_removed',
    'invite_created',
    'invite_revoked',
    'workspace_created',
    'workspace_updated',
  ],
};

/** Tenant-scoped activity feed, newest first, with cursor pagination. */
export async function listActivity(
  userId: string,
  tenantId: string,
  query: z.infer<typeof listActivityQuerySchema>,
): Promise<{ items: ActivityItem[]; nextCursor: string | null }> {
  return withUser(userId, async (tx) => {
    await getMembership(tx, tenantId, userId);

    const params: unknown[] = [tenantId];
    const conditions: string[] = ['a.tenant_id = $1'];

    const actions = ACTIVITY_FILTERS[query.filter];
    if (actions) {
      params.push(actions);
      conditions.push(`a.action = any($${params.length}::text[])`);
    }
    if (query.cursor) {
      params.push(query.cursor);
      conditions.push(`a.id < $${params.length}::bigint`);
    }

    const limit = query.limit;
    params.push(limit + 1);

    const result = await tx.query<{
      id: string;
      action: ActivityAction;
      file_id: string | null;
      actor_name: string | null;
      actor_email: string | null;
      metadata: Record<string, unknown>;
      created_at: string;
      resolved_file_name: string | null;
    }>(
      `select a.id::text as id, a.action, a.file_id,
              case when a.user_id is null then null else coalesce(p.full_name, '') end as actor_name,
              case when a.user_id is null then null else coalesce(p.email, '') end as actor_email,
              a.metadata, a.created_at,
              f.name as resolved_file_name
         from public.activity_logs a
         left join public.profiles p on p.id = a.user_id
         left join public.files f on f.id = a.file_id and f.tenant_id = a.tenant_id
        where ${conditions.join(' and ')}
        order by a.id desc
        limit $${params.length}`,
      params,
    );

    const hasMore = result.rows.length > limit;
    const rows = hasMore ? result.rows.slice(0, limit) : result.rows;
    const items: ActivityItem[] = rows.map((row) => {
      const metadata = (row.metadata ?? {}) as Record<string, unknown>;
      const metadataName = typeof metadata.fileName === 'string' ? metadata.fileName : null;
      return {
        id: row.id,
        action: row.action,
        fileName: row.resolved_file_name ?? metadataName,
        fileId: row.file_id,
        actor:
          row.actor_name === null
            ? null
            : { fullName: row.actor_name, email: row.actor_email ?? '' },
        metadata,
        createdAt: row.created_at,
      };
    });

    return {
      items,
      nextCursor: hasMore ? rows[rows.length - 1]?.id ?? null : null,
    };
  });
}
