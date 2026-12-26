'use client';

import { Download, History, RotateCcw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { Skeleton } from '@/components/ui/skeleton';
import { apiFetch, clientErrorMessage } from '@/lib/client/api';
import type { FileDetail } from '@/lib/client/types';
import { formatBytes, formatDateTime } from '@/lib/format';
import { cn } from '@/lib/utils';
import { FileTypeIcon } from './file-type-icon';

export function VersionsDialog({
  fileId,
  open,
  onOpenChange,
  onChanged,
}: {
  fileId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onChanged: () => void | Promise<void>;
}) {
  const [detail, setDetail] = useState<FileDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [restoreTarget, setRestoreTarget] = useState<number | null>(null);

  useEffect(() => {
    if (!open || !fileId) return;
    let active = true;
    setLoading(true);
    setError(null);
    setDetail(null);
    setRestoreTarget(null);
    apiFetch<FileDetail>(`/api/files/${fileId}`)
      .then((data) => {
        if (active) setDetail(data);
      })
      .catch((caught) => {
        if (active) setError(clientErrorMessage(caught, 'The version history could not be loaded.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, fileId, reloadKey]);

  const confirmRestore = async () => {
    if (!fileId || restoreTarget === null) return;
    try {
      const data = await apiFetch<{ version: { versionNumber: number }; evictedVersionNumber: number | null }>(
        `/api/files/${fileId}/restore`,
        { method: 'POST', body: { versionNumber: restoreTarget } },
      );
      toast.success(
        `Version ${restoreTarget} restored as version ${data.version.versionNumber}` +
          (data.evictedVersionNumber ? ` · v${data.evictedVersionNumber} removed` : ''),
      );
      setReloadKey((value) => value + 1);
      await onChanged();
    } catch (caught) {
      throw new Error(clientErrorMessage(caught, 'The version could not be restored. Please try again.'));
    }
  };

  const file = detail?.file;

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="truncate">Version history{file ? ` · ${file.name}` : ''}</DialogTitle>
            <DialogDescription>
              CampusDrive keeps the three most recent versions. Upload a file with the same name to add a version, or restore an
              older one — restoring appends a new version and never rewrites history.
            </DialogDescription>
          </DialogHeader>

          <DialogBody className="pt-1">
            {loading ? (
              <ul className="space-y-2.5" aria-label="Loading versions">
                {[0, 1, 2].map((row) => (
                  <li key={row} className="flex items-center gap-3 rounded-xl border border-border p-4">
                    <Skeleton className="size-9 rounded-lg" />
                    <div className="flex-1 space-y-2">
                      <Skeleton className="h-3.5 w-32" />
                      <Skeleton className="h-3 w-56" />
                    </div>
                    <Skeleton className="h-8 w-24 rounded-lg" />
                  </li>
                ))}
              </ul>
            ) : error || !detail ? (
              <EmptyState
                icon={<History />}
                title="Could not load versions"
                description={error ?? 'Please try again.'}
                action={
                  <Button variant="outline" onClick={() => setReloadKey((value) => value + 1)}>
                    Try again
                  </Button>
                }
                className="rounded-xl border border-dashed border-border"
              />
            ) : (
              <ul className="space-y-2.5" data-testid="version-list">
                {detail.versions.map((version) => (
                  <li
                    key={version.id}
                    className={cn(
                      'flex flex-col gap-3 rounded-xl border p-4 sm:flex-row sm:items-center',
                      version.isCurrent ? 'border-primary/30 bg-primary/[0.03]' : 'border-border bg-card',
                    )}
                  >
                    <div className="flex min-w-0 flex-1 items-start gap-3">
                      <span
                        className={cn(
                          'flex size-9 shrink-0 items-center justify-center rounded-lg text-xs font-semibold tabular-nums',
                          version.isCurrent ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground',
                        )}
                      >
                        v{version.versionNumber}
                      </span>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="text-sm font-medium text-foreground">Version {version.versionNumber}</p>
                          {version.isCurrent ? (
                            <span className="inline-flex items-center rounded-md border border-emerald-500/20 bg-emerald-500/10 px-1.5 py-0.5 text-[11px] font-medium leading-none text-emerald-700 dark:text-emerald-300">
                              Current
                            </span>
                          ) : null}
                          {version.restoredFromVersion !== null ? (
                            <span className="inline-flex items-center rounded-md border border-amber-500/25 bg-amber-500/10 px-1.5 py-0.5 text-[11px] font-medium leading-none text-amber-700 dark:text-amber-300">
                              Restored from v{version.restoredFromVersion}
                            </span>
                          ) : null}
                        </div>
                        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                          {formatDateTime(version.createdAt)} · {version.uploadedBy.fullName || version.uploadedBy.email || 'Workspace member'} ·{' '}
                          {formatBytes(version.sizeBytes)}
                        </p>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2 sm:pl-2">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => window.location.assign(`/api/files/${detail.file.id}/download?version=${version.versionNumber}`)}
                      >
                        <Download aria-hidden="true" />
                        Download
                      </Button>
                      {!version.isCurrent ? (
                        <Button variant="secondary" size="sm" onClick={() => setRestoreTarget(version.versionNumber)} data-testid={`restore-v${version.versionNumber}`}>
                          <RotateCcw aria-hidden="true" />
                          Restore
                        </Button>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </DialogBody>

          <DialogFooter className="sm:justify-between">
            <div className="flex items-center gap-2 text-left text-xs text-muted-foreground">
              {file ? <FileTypeIcon type={file.type} size="sm" className="hidden sm:flex" /> : null}
              <span className="max-w-md">
                {file
                  ? `${file.name} · ${detail?.versions.length ?? 0} of 3 versions retained · current: v${file.currentVersionNumber}`
                  : 'Up to 3 versions are retained per file.'}
              </span>
            </div>
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={restoreTarget !== null}
        onOpenChange={(next) => {
          if (!next) setRestoreTarget(null);
        }}
        title={`Restore version ${restoreTarget ?? ''}?`}
        description={
          <>
            CampusDrive will create a new current version using the content of{' '}
            <span className="font-medium text-foreground">version {restoreTarget}</span>. Nothing is overwritten: older versions
            stay in the history, and the oldest one is removed only if there would be more than three.
          </>
        }
        confirmLabel="Restore version"
        pendingLabel="Restoring…"
        onConfirm={confirmRestore}
      />
    </>
  );
}
