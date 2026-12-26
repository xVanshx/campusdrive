'use client';

import { Ban, Check, Copy, Link2, RefreshCw, ShieldCheck, Timer } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { useWorkspace } from '@/components/app/workspace-context';
import { FileTypeIcon } from '@/components/files/file-type-icon';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorCard, Skeleton } from '@/components/ui/skeleton';
import { apiFetch, clientErrorMessage } from '@/lib/client/api';
import {
  forgetShareLink,
  getRememberedShareLink,
  readShareCache,
  rememberShareLink,
  type CachedShareLink,
} from '@/lib/client/share-cache';
import type { ShareLinkItem } from '@/lib/client/types';
import { formatCountdown, formatDateTime, timeAgo } from '@/lib/format';
import { cn } from '@/lib/utils';

type Filter = 'all' | 'active' | 'expired' | 'revoked';
type EffectiveLink = ShareLinkItem & { liveStatus: 'active' | 'expired' | 'revoked' };

const FILTERS: { value: Filter; label: string }[] = [
  { value: 'all', label: 'All links' },
  { value: 'active', label: 'Active' },
  { value: 'expired', label: 'Expired' },
  { value: 'revoked', label: 'Revoked' },
];

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to the legacy path
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

function StatusBadge({ status }: { status: 'active' | 'expired' | 'revoked' }) {
  if (status === 'active') {
    return (
      <Badge variant="success">
        <span className="size-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
        Active
      </Badge>
    );
  }
  if (status === 'expired') return <Badge variant="neutral">Expired</Badge>;
  return <Badge variant="danger">Revoked</Badge>;
}

export default function SharedLinksPage() {
  const { tenant, refresh } = useWorkspace();
  const tenantId = tenant?.id ?? '';
  const router = useRouter();

  const [items, setItems] = useState<ShareLinkItem[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [filter, setFilter] = useState<Filter>('all');
  const [now, setNow] = useState(() => Date.now());
  const [remembered, setRemembered] = useState<Record<string, CachedShareLink>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<{ id: string; fileName: string } | null>(null);

  useEffect(() => {
    setRemembered(readShareCache());
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!tenantId) return;
    let active = true;
    setLoading(true);
    setError(null);
    apiFetch<{ items: ShareLinkItem[] }>(`/api/tenants/${tenantId}/share-links?limit=100`)
      .then((data) => {
        if (active) setItems(data.items);
      })
      .catch((caught) => {
        if (active) setError(clientErrorMessage(caught, 'We could not load the share links.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [tenantId, reloadKey]);

  useEffect(() => {
    setItems(null);
    setFilter('all');
    setRevokeTarget(null);
    setBusyId(null);
  }, [tenantId]);

  const reload = useCallback(async () => {
    setReloadKey((value) => value + 1);
    await refresh();
  }, [refresh]);

  const liveItems: EffectiveLink[] = useMemo(() => {
    return (items ?? []).map((item) => {
      const liveStatus: EffectiveLink['liveStatus'] = item.revokedAt
        ? 'revoked'
        : Date.parse(item.expiresAt) <= now
          ? 'expired'
          : 'active';
      return { ...item, liveStatus };
    });
  }, [items, now]);

  const counts = useMemo(() => {
    const base: Record<Filter, number> = { all: liveItems.length, active: 0, expired: 0, revoked: 0 };
    for (const item of liveItems) base[item.liveStatus] += 1;
    return base;
  }, [liveItems]);

  const filtered = filter === 'all' ? liveItems : liveItems.filter((item) => item.liveStatus === filter);

  const copyExisting = async (item: EffectiveLink) => {
    const cached = remembered[item.id];
    if (!cached) return;
    const ok = await copyText(cached.url);
    if (ok) {
      setCopiedId(item.id);
      toast.success('Link copied to clipboard');
      setTimeout(() => setCopiedId((current) => (current === item.id ? null : current)), 2000);
    } else {
      toast.error('Could not copy automatically. Open the file and create a new link to copy it.');
    }
  };

  const createNewLink = async (item: EffectiveLink) => {
    if (busyId) return;
    setBusyId(item.id);
    try {
      const data = await apiFetch<{ share: { id: string; url: string; expiresAt: string; fileName: string } }>(
        `/api/files/${item.fileId}/share`,
        { method: 'POST' },
      );
      const entry: CachedShareLink = { url: data.share.url, expiresAt: data.share.expiresAt, fileName: data.share.fileName };
      rememberShareLink(data.share.id, entry);
      setRemembered((previous) => ({ ...previous, [data.share.id]: entry }));
      const copied = await copyText(data.share.url);
      if (copied) {
        setCopiedId(data.share.id);
        toast.success('New link created and copied — it expires in 10 minutes');
        setTimeout(() => setCopiedId((current) => (current === data.share.id ? null : current)), 2000);
      } else {
        toast.success('New link created. Use Copy on the new row — it expires in 10 minutes');
      }
      await reload();
    } catch (caught) {
      toast.error(clientErrorMessage(caught, 'The new link could not be created. Please try again.'));
    } finally {
      setBusyId(null);
    }
  };

  const revoke = async () => {
    if (!revokeTarget) return;
    try {
      await apiFetch(`/api/share-links/${revokeTarget.id}`, { method: 'DELETE' });
      forgetShareLink(revokeTarget.id);
      setRemembered((previous) => {
        const next = { ...previous };
        delete next[revokeTarget.id];
        return next;
      });
      toast.success(`Revoked the link for ${revokeTarget.fileName}`);
      await reload();
    } catch (caught) {
      throw new Error(clientErrorMessage(caught, 'The link could not be revoked. Please try again.'));
    }
  };

  if (!tenant) return null;

  return (
    <div>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-[-0.025em] text-foreground">Shared Links</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Temporary public links created in {tenant.name}. Every link expires exactly 10 minutes after creation.
          </p>
        </div>
        <Button variant="outline" onClick={() => void reload()} loading={loading && items !== null} data-testid="refresh-links">
          {!(loading && items !== null) ? <RefreshCw aria-hidden="true" /> : null}
          Refresh
        </Button>
      </div>

      <div className="mt-5 flex items-start gap-3 rounded-xl border border-border bg-card p-4 text-sm shadow-xs">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
          <ShieldCheck className="size-4" aria-hidden="true" />
        </span>
        <p className="leading-relaxed text-muted-foreground">
          <span className="font-medium text-foreground">Links are shown once, on purpose.</span> CampusDrive stores only a
          SHA-256 hash of each share token, so an existing link can be copied only in the browser session that created it.
          Otherwise, generate a fresh link — the old one keeps working until it expires or is revoked.
        </p>
      </div>

      <div className="mt-5 flex flex-wrap items-center gap-2" role="tablist" aria-label="Filter share links by status">
        {FILTERS.map((option) => (
          <button
            key={option.value}
            type="button"
            role="tab"
            aria-selected={filter === option.value}
            onClick={() => setFilter(option.value)}
            className={cn(
              'inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border px-3 text-xs font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50',
              filter === option.value
                ? 'border-primary/30 bg-primary/10 text-primary'
                : 'border-border bg-card text-muted-foreground hover:bg-accent hover:text-foreground',
            )}
          >
            {option.label}
            <span className={cn('rounded px-1 text-[11px] tabular-nums', filter === option.value ? 'bg-primary/15' : 'bg-muted')}>
              {counts[option.value]}
            </span>
          </button>
        ))}
      </div>

      <div className="mt-4">
        {loading && !items ? (
          <div className="overflow-hidden rounded-xl border border-border bg-card" aria-label="Loading share links">
            {[0, 1, 2].map((row) => (
              <div key={row} className="flex items-center gap-4 border-b border-border/70 p-4 last:border-b-0">
                <Skeleton className="size-8 rounded-lg" />
                <div className="flex-1 space-y-2">
                  <Skeleton className="h-3.5 w-44" />
                  <Skeleton className="h-3 w-28" />
                </div>
                <Skeleton className="hidden h-5 w-16 rounded-md sm:block" />
                <Skeleton className="h-8 w-24 rounded-lg" />
              </div>
            ))}
          </div>
        ) : error ? (
          <ErrorCard message={error} onRetry={() => setReloadKey((value) => value + 1)} />
        ) : filtered.length === 0 ? (
          items && items.length === 0 ? (
            <EmptyState
              icon={<Link2 aria-hidden="true" />}
              title="No share links yet"
              description="Open any file and choose “Share link” to create a public download link that stops working after 10 minutes."
              action={
                <Button onClick={() => router.push(`/app/files?w=${tenantId}`)}>
                  <Link2 aria-hidden="true" />
                  Go to files
                </Button>
              }
              className="rounded-xl border border-dashed border-border bg-card/50"
            />
          ) : (
            <EmptyState
              icon={<Timer aria-hidden="true" />}
              title={`No ${filter} links`}
              description="Try a different filter to see the other share links in this workspace."
              action={
                <Button variant="outline" onClick={() => setFilter('all')}>
                  Show all links
                </Button>
              }
              className="rounded-xl border border-dashed border-border bg-card/50"
            />
          )
        ) : (
          <>
            {/* Desktop table */}
            <div className="hidden overflow-hidden rounded-xl border border-border bg-card shadow-xs md:block">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-border text-xs text-muted-foreground">
                    <th scope="col" className="py-3 pl-5 pr-4 font-medium">File</th>
                    <th scope="col" className="py-3 pr-4 font-medium">Created</th>
                    <th scope="col" className="py-3 pr-4 font-medium">Expires</th>
                    <th scope="col" className="py-3 pr-4 font-medium">Status</th>
                    <th scope="col" className="py-3 pr-4 font-medium">Access</th>
                    <th scope="col" className="py-3 pr-5 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((item) => {
                    const cached = remembered[item.id];
                    const remaining = Math.max(0, Date.parse(item.expiresAt) - now);
                    const busy = busyId === item.id;
                    return (
                      <tr key={item.id} className="border-b border-border/70 last:border-b-0" data-testid="share-row">
                        <td className="py-3 pl-5 pr-4">
                          <div className="flex min-w-0 items-center gap-3">
                            <FileTypeIcon type={item.fileType} size="sm" />
                            <div className="min-w-0">
                              <p className="max-w-[220px] truncate font-medium text-foreground" title={item.fileName}>
                                {item.fileName}
                              </p>
                              <p className="text-xs text-muted-foreground">by {item.createdBy.fullName || 'a member'}</p>
                            </div>
                          </div>
                        </td>
                        <td className="whitespace-nowrap py-3 pr-4 text-xs text-muted-foreground">{formatDateTime(item.createdAt)}</td>
                        <td className="whitespace-nowrap py-3 pr-4">
                          <p className="text-xs text-muted-foreground">{formatDateTime(item.expiresAt)}</p>
                          {item.liveStatus === 'active' ? (
                            <p className="mt-0.5 font-mono text-[11px] text-emerald-700 dark:text-emerald-400">in {formatCountdown(remaining)}</p>
                          ) : null}
                        </td>
                        <td className="py-3 pr-4">
                          <StatusBadge status={item.liveStatus} />
                        </td>
                        <td className="whitespace-nowrap py-3 pr-4 text-xs text-muted-foreground">
                          {item.accessCount > 0 ? (
                            <>
                              <span className="font-medium text-foreground">{item.accessCount}</span> download{item.accessCount === 1 ? '' : 's'}
                              {item.lastAccessedAt ? <span className="block text-[11px]">last {timeAgo(item.lastAccessedAt)}</span> : null}
                            </>
                          ) : (
                            'Not opened yet'
                          )}
                        </td>
                        <td className="py-3 pr-5">
                          <div className="flex items-center justify-end gap-1.5">
                            {item.liveStatus === 'active' && cached ? (
                              <Button variant="outline" size="sm" onClick={() => void copyExisting(item)} data-testid="copy-link">
                                {copiedId === item.id ? <Check className="text-emerald-600 dark:text-emerald-400" aria-hidden="true" /> : <Copy aria-hidden="true" />}
                                {copiedId === item.id ? 'Copied' : 'Copy link'}
                              </Button>
                            ) : (
                              <Button
                                variant="outline"
                                size="sm"
                                loading={busy}
                                disabled={busyId !== null && !busy}
                                onClick={() => void createNewLink(item)}
                                title={
                                  item.liveStatus === 'active'
                                    ? 'For security the original link cannot be shown again. Generate a fresh link to share this file.'
                                    : 'Generate a fresh link for this file.'
                                }
                                data-testid="new-link"
                              >
                                {!busy ? <RefreshCw aria-hidden="true" /> : null}
                                New link
                              </Button>
                            )}
                            {item.liveStatus === 'active' && item.canRevoke ? (
                              <Button
                                variant="ghost"
                                size="iconSm"
                                onClick={() => setRevokeTarget({ id: item.id, fileName: item.fileName })}
                                aria-label={`Revoke share link for ${item.fileName}`}
                                data-testid="revoke-link"
                              >
                                <Ban aria-hidden="true" />
                              </Button>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile cards */}
            <ul className="space-y-3 md:hidden">
              {filtered.map((item) => {
                const cached = remembered[item.id];
                const remaining = Math.max(0, Date.parse(item.expiresAt) - now);
                const busy = busyId === item.id;
                return (
                  <li key={item.id} className="rounded-xl border border-border bg-card p-4 shadow-xs">
                    <div className="flex items-start gap-3">
                      <FileTypeIcon type={item.fileType} size="sm" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-foreground" title={item.fileName}>
                          {item.fileName}
                        </p>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          by {item.createdBy.fullName || 'a member'} · {item.accessCount} download{item.accessCount === 1 ? '' : 's'}
                        </p>
                      </div>
                      <StatusBadge status={item.liveStatus} />
                    </div>
                    <dl className="mt-3 grid grid-cols-2 gap-2 text-xs">
                      <div>
                        <dt className="text-muted-foreground">Created</dt>
                        <dd className="mt-0.5 text-foreground">{formatDateTime(item.createdAt)}</dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">Expires</dt>
                        <dd className="mt-0.5 text-foreground">
                          {formatDateTime(item.expiresAt)}
                          {item.liveStatus === 'active' ? (
                            <span className="block font-mono text-[11px] text-emerald-700 dark:text-emerald-400">in {formatCountdown(remaining)}</span>
                          ) : null}
                        </dd>
                      </div>
                    </dl>
                    <div className="mt-3 flex items-center gap-2 border-t border-border/70 pt-3">
                      {item.liveStatus === 'active' && cached ? (
                        <Button variant="outline" size="sm" className="flex-1" onClick={() => void copyExisting(item)}>
                          {copiedId === item.id ? <Check className="text-emerald-600 dark:text-emerald-400" aria-hidden="true" /> : <Copy aria-hidden="true" />}
                          {copiedId === item.id ? 'Copied' : 'Copy link'}
                        </Button>
                      ) : (
                        <Button variant="outline" size="sm" className="flex-1" loading={busy} onClick={() => void createNewLink(item)}>
                          {!busy ? <RefreshCw aria-hidden="true" /> : null}
                          New link
                        </Button>
                      )}
                      {item.liveStatus === 'active' && item.canRevoke ? (
                        <Button variant="destructiveOutline" size="sm" onClick={() => setRevokeTarget({ id: item.id, fileName: item.fileName })}>
                          <Ban aria-hidden="true" />
                          Revoke
                        </Button>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>

      <ConfirmDialog
        open={revokeTarget !== null}
        onOpenChange={(open) => {
          if (!open) setRevokeTarget(null);
        }}
        destructive
        title="Revoke this share link?"
        description={
          <>
            The link for <span className="font-medium text-foreground">{revokeTarget?.fileName}</span> will stop working
            immediately — anyone opening it will see a “link was revoked” page. This cannot be undone; you can create a new link
            at any time.
          </>
        }
        confirmLabel="Revoke link"
        pendingLabel="Revoking…"
        onConfirm={revoke}
      />
    </div>
  );
}
