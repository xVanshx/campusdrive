'use client';

import {
  Activity as ActivityIcon,
  ArrowRight,
  ChartColumn,
  FolderOpen,
  HardDrive,
  KeyRound,
  Plus,
  Share2,
  Upload,
  UserPlus,
  Users,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ActivityRow } from '@/components/activity/activity-row';
import { useWorkspace } from '@/components/app/workspace-context';
import { ChartTooltipFrame, TooltipRow, formatDayLabel, useChartTheme } from '@/components/charts/chart-tooltip';
import { FileTypeIcon } from '@/components/files/file-type-icon';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { ErrorCard, Skeleton } from '@/components/ui/skeleton';
import { TENANT_TYPE_LABEL } from '@/config/app-config';
import { apiFetch, clientErrorMessage } from '@/lib/client/api';
import type { ActivityItem, AnalyticsPoint, AnalyticsResponse, FileSummary } from '@/lib/client/types';
import { formatBytes } from '@/lib/format';

type OverviewData = {
  files: FileSummary[];
  fileTotal: number;
  activity: ActivityItem[];
  analytics: AnalyticsResponse;
  profileName: string;
};

// 0, 5, 10, 15 MB for the 15 MB quota — round, readable ticks.
const QUOTA_TICKS = [0, 1 / 3, 2 / 3, 1];

function greeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

function UsageTooltip({ active, payload }: any) {
  if (!active || !payload?.length) return null;
  const point = payload[0].payload as AnalyticsPoint;
  return (
    <ChartTooltipFrame label={formatDayLabel(point.date, { weekday: 'short', month: 'short', day: 'numeric' })}>
      <TooltipRow color="var(--chart-primary)" name="Storage used" value={formatBytes(point.usedBytes)} />
      <TooltipRow color="var(--chart-muted)" name="Files" value={String(point.fileCount)} />
      <TooltipRow color="var(--chart-muted)" name="Versions" value={String(point.versionCount)} />
    </ChartTooltipFrame>
  );
}

export default function OverviewPage() {
  const { tenant, role, refresh } = useWorkspace();
  const router = useRouter();
  const tenantId = tenant?.id ?? '';
  const [data, setData] = useState<OverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const chart = useChartTheme();

  useEffect(() => {
    if (!tenantId) return;
    let active = true;
    setLoading(true);
    setError(null);
    Promise.all([
      apiFetch<{ items: FileSummary[]; pagination: { total: number } }>(
        `/api/files?tenantId=${tenantId}&limit=5&sort=date&order=desc`,
      ),
      apiFetch<{ items: ActivityItem[] }>(`/api/tenants/${tenantId}/activity?limit=6`),
      apiFetch<{ analytics: AnalyticsResponse }>(`/api/tenants/${tenantId}/analytics?range=7d`),
      apiFetch<{ profile: { fullName: string } }>('/api/me'),
    ])
      .then(([files, activity, analytics, me]) => {
        if (!active) return;
        setData({
          files: files.items,
          fileTotal: files.pagination.total,
          activity: activity.items,
          analytics: analytics.analytics,
          profileName: me.profile.fullName,
        });
      })
      .catch((caught) => {
        if (active) setError(clientErrorMessage(caught, 'We could not load your dashboard.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [tenantId, reloadKey]);

  // Refresh tenant usage in the shared context when the dashboard opens so
  // the sidebar and cards reflect the latest authoritative numbers.
  useEffect(() => {
    if (tenantId) void refresh();
  }, [tenantId, refresh]);

  const firstName = useMemo(() => {
    const name = (data?.profileName ?? '').trim().split(/\s+/)[0];
    return name || 'there';
  }, [data?.profileName]);

  if (!tenant) return null;

  if (loading && !data) {
    return (
      <div className="space-y-6">
        <div className="space-y-2.5">
          <Skeleton className="h-7 w-64" />
          <Skeleton className="h-4 w-80" />
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3].map((index) => (
            <div key={index} className="rounded-xl border border-border bg-card p-4">
              <Skeleton className="h-4 w-24" />
              <Skeleton className="mt-3 h-7 w-28" />
              <Skeleton className="mt-3 h-1.5 w-full" />
            </div>
          ))}
        </div>
        <div className="grid gap-4 xl:grid-cols-3">
          <div className="space-y-4 xl:col-span-2">
            <div className="rounded-xl border border-border bg-card p-5">
              <Skeleton className="h-4 w-40" />
              <Skeleton className="mt-4 h-[220px] w-full" />
            </div>
            <div className="rounded-xl border border-border bg-card p-5">
              <Skeleton className="h-4 w-32" />
              <div className="mt-4 space-y-3">
                {[0, 1, 2].map((row) => (
                  <Skeleton key={row} className="h-10 w-full" />
                ))}
              </div>
            </div>
          </div>
          <div className="rounded-xl border border-border bg-card p-5">
            <Skeleton className="h-4 w-32" />
            <div className="mt-4 space-y-4">
              {[0, 1, 2, 3].map((row) => (
                <Skeleton key={row} className="h-9 w-full" />
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (error || !data) {
    return <ErrorCard message={error ?? 'We could not load your dashboard.'} onRetry={() => setReloadKey((value) => value + 1)} />;
  }

  const analytics = data.analytics;
  const activityTotal =
    analytics.summary.activity.uploads +
    analytics.summary.activity.downloads +
    analytics.summary.activity.restores +
    analytics.summary.activity.deletes +
    analytics.summary.activity.shares;
  const isEmpty = tenant.fileCount === 0 && data.fileTotal === 0;
  const quotaTicks = QUOTA_TICKS.map((fraction) => Math.round(tenant.quotaBytes * fraction));
  const barClass = tenant.usagePercent >= 90 ? 'bg-destructive' : tenant.usagePercent >= 70 ? 'bg-amber-500' : 'bg-primary';

  const stats = [
    {
      label: 'Storage used',
      Icon: HardDrive,
      value: formatBytes(tenant.usedBytes),
      hint: `of ${formatBytes(tenant.quotaBytes)} · ${formatBytes(tenant.remainingBytes)} available`,
      extra: 'progress' as const,
    },
    {
      label: 'Files',
      Icon: FolderOpen,
      value: String(tenant.fileCount),
      hint: `${tenant.versionCount} version${tenant.versionCount === 1 ? '' : 's'} · ${analytics.summary.objectCount} stored object${analytics.summary.objectCount === 1 ? '' : 's'}`,
    },
    {
      label: 'Members',
      Icon: Users,
      value: String(tenant.memberCount),
      hint: role === 'owner' ? 'You own this workspace' : 'You are a member of this workspace',
    },
    {
      label: 'Last 7 days',
      Icon: ActivityIcon,
      value: String(activityTotal),
      hint: `${analytics.summary.activity.uploads} upload${analytics.summary.activity.uploads === 1 ? '' : 's'} · ${analytics.summary.activity.downloads} download${analytics.summary.activity.downloads === 1 ? '' : 's'}`,
    },
  ];

  return (
    <div className="space-y-6">
      {/* Header + quick actions */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <p className="text-sm text-muted-foreground">
            {formatDayLabel(new Date().toISOString().slice(0, 10), { weekday: 'long', month: 'long', day: 'numeric' })}
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-[-0.03em] text-foreground sm:text-[28px]">
            {greeting()}, {firstName}
          </h1>
          <p className="mt-1.5 text-sm text-muted-foreground">
            {tenant.name} · {TENANT_TYPE_LABEL[tenant.type]} workspace ·{' '}
            {role === 'owner' ? 'Signed in as owner' : 'Signed in as member'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={() => router.push(`/app/files?w=${tenantId}&upload=1`)} data-testid="quick-upload">
            <Upload aria-hidden="true" />
            Upload files
          </Button>
          <Button variant="outline" onClick={() => router.push(`/app/analytics?w=${tenantId}`)}>
            <ChartColumn aria-hidden="true" />
            Analytics
          </Button>
          {role === 'owner' ? (
            <Button variant="outline" onClick={() => router.push(`/app/members?w=${tenantId}&invite=1`)}>
              <UserPlus aria-hidden="true" />
              Invite member
            </Button>
          ) : (
            <Button variant="outline" onClick={() => router.push(`/app/members?w=${tenantId}`)}>
              <Users aria-hidden="true" />
              Members
            </Button>
          )}
        </div>
      </div>

      {/* Stat cards */}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {stats.map(({ label, Icon, value, hint, extra }) => (
          <div key={label} className="rounded-xl border border-border bg-card p-4 shadow-xs">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-medium text-muted-foreground">{label}</p>
              <span className="flex size-7 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                <Icon className="size-3.5" aria-hidden="true" />
              </span>
            </div>
            <p className="mt-2.5 text-2xl font-semibold tracking-[-0.02em] tabular-nums text-foreground">{value}</p>
            {extra === 'progress' ? (
              <div className="mt-2.5">
                <Progress value={tenant.usagePercent} className="h-1.5" indicatorClassName={barClass} label="Storage used" />
                <p className="mt-2 text-xs text-muted-foreground">{hint}</p>
              </div>
            ) : (
              <p className="mt-2.5 text-xs leading-relaxed text-muted-foreground">{hint}</p>
            )}
          </div>
        ))}
      </div>

      {/* Getting started for empty workspaces */}
      {isEmpty ? (
        <section className="rounded-2xl border border-border bg-card p-5 shadow-xs sm:p-6">
          <div className="flex items-start gap-3">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <Plus className="size-4" aria-hidden="true" />
            </span>
            <div>
              <h2 className="text-base font-semibold text-foreground">Your workspace is ready — here&apos;s how to start</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Three quick steps and your team has a private cloud of its own.
              </p>
            </div>
          </div>
          <ol className="mt-5 grid gap-3 md:grid-cols-3">
            <li className="flex flex-col rounded-xl border border-border bg-background/60 p-4">
              <span className="flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <Upload className="size-4" aria-hidden="true" />
              </span>
              <p className="mt-3 text-sm font-medium text-foreground">1 · Upload your first file</p>
              <p className="mt-1 flex-1 text-xs leading-relaxed text-muted-foreground">
                PDF, PNG, JPG or DOCX. Uploading a file with an existing name saves a new version automatically.
              </p>
              <Button size="sm" variant="outline" className="mt-3 self-start" onClick={() => router.push(`/app/files?w=${tenantId}&upload=1`)}>
                Upload a file
              </Button>
            </li>
            <li className="flex flex-col rounded-xl border border-border bg-background/60 p-4">
              <span className="flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <KeyRound className="size-4" aria-hidden="true" />
              </span>
              <p className="mt-3 text-sm font-medium text-foreground">2 · Invite your team</p>
              <p className="mt-1 flex-1 text-xs leading-relaxed text-muted-foreground">
                {role === 'owner'
                  ? 'Generate an invite code with an expiry and a usage limit. Members can upload, preview and restore.'
                  : 'Ask a workspace owner for an invite code to bring more teammates in.'}
              </p>
              {role === 'owner' ? (
                <Button size="sm" variant="outline" className="mt-3 self-start" onClick={() => router.push(`/app/members?w=${tenantId}&invite=1`)}>
                  Create invite code
                </Button>
              ) : (
                <Button size="sm" variant="outline" className="mt-3 self-start" onClick={() => router.push(`/app/members?w=${tenantId}`)}>
                  View members
                </Button>
              )}
            </li>
            <li className="flex flex-col rounded-xl border border-border bg-background/60 p-4">
              <span className="flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <Share2 className="size-4" aria-hidden="true" />
              </span>
              <p className="mt-3 text-sm font-medium text-foreground">3 · Share with a 10-minute link</p>
              <p className="mt-1 flex-1 text-xs leading-relaxed text-muted-foreground">
                Anyone with a share link can download the current version until it expires. Revoke it any time.
              </p>
              <Button size="sm" variant="outline" className="mt-3 self-start" onClick={() => router.push(`/app/files?w=${tenantId}`)}>
                Go to files
              </Button>
            </li>
          </ol>
        </section>
      ) : null}

      {/* Chart + lists */}
      <div className="grid gap-4 xl:grid-cols-3">
        <div className="space-y-4 xl:col-span-2">
          <section className="rounded-xl border border-border bg-card p-5 shadow-xs">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-foreground">Storage usage</h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Last 7 days · snapshots recorded after every upload, restore or delete
                </p>
              </div>
              <Link href={`/app/analytics?w=${tenantId}`} className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-primary underline-offset-4 hover:underline">
                Open analytics
                <ArrowRight className="size-3.5" aria-hidden="true" />
              </Link>
            </div>

            {activityTotal === 0 && tenant.usedBytes === 0 ? (
              <div className="mt-4 flex h-[220px] flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border text-center">
                <ChartColumn className="size-5 text-muted-foreground" aria-hidden="true" />
                <p className="text-sm font-medium text-foreground">No storage activity yet</p>
                <p className="max-w-xs text-xs text-muted-foreground">Upload a file and your storage trend will start here.</p>
              </div>
            ) : (
              <div className="mt-4 h-[220px] w-full" style={{ ['--chart-primary' as string]: chart.primary, ['--chart-muted' as string]: chart.axis }}>
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={analytics.series} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                    <defs>
                      <linearGradient id="overviewUsageFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor={chart.primary} stopOpacity={0.22} />
                        <stop offset="100%" stopColor={chart.primary} stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid stroke={chart.grid} strokeDasharray="3 3" vertical={false} />
                    <XAxis
                      dataKey="date"
                      tickFormatter={(value: string) => formatDayLabel(value)}
                      tick={{ fill: chart.axis, fontSize: 11 }}
                      tickLine={false}
                      axisLine={false}
                      minTickGap={24}
                      dy={6}
                    />
                    <YAxis
                      domain={[0, tenant.quotaBytes]}
                      ticks={quotaTicks}
                      tickFormatter={(value: number) => formatBytes(value, { maxFractionDigits: 1 })}
                      tick={{ fill: chart.axis, fontSize: 11 }}
                      tickLine={false}
                      axisLine={false}
                      width={58}
                    />
                    <Tooltip content={<UsageTooltip />} cursor={{ stroke: chart.grid, strokeWidth: 1 }} />
                    <Area
                      type="monotone"
                      dataKey="usedBytes"
                      stroke={chart.primary}
                      strokeWidth={2}
                      fill="url(#overviewUsageFill)"
                      dot={analytics.series.length <= 1 ? { r: 4, strokeWidth: 2, fill: chart.primary, stroke: 'transparent' } : false}
                      activeDot={{ r: 4 }}
                      isAnimationActive={false}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}
          </section>

          <section className="rounded-xl border border-border bg-card shadow-xs">
            <div className="flex items-center justify-between gap-3 px-5 pt-5">
              <div>
                <h2 className="text-sm font-semibold text-foreground">Recent uploads</h2>
                <p className="mt-0.5 text-xs text-muted-foreground">The latest files updated in {tenant.name}</p>
              </div>
              <Link href={`/app/files?w=${tenantId}`} className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-primary underline-offset-4 hover:underline">
                View all
                <ArrowRight className="size-3.5" aria-hidden="true" />
              </Link>
            </div>
            {data.files.length === 0 ? (
              <div className="px-5 pb-5 pt-4">
                <p className="rounded-lg border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">
                  No files yet — upload your first file to see it here.
                </p>
              </div>
            ) : (
              <ul className="mt-3 divide-y divide-border/70 px-2 pb-2">
                {data.files.map((file) => (
                  <li key={file.id}>
                    <button
                      type="button"
                      onClick={() => router.push(`/app/files?w=${tenantId}&preview=${file.id}`)}
                      className="flex w-full cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 text-left outline-none transition-colors hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring/50"
                    >
                      <FileTypeIcon type={file.type} size="sm" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-foreground" title={file.name}>
                          {file.name}
                        </span>
                        <span className="mt-0.5 block text-xs text-muted-foreground">
                          {formatBytes(file.sizeBytes)} · v{file.currentVersionNumber}
                          {file.versionCount > 1 ? ` · ${file.versionCount} versions` : ''}
                        </span>
                      </span>
                      <span className="shrink-0 text-xs text-muted-foreground">{new Date(file.updatedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <section className="rounded-xl border border-border bg-card shadow-xs">
          <div className="flex items-center justify-between gap-3 px-5 pt-5">
            <div>
              <h2 className="text-sm font-semibold text-foreground">Recent activity</h2>
              <p className="mt-0.5 text-xs text-muted-foreground">Append-only audit trail</p>
            </div>
            <Link href={`/app/activity?w=${tenantId}`} className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-primary underline-offset-4 hover:underline">
              View all
              <ArrowRight className="size-3.5" aria-hidden="true" />
            </Link>
          </div>
          {data.activity.length === 0 ? (
            <p className="px-5 pb-5 pt-4 text-sm text-muted-foreground">No activity yet.</p>
          ) : (
            <ul className="mt-3 divide-y divide-border/70 px-4 pb-3">
              {data.activity.map((item) => (
                <ActivityRow key={item.id} item={item} timestamp="relative" />
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
