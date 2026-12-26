import { z } from 'zod';
import { APP_CONFIG, type AllowedExtension } from '@/config/app-config';
import { apiErrors } from '@/lib/api/errors';
import { withUser } from '@/lib/db/pool';
import { fileTypeFromMime } from '@/lib/files/validation';
import { usagePercent } from '@/lib/format';
import { getMembership, getUsage } from './usage';

export const analyticsQuerySchema = z.object({
  range: z.enum(['7d', '30d', 'all']).optional().default('7d'),
});

export type AnalyticsRange = '7d' | '30d' | 'all';

export type AnalyticsPoint = {
  date: string;
  usedBytes: number;
  fileCount: number;
  versionCount: number;
  uploads: number;
  downloads: number;
  restores: number;
  deletes: number;
  shares: number;
};

export type AnalyticsDistribution = {
  type: AllowedExtension;
  fileCount: number;
  currentBytes: number;
  storedBytes: number;
  objectCount: number;
};

export type AnalyticsResponse = {
  range: AnalyticsRange;
  rangeStart: string;
  rangeEnd: string;
  generatedAt: string;
  summary: {
    usedBytes: number;
    quotaBytes: number;
    remainingBytes: number;
    usagePercent: number;
    fileCount: number;
    versionCount: number;
    objectCount: number;
    activeShareLinks: number;
    activity: { uploads: number; downloads: number; restores: number; deletes: number; shares: number };
  };
  series: AnalyticsPoint[];
  distribution: AnalyticsDistribution[];
};

function utcDateString(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function addUtcDays(dateString: string, days: number): string {
  const date = new Date(`${dateString}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return utcDateString(date);
}

function minDate(a: string, b: string): string {
  return a <= b ? a : b;
}

function maxDate(a: string, b: string): string {
  return a >= b ? a : b;
}

/**
 * Storage analytics built exclusively from recorded data:
 *  - storage series: last real usage snapshot per UTC day (carried forward)
 *  - activity series: uploads/downloads/restores/deletes/shares from activity_logs
 *  - distribution: current storage objects and files grouped by MIME type
 */
export async function getTenantAnalytics(
  userId: string,
  tenantId: string,
  query: z.infer<typeof analyticsQuerySchema>,
): Promise<AnalyticsResponse> {
  return withUser(userId, async (tx) => {
    const membership = await getMembership(tx, tenantId, userId);

    const tenantResult = await tx.query<{ created_at: string }>(
      `select created_at from public.tenants where id = $1`,
      [tenantId],
    );
    const tenantCreatedAt = tenantResult.rows[0]?.created_at;
    if (!tenantCreatedAt) {
      throw apiErrors.notFound('Workspace not found.');
    }

    const today = utcDateString(new Date());
    const createdDate = utcDateString(new Date(tenantCreatedAt));
    const range: AnalyticsRange = query.range;

    const rawStart =
      range === '7d' ? addUtcDays(today, -6) : range === '30d' ? addUtcDays(today, -29) : createdDate;
    // Never invent history before the workspace existed.
    const rangeStart = minDate(maxDate(rawStart, createdDate), today);
    const rangeEnd = today;

    const usage = await getUsage(tx, tenantId, membership.quotaBytes);

    const storageResult = await tx.query<{
      date: string;
      used_bytes: string;
      file_count: number;
      version_count: number;
    }>(
      `with days as (
         select generate_series($2::date, $3::date, interval '1 day')::date as day
       )
       select to_char(d.day, 'YYYY-MM-DD') as date,
              coalesce((
                select h.used_bytes
                  from public.storage_usage_history h
                 where h.tenant_id = $1
                   and (h.recorded_at at time zone 'UTC')::date <= d.day
                 order by h.recorded_at desc, h.id desc
                 limit 1
              ), 0)::text as used_bytes,
              coalesce((
                select h.file_count
                  from public.storage_usage_history h
                 where h.tenant_id = $1
                   and (h.recorded_at at time zone 'UTC')::date <= d.day
                 order by h.recorded_at desc, h.id desc
                 limit 1
              ), 0)::int as file_count,
              coalesce((
                select h.version_count
                  from public.storage_usage_history h
                 where h.tenant_id = $1
                   and (h.recorded_at at time zone 'UTC')::date <= d.day
                 order by h.recorded_at desc, h.id desc
                 limit 1
              ), 0)::int as version_count
         from days d
        order by d.day asc`,
      [tenantId, rangeStart, rangeEnd],
    );

    const activityResult = await tx.query<{
      date: string;
      uploads: number;
      downloads: number;
      restores: number;
      deletes: number;
      shares: number;
    }>(
      `select to_char((a.created_at at time zone 'UTC')::date, 'YYYY-MM-DD') as date,
              count(*) filter (where a.action = 'upload')::int as uploads,
              count(*) filter (where a.action = 'download')::int as downloads,
              count(*) filter (where a.action = 'restore')::int as restores,
              count(*) filter (where a.action = 'delete')::int as deletes,
              count(*) filter (where a.action = 'share')::int as shares
         from public.activity_logs a
        where a.tenant_id = $1
          and a.created_at >= ($2::date::timestamp at time zone 'UTC')
          and a.created_at < (($3::date + 1)::timestamp at time zone 'UTC')
        group by 1`,
      [tenantId, rangeStart, rangeEnd],
    );

    const activityByDate = new Map(activityResult.rows.map((row) => [row.date, row]));

    const series: AnalyticsPoint[] = storageResult.rows.map((row) => {
      const activity = activityByDate.get(row.date);
      return {
        date: row.date,
        usedBytes: Number(row.used_bytes),
        fileCount: row.file_count,
        versionCount: row.version_count,
        uploads: activity?.uploads ?? 0,
        downloads: activity?.downloads ?? 0,
        restores: activity?.restores ?? 0,
        deletes: activity?.deletes ?? 0,
        shares: activity?.shares ?? 0,
      };
    });

    const activityTotals = series.reduce(
      (acc, point) => ({
        uploads: acc.uploads + point.uploads,
        downloads: acc.downloads + point.downloads,
        restores: acc.restores + point.restores,
        deletes: acc.deletes + point.deletes,
        shares: acc.shares + point.shares,
      }),
      { uploads: 0, downloads: 0, restores: 0, deletes: 0, shares: 0 },
    );

    const objectsByType = await tx.query<{ mime_type: string; object_count: number; stored_bytes: string }>(
      `select mime_type, count(*)::int as object_count, coalesce(sum(size_bytes), 0)::text as stored_bytes
         from public.storage_objects
        where tenant_id = $1 and ref_count > 0
        group by mime_type`,
      [tenantId],
    );
    const filesByType = await tx.query<{ mime_type: string; file_count: number; current_bytes: string }>(
      `select mime_type, count(*)::int as file_count, coalesce(sum(size_bytes), 0)::text as current_bytes
         from public.files
        where tenant_id = $1
        group by mime_type`,
      [tenantId],
    );

    const distributionMap = new Map<AllowedExtension, AnalyticsDistribution>();
    for (const ext of APP_CONFIG.allowedExtensions) {
      distributionMap.set(ext, { type: ext, fileCount: 0, currentBytes: 0, storedBytes: 0, objectCount: 0 });
    }
    for (const row of objectsByType.rows) {
      const ext = fileTypeFromMime(row.mime_type);
      if (!ext) continue;
      const entry = distributionMap.get(ext)!;
      entry.objectCount = row.object_count;
      entry.storedBytes = Number(row.stored_bytes);
    }
    for (const row of filesByType.rows) {
      const ext = fileTypeFromMime(row.mime_type);
      if (!ext) continue;
      const entry = distributionMap.get(ext)!;
      entry.fileCount = row.file_count;
      entry.currentBytes = Number(row.current_bytes);
    }

    const activeShareLinksResult = await tx.query<{ count: number }>(
      `select count(*)::int as count from public.share_links
        where tenant_id = $1 and revoked_at is null and expires_at > now()`,
      [tenantId],
    );

    return {
      range,
      rangeStart,
      rangeEnd,
      generatedAt: new Date().toISOString(),
      summary: {
        usedBytes: usage.usedBytes,
        quotaBytes: usage.quotaBytes,
        remainingBytes: usage.remainingBytes,
        usagePercent: usagePercent(usage.usedBytes, usage.quotaBytes),
        fileCount: usage.fileCount,
        versionCount: usage.versionCount,
        objectCount: usage.objectCount,
        activeShareLinks: activeShareLinksResult.rows[0]?.count ?? 0,
        activity: activityTotals,
      },
      series,
      distribution: Array.from(distributionMap.values()),
    };
  });
}
