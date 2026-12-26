'use client';

import { ChartColumn, HardDrive, RefreshCw, ShieldCheck } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useWorkspace } from '@/components/app/workspace-context';
import { ChartTooltipFrame, TooltipRow, formatDayLabel, useChartTheme } from '@/components/charts/chart-tooltip';
import { FileTypeIcon } from '@/components/files/file-type-icon';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { Progress } from '@/components/ui/progress';
import { ErrorCard, Skeleton } from '@/components/ui/skeleton';
import { APP_CONFIG, FILE_TYPE_LABEL } from '@/config/app-config';
import { apiFetch, clientErrorMessage } from '@/lib/client/api';
import type { AnalyticsDistribution, AnalyticsPoint, AnalyticsResponse, FileType } from '@/lib/client/types';
import { formatBytes, formatPercent } from '@/lib/format';
import { cn } from '@/lib/utils';

type Range = '7d' | '30d' | 'all';

const RANGE_TABS: { value: Range; label: string }[] = [
  { value: '7d', label: '7 days' },
  { value: '30d', label: '30 days' },
  { value: 'all', label: 'All time' },
];

const TYPE_COLOR_KEY: Record<FileType, 'rose' | 'sky' | 'emerald' | 'violet'> = {
  pdf: 'rose',
  png: 'sky',
  jpg: 'emerald',
  docx: 'violet',
};

// 0, 5, 10, 15 MB for the 15 MB quota — round, readable ticks.
const QUOTA_TICKS = [0, 1 / 3, 2 / 3, 1];

function UsageTooltip({ active, payload }: any) {
  if (!active || !payload?.length) return null;
  const point = payload[0].payload as AnalyticsPoint;
  return (
    <ChartTooltipFrame label={formatDayLabel(point.date, { weekday: 'short', month: 'short', day: 'numeric' })}>
      <TooltipRow color="var(--c-indigo)" name="Storage used" value={formatBytes(point.usedBytes)} />
      <TooltipRow color="var(--c-muted)" name="Files" value={String(point.fileCount)} />
      <TooltipRow color="var(--c-muted)" name="Versions" value={String(point.versionCount)} />
    </ChartTooltipFrame>
  );
}

function ActivityTooltip({ active, payload }: any) {
  if (!active || !payload?.length) return null;
  const point = payload[0].payload as AnalyticsPoint;
  const total = point.uploads + point.downloads + point.restores + point.deletes + point.shares;
  if (total === 0) return null;
  return (
    <ChartTooltipFrame label={formatDayLabel(point.date, { weekday: 'short', month: 'short', day: 'numeric' })}>
      <TooltipRow color="var(--c-indigo)" name="Uploads" value={String(point.uploads)} />
      <TooltipRow color="var(--c-sky)" name="Downloads" value={String(point.downloads)} />
      {point.shares > 0 ? <TooltipRow color="var(--c-muted)" name="Share links created" value={String(point.shares)} /> : null}
      {point.restores > 0 ? <TooltipRow color="var(--c-muted)" name="Restores" value={String(point.restores)} /> : null}
      {point.deletes > 0 ? <TooltipRow color="var(--c-muted)" name="Deletes" value={String(point.deletes)} /> : null}
    </ChartTooltipFrame>
  );
}

function DistributionTooltip({ active, payload }: any) {
  if (!active || !payload?.length) return null;
  const entry = payload[0].payload as { name: string; value: number; fileCount: number; objectCount: number };
  return (
    <ChartTooltipFrame label={entry.name}>
      <TooltipRow color="var(--c-slice)" name="Stored" value={formatBytes(entry.value)} />
      <TooltipRow color="var(--c-muted)" name="Files" value={String(entry.fileCount)} />
      <TooltipRow color="var(--c-muted)" name="Stored objects" value={String(entry.objectCount)} />
    </ChartTooltipFrame>
  );
}

export default function AnalyticsPage() {
  const { tenant } = useWorkspace();
  const tenantId = tenant?.id ?? '';
  const [range, setRange] = useState<Range>('7d');
  const [analytics, setAnalytics] = useState<AnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const chart = useChartTheme();

  useEffect(() => {
    setRange('7d');
    setAnalytics(null);
  }, [tenantId]);

  useEffect(() => {
    if (!tenantId) return;
    let active = true;
    setLoading(true);
    setError(null);
    apiFetch<{ analytics: AnalyticsResponse }>(`/api/tenants/${tenantId}/analytics?range=${range}`)
      .then((data) => {
        if (active) setAnalytics(data.analytics);
      })
      .catch((caught) => {
        if (active) setError(clientErrorMessage(caught, 'We could not load the analytics.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [tenantId, range, reloadKey]);

  const distribution = analytics?.distribution ?? [];
  const donutData = useMemo(
    () =>
      distribution
        .filter((item) => item.storedBytes > 0)
        .map((item) => ({
          type: item.type,
          name: FILE_TYPE_LABEL[item.type],
          value: item.storedBytes,
          fileCount: item.fileCount,
          objectCount: item.objectCount,
        })),
    [distribution],
  );
  const storedTotal = donutData.reduce((sum, item) => sum + item.value, 0);

  if (!tenant) return null;

  const rangeLabel = RANGE_TABS.find((tab) => tab.value === range)?.label ?? '';
  const summary = analytics?.summary;
  const series = analytics?.series ?? [];
  const quotaTicks = summary ? QUOTA_TICKS.map((fraction) => Math.round(summary.quotaBytes * fraction)) : [0];
  const activityTotal = summary
    ? summary.activity.uploads + summary.activity.downloads + summary.activity.restores + summary.activity.deletes + summary.activity.shares
    : 0;
  const hasStorageActivity = storedTotal > 0 || (summary?.usedBytes ?? 0) > 0;
  const hasChartActivity = series.some((point) => point.uploads + point.downloads + point.restores + point.deletes + point.shares > 0);

  return (
    <div>
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-[-0.025em] text-foreground">Analytics</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Storage and activity for {tenant.name}, built from real database snapshots — never sample data.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-border bg-card p-0.5 shadow-xs" role="tablist" aria-label="Analytics time range">
            {RANGE_TABS.map((tab) => (
              <button
                key={tab.value}
                type="button"
                role="tab"
                aria-selected={range === tab.value}
                onClick={() => setRange(tab.value)}
                className={cn(
                  'inline-flex h-8 cursor-pointer items-center rounded-md px-3 text-xs font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50',
                  range === tab.value ? 'bg-primary text-primary-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <Button variant="outline" size="icon" onClick={() => setReloadKey((value) => value + 1)} aria-label="Refresh analytics">
            <RefreshCw className={cn(loading && analytics ? 'animate-spin' : '')} aria-hidden="true" />
          </Button>
        </div>
      </div>

      {error && !analytics ? (
        <div className="mt-5">
          <ErrorCard message={error} onRetry={() => setReloadKey((value) => value + 1)} />
        </div>
      ) : !summary ? (
        <div className="mt-6 space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {[0, 1, 2, 3].map((index) => (
              <div key={index} className="rounded-xl border border-border bg-card p-4">
                <Skeleton className="h-3.5 w-24" />
                <Skeleton className="mt-3 h-7 w-28" />
                <Skeleton className="mt-3 h-3 w-36" />
              </div>
            ))}
          </div>
          <div className="grid gap-4 xl:grid-cols-3">
            <Skeleton className="h-[340px] rounded-xl xl:col-span-2" />
            <Skeleton className="h-[340px] rounded-xl" />
          </div>
          <div className="grid gap-4 xl:grid-cols-3">
            <Skeleton className="h-[300px] rounded-xl xl:col-span-2" />
            <Skeleton className="h-[300px] rounded-xl" />
          </div>
        </div>
      ) : (
        <>
          {error ? (
            <p role="alert" className="mt-4 rounded-lg border border-destructive/20 bg-destructive/10 px-3 py-2 text-sm text-destructive">
              {error}
            </p>
          ) : null}

          {/* Summary cards */}
          <div className="mt-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-xl border border-border bg-card p-4 shadow-xs">
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium text-muted-foreground">Storage used</p>
                <span className="flex size-7 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                  <HardDrive className="size-3.5" aria-hidden="true" />
                </span>
              </div>
              <p className="mt-2.5 text-2xl font-semibold tabular-nums tracking-[-0.02em] text-foreground">{formatBytes(summary.usedBytes)}</p>
              <Progress
                value={summary.usagePercent}
                className="mt-3 h-1.5"
                indicatorClassName={summary.usagePercent >= 90 ? 'bg-destructive' : summary.usagePercent >= 70 ? 'bg-amber-500' : 'bg-primary'}
                label="Storage used"
              />
              <p className="mt-2 text-xs text-muted-foreground">
                {formatPercent(summary.usagePercent, 1)} of {formatBytes(summary.quotaBytes)} quota
              </p>
            </div>

            <div className="rounded-xl border border-border bg-card p-4 shadow-xs">
              <p className="text-xs font-medium text-muted-foreground">Remaining quota</p>
              <p className="mt-2.5 text-2xl font-semibold tabular-nums tracking-[-0.02em] text-foreground">{formatBytes(summary.remainingBytes)}</p>
              <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
                out of {formatBytes(summary.quotaBytes)} per workspace. Identical files share one stored object, so they are
                counted once.
              </p>
            </div>

            <div className="rounded-xl border border-border bg-card p-4 shadow-xs">
              <p className="text-xs font-medium text-muted-foreground">Files &amp; versions</p>
              <p className="mt-2.5 text-2xl font-semibold tabular-nums tracking-[-0.02em] text-foreground">{summary.fileCount}</p>
              <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
                {summary.fileCount === 1 ? 'file' : 'files'} · {summary.versionCount} version{summary.versionCount === 1 ? '' : 's'} ·{' '}
                {summary.objectCount} stored object{summary.objectCount === 1 ? '' : 's'}
              </p>
            </div>

            <div className="rounded-xl border border-border bg-card p-4 shadow-xs">
              <p className="text-xs font-medium text-muted-foreground">Activity · {rangeLabel}</p>
              <p className="mt-2.5 text-2xl font-semibold tabular-nums tracking-[-0.02em] text-foreground">{activityTotal}</p>
              <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
                {summary.activity.uploads} upload{summary.activity.uploads === 1 ? '' : 's'} · {summary.activity.downloads} download
                {summary.activity.downloads === 1 ? '' : 's'} · {summary.activity.shares} share{summary.activity.shares === 1 ? '' : 's'}
              </p>
            </div>
          </div>

          {/* Row 1: storage trend + distribution */}
          <div className="mt-4 grid gap-4 xl:grid-cols-3">
            <section className="rounded-xl border border-border bg-card p-5 shadow-xs xl:col-span-2">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-foreground">Storage consumption over time</h2>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {formatDayLabel(analytics!.rangeStart, { month: 'short', day: 'numeric' })} – {formatDayLabel(analytics!.rangeEnd, { month: 'short', day: 'numeric', year: 'numeric' })} ·{' '}
                    {series.length} day{series.length === 1 ? '' : 's'} · quota {formatBytes(summary.quotaBytes)}
                  </p>
                </div>
                <span className="inline-flex items-center gap-1.5 rounded-md border border-border bg-muted/40 px-2 py-1 text-[11px] font-medium text-muted-foreground">
                  <span className="size-2 rounded-full" style={{ background: chart.primary }} aria-hidden="true" />
                  Used storage
                </span>
              </div>

              <div
                className="mt-4 h-[270px] w-full"
                style={{
                  ['--c-indigo' as string]: chart.primary,
                  ['--c-muted' as string]: chart.axis,
                }}
              >
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={series} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                    <defs>
                      <linearGradient id="analyticsUsageFill" x1="0" y1="0" x2="0" y2="1">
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
                      minTickGap={28}
                      dy={6}
                    />
                    <YAxis
                      domain={[0, summary.quotaBytes]}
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
                      fill="url(#analyticsUsageFill)"
                      dot={series.length <= 1 ? { r: 4, strokeWidth: 2, fill: chart.primary, stroke: 'transparent' } : false}
                      activeDot={{ r: 4 }}
                      isAnimationActive={false}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </section>

            <section className="rounded-xl border border-border bg-card p-5 shadow-xs">
              <h2 className="text-sm font-semibold text-foreground">Storage by file type</h2>
              <p className="mt-0.5 text-xs text-muted-foreground">Unique stored content (deduplicated)</p>

              {donutData.length === 0 ? (
                <EmptyState
                  icon={<ChartColumn aria-hidden="true" />}
                  title="Nothing stored yet"
                  description="Upload a PDF, PNG, JPG or DOCX to see how your storage is distributed."
                  className="py-10"
                />
              ) : (
                <>
                  <div
                    className="relative mx-auto mt-2 h-[200px] w-full max-w-[260px]"
                    style={{ ['--c-slice' as string]: chart.primary, ['--c-muted' as string]: chart.axis }}
                  >
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie data={donutData} dataKey="value" nameKey="name" innerRadius={60} outerRadius={84} paddingAngle={3} stroke="none" startAngle={90} endAngle={-270}>
                          {donutData.map((entry) => (
                            <Cell key={entry.type} fill={chart.series[TYPE_COLOR_KEY[entry.type]]} />
                          ))}
                        </Pie>
                        <Tooltip content={<DistributionTooltip />} />
                      </PieChart>
                    </ResponsiveContainer>
                    <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                      <span className="text-lg font-semibold tabular-nums tracking-[-0.02em] text-foreground">{formatBytes(storedTotal)}</span>
                      <span className="text-[11px] text-muted-foreground">stored</span>
                    </div>
                  </div>

                  <ul className="mt-3 space-y-2.5">
                    {distribution.map((item: AnalyticsDistribution) => (
                      <li key={item.type} className="flex items-center justify-between gap-3 text-sm">
                        <span className="flex min-w-0 items-center gap-2">
                          <span className="size-2.5 shrink-0 rounded-full" style={{ background: chart.series[TYPE_COLOR_KEY[item.type]] }} aria-hidden="true" />
                          <FileTypeIcon type={item.type} size="sm" className="!size-7 !rounded-lg" />
                          <span className="truncate font-medium text-foreground">{FILE_TYPE_LABEL[item.type]}</span>
                        </span>
                        <span className="shrink-0 text-right text-xs text-muted-foreground">
                          <span className="block font-medium tabular-nums text-foreground">{formatBytes(item.storedBytes)}</span>
                          {item.fileCount} file{item.fileCount === 1 ? '' : 's'}
                        </span>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </section>
          </div>

          {/* Row 2: upload activity + quota explainer */}
          <div className="mt-4 grid gap-4 xl:grid-cols-3">
            <section className="rounded-xl border border-border bg-card p-5 shadow-xs xl:col-span-2">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-foreground">Upload &amp; download activity</h2>
                  <p className="mt-0.5 text-xs text-muted-foreground">Events per day from the workspace activity log</p>
                </div>
                <div className="flex items-center gap-4 text-[11px] font-medium text-muted-foreground">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-2 rounded-full" style={{ background: chart.series.indigo }} aria-hidden="true" />
                    Uploads
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-2 rounded-full" style={{ background: chart.series.sky }} aria-hidden="true" />
                    Downloads
                  </span>
                </div>
              </div>

              {!hasChartActivity ? (
                <div className="mt-4 flex h-[250px] flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border text-center">
                  <ChartColumn className="size-5 text-muted-foreground" aria-hidden="true" />
                  <p className="text-sm font-medium text-foreground">No uploads or downloads in this range</p>
                  <p className="max-w-xs text-xs text-muted-foreground">Activity bars appear here as files are uploaded, downloaded or shared.</p>
                </div>
              ) : (
                <div
                  className="mt-4 h-[250px] w-full"
                  style={{
                    ['--c-indigo' as string]: chart.series.indigo,
                    ['--c-sky' as string]: chart.series.sky,
                    ['--c-muted' as string]: chart.axis,
                  }}
                >
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={series} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} barGap={3} barCategoryGap="28%">
                      <CartesianGrid stroke={chart.grid} strokeDasharray="3 3" vertical={false} />
                      <XAxis
                        dataKey="date"
                        tickFormatter={(value: string) => formatDayLabel(value)}
                        tick={{ fill: chart.axis, fontSize: 11 }}
                        tickLine={false}
                        axisLine={false}
                        minTickGap={28}
                        dy={6}
                      />
                      <YAxis
                        allowDecimals={false}
                        tick={{ fill: chart.axis, fontSize: 11 }}
                        tickLine={false}
                        axisLine={false}
                        width={30}
                      />
                      <Tooltip content={<ActivityTooltip />} cursor={{ fill: chart.grid, opacity: 0.35 }} />
                      <Bar dataKey="uploads" fill={chart.series.indigo} radius={[4, 4, 0, 0]} maxBarSize={22} isAnimationActive={false} />
                      <Bar dataKey="downloads" fill={chart.series.sky} radius={[4, 4, 0, 0]} maxBarSize={22} isAnimationActive={false} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </section>

            <section className="rounded-xl border border-border bg-card p-5 shadow-xs">
              <h2 className="text-sm font-semibold text-foreground">How your quota adds up</h2>
              <p className="mt-0.5 text-xs text-muted-foreground">Authoritative numbers from your latest snapshot</p>

              <dl className="mt-4 space-y-2.5 text-sm">
                <div className="flex items-center justify-between">
                  <dt className="text-muted-foreground">Used</dt>
                  <dd className="font-medium tabular-nums text-foreground">{formatBytes(summary.usedBytes)}</dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-muted-foreground">Available</dt>
                  <dd className="font-medium tabular-nums text-foreground">{formatBytes(summary.remainingBytes)}</dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-muted-foreground">Total quota</dt>
                  <dd className="font-medium tabular-nums text-foreground">{formatBytes(summary.quotaBytes)}</dd>
                </div>
              </dl>
              <Progress
                value={summary.usagePercent}
                className="mt-3 h-2"
                indicatorClassName={summary.usagePercent >= 90 ? 'bg-destructive' : summary.usagePercent >= 70 ? 'bg-amber-500' : 'bg-primary'}
                label="Quota usage"
              />
              <p className="mt-2 text-xs text-muted-foreground">{formatPercent(summary.usagePercent, 1)} used · {formatPercent(100 - summary.usagePercent, 1)} free</p>

              <ul className="mt-4 space-y-2.5 border-t border-border/70 pt-4 text-xs leading-relaxed text-muted-foreground">
                <li className="flex gap-2">
                  <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden="true" />
                  <span>Every workspace gets exactly {formatBytes(APP_CONFIG.tenantQuotaBytes)} — the quota can&apos;t be changed.</span>
                </li>
                <li className="flex gap-2">
                  <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden="true" />
                  <span>Up to {APP_CONFIG.maxRetainedVersions} versions per file; uploading a 4th removes the oldest automatically.</span>
                </li>
                <li className="flex gap-2">
                  <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden="true" />
                  <span>Identical content inside a workspace is stored once and counted once, however many files reference it.</span>
                </li>
                <li className="flex gap-2">
                  <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden="true" />
                  <span>Deleting a file frees its storage immediately; active share links: {summary.activeShareLinks}.</span>
                </li>
              </ul>
            </section>
          </div>

          <p className="mt-4 flex items-start gap-2 text-xs leading-relaxed text-muted-foreground">
            <HardDrive className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            Charts use real snapshots recorded after every upload, restore and delete. Days without changes carry the last
            recorded value forward, and days before this workspace existed are never shown.
          </p>
        </>
      )}
    </div>
  );
}
