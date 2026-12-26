'use client';

import { Activity, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { ActivityRow } from '@/components/activity/activity-row';
import { useWorkspace } from '@/components/app/workspace-context';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorCard, Skeleton } from '@/components/ui/skeleton';
import { apiFetch, clientErrorMessage } from '@/lib/client/api';
import type { ActivityItem } from '@/lib/client/types';
import { cn } from '@/lib/utils';

type FilterValue = 'all' | 'uploads' | 'downloads' | 'shares' | 'restores' | 'deletes' | 'workspace';

const FILTERS: { value: FilterValue; label: string }[] = [
  { value: 'all', label: 'All activity' },
  { value: 'uploads', label: 'Uploads' },
  { value: 'downloads', label: 'Downloads' },
  { value: 'shares', label: 'Share links' },
  { value: 'restores', label: 'Restores' },
  { value: 'deletes', label: 'Deletes' },
  { value: 'workspace', label: 'Team & workspace' },
];

const PAGE_SIZE = 25;

function dayLabel(iso: string): string {
  const date = new Date(iso);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (date.toDateString() === today.toDateString()) return 'Today';
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return date.toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    ...(date.getFullYear() === today.getFullYear() ? {} : { year: 'numeric' }),
  });
}

export default function ActivityPage() {
  const { tenant } = useWorkspace();
  const tenantId = tenant?.id ?? '';
  const [filter, setFilter] = useState<FilterValue>('all');
  const [items, setItems] = useState<ActivityItem[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    setFilter('all');
    setItems([]);
    setNextCursor(null);
  }, [tenantId]);

  const buildQuery = useCallback(
    (cursor: string | null) => {
      const params = new URLSearchParams({ limit: String(PAGE_SIZE) });
      if (filter !== 'all') params.set('filter', filter);
      if (cursor) params.set('cursor', cursor);
      return params.toString();
    },
    [filter],
  );

  useEffect(() => {
    if (!tenantId) return;
    let active = true;
    setLoading(true);
    setError(null);
    apiFetch<{ items: ActivityItem[]; nextCursor: string | null }>(`/api/tenants/${tenantId}/activity?${buildQuery(null)}`)
      .then((data) => {
        if (!active) return;
        setItems(data.items);
        setNextCursor(data.nextCursor);
      })
      .catch((caught) => {
        if (active) setError(clientErrorMessage(caught, 'We could not load the activity log.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [tenantId, buildQuery, reloadKey]);

  const loadMore = async () => {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const data = await apiFetch<{ items: ActivityItem[]; nextCursor: string | null }>(
        `/api/tenants/${tenantId}/activity?${buildQuery(nextCursor)}`,
      );
      setItems((previous) => {
        const seen = new Set(previous.map((item) => item.id));
        return [...previous, ...data.items.filter((item) => !seen.has(item.id))];
      });
      setNextCursor(data.nextCursor);
    } catch (caught) {
      toast.error(clientErrorMessage(caught, 'Could not load more activity. Please try again.'));
    } finally {
      setLoadingMore(false);
    }
  };

  const groups = useMemo(() => {
    const result: { label: string; items: ActivityItem[] }[] = [];
    for (const item of items) {
      const label = dayLabel(item.createdAt);
      const last = result[result.length - 1];
      if (last && last.label === label) last.items.push(item);
      else result.push({ label, items: [item] });
    }
    return result;
  }, [items]);

  if (!tenant) return null;

  return (
    <div>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-[-0.025em] text-foreground">Activity</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Every upload, download, share, restore and delete in {tenant.name}. Records are append-only — nobody can edit
            history.
          </p>
        </div>
        <Button variant="outline" onClick={() => setReloadKey((value) => value + 1)} loading={loading && items.length > 0}>
          {!(loading && items.length > 0) ? <RefreshCw aria-hidden="true" /> : null}
          Refresh
        </Button>
      </div>

      <div className="mt-5 flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter activity">
        {FILTERS.map((option) => (
          <button
            key={option.value}
            type="button"
            aria-pressed={filter === option.value}
            onClick={() => setFilter(option.value)}
            className={cn(
              'inline-flex h-8 cursor-pointer items-center rounded-lg border px-3 text-xs font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50',
              filter === option.value
                ? 'border-primary/30 bg-primary/10 text-primary'
                : 'border-border bg-card text-muted-foreground hover:bg-accent hover:text-foreground',
            )}
          >
            {option.label}
          </button>
        ))}
      </div>

      <div className="mt-5">
        {loading ? (
          <div className="rounded-xl border border-border bg-card px-5 py-4" aria-label="Loading activity">
            <Skeleton className="h-3 w-20" />
            <div className="mt-4 space-y-4">
              {[0, 1, 2, 3, 4, 5].map((row) => (
                <div key={row} className="flex items-center gap-3">
                  <Skeleton className="size-8 shrink-0 rounded-lg" />
                  <div className="flex-1 space-y-2">
                    <Skeleton className="h-3.5 w-3/5" />
                    <Skeleton className="h-3 w-20" />
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : error ? (
          <ErrorCard message={error} onRetry={() => setReloadKey((value) => value + 1)} />
        ) : items.length === 0 ? (
          <EmptyState
            icon={<Activity aria-hidden="true" />}
            title={filter === 'all' ? 'No activity yet' : 'No activity matches this filter'}
            description={
              filter === 'all'
                ? 'Uploads, downloads, share links, restores and deletes will appear here as your team uses the workspace.'
                : 'Try a different filter to see the rest of the workspace history.'
            }
            action={
              filter === 'all' ? undefined : (
                <Button variant="outline" onClick={() => setFilter('all')}>
                  Show all activity
                </Button>
              )
            }
            className="rounded-xl border border-dashed border-border bg-card/50"
          />
        ) : (
          <>
            <div className="space-y-4">
              {groups.map((group) => (
                <section key={group.label} className="overflow-hidden rounded-xl border border-border bg-card shadow-xs">
                  <div className="flex items-center justify-between border-b border-border/70 bg-muted/25 px-5 py-2.5">
                    <h2 className="text-xs font-semibold uppercase tracking-[0.07em] text-muted-foreground">{group.label}</h2>
                    <span className="text-[11px] text-muted-foreground">
                      {group.items.length} event{group.items.length === 1 ? '' : 's'}
                    </span>
                  </div>
                  <ul className="divide-y divide-border/60 px-5 py-1" data-testid="activity-list">
                    {group.items.map((item) => (
                      <ActivityRow key={item.id} item={item} />
                    ))}
                  </ul>
                </section>
              ))}
            </div>

            <div className="mt-5 flex flex-col items-center gap-2">
              {nextCursor ? (
                <Button variant="outline" loading={loadingMore} onClick={() => void loadMore()} data-testid="load-more-activity">
                  {loadingMore ? 'Loading…' : 'Load more activity'}
                </Button>
              ) : (
                <p className="text-xs text-muted-foreground">You&apos;ve reached the beginning of this workspace&apos;s history.</p>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
