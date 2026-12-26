'use client';

import { CheckCircle2, CircleAlert, Clock, CloudUpload, Loader2, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Progress } from '@/components/ui/progress';
import { APP_CONFIG, type AllowedExtension } from '@/config/app-config';
import { clientErrorMessage } from '@/lib/client/api';
import { uploadWithProgress, type UploadOutcome } from '@/lib/client/upload';
import { formatBytes } from '@/lib/format';
import { cn } from '@/lib/utils';
import { FileTypeIcon } from './file-type-icon';

type QueueStatus = 'queued' | 'uploading' | 'finalizing' | 'done' | 'error';

type QueueItem = {
  id: string;
  file: File;
  type: AllowedExtension | null;
  status: QueueStatus;
  progress: number;
  error?: string;
  outcome?: UploadOutcome;
  willVersion: boolean;
};

const ACCEPT =
  '.pdf,.png,.jpg,.docx,application/pdf,image/png,image/jpeg,application/vnd.openxmlformats-officedocument.wordprocessingml.document';

function typeFromName(name: string): AllowedExtension | null {
  const ext = name.slice(name.lastIndexOf('.') + 1).toLowerCase();
  return (APP_CONFIG.allowedExtensions as readonly string[]).includes(ext) ? (ext as AllowedExtension) : null;
}

export function UploadDialog({
  open,
  onOpenChange,
  tenantId,
  tenantName,
  usage,
  existingNames,
  initialFiles,
  onUploaded,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tenantId: string;
  tenantName: string;
  usage: { usedBytes: number; quotaBytes: number; remainingBytes: number };
  existingNames: Set<string>;
  initialFiles?: File[] | null;
  onUploaded: (outcome: UploadOutcome) => void | Promise<void>;
}) {
  const [items, setItems] = useState<QueueItem[]>([]);
  const [running, setRunning] = useState(false);
  const [dragging, setDragging] = useState(false);
  const itemsRef = useRef<QueueItem[]>([]);
  const knownNamesRef = useRef<Set<string>>(new Set());
  const processingRef = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const onUploadedRef = useRef(onUploaded);
  onUploadedRef.current = onUploaded;

  const applyItems = useCallback((updater: (previous: QueueItem[]) => QueueItem[]) => {
    const next = updater(itemsRef.current);
    itemsRef.current = next;
    setItems(next);
  }, []);

  const update = useCallback(
    (id: string, patch: Partial<QueueItem>) => {
      applyItems((previous) => previous.map((item) => (item.id === id ? { ...item, ...patch } : item)));
    },
    [applyItems],
  );

  const preflight = useCallback((file: File): { error?: string; willVersion: boolean; type: AllowedExtension | null } => {
    const type = typeFromName(file.name);
    const willVersion = knownNamesRef.current.has(file.name.trim().toLowerCase());
    if (file.size === 0) {
      return { error: 'The file is empty. Choose a non-empty PDF, PNG, JPG or DOCX file.', willVersion, type };
    }
    if (file.size > APP_CONFIG.tenantQuotaBytes) {
      return {
        error: `Upload rejected. This file requires ${formatBytes(file.size)}, but only ${formatBytes(APP_CONFIG.tenantQuotaBytes)} is available.`,
        willVersion,
        type,
      };
    }
    if (!type) {
      return { error: 'Unsupported file type. Allowed formats: PDF, PNG, JPG and DOCX.', willVersion, type };
    }
    return { willVersion, type };
  }, []);

  const processQueue = useCallback(async () => {
    if (processingRef.current) return;
    processingRef.current = true;
    setRunning(true);
    try {
      // Sequentially upload so quota and version ordering stay predictable.
      for (;;) {
        const next = itemsRef.current.find((item) => item.status === 'queued');
        if (!next) break;
        update(next.id, { status: 'uploading', progress: 0.02, error: undefined });
        try {
          const outcome = await uploadWithProgress({
            file: next.file,
            tenantId,
            onProgress: (stage, fraction) => {
              update(next.id, {
                status: stage === 'finalizing' ? 'finalizing' : 'uploading',
                progress: Math.min(1, Math.max(0.02, fraction)),
              });
            },
          });
          knownNamesRef.current.add(outcome.file.name.trim().toLowerCase());
          update(next.id, { status: 'done', progress: 1, outcome });
          if (outcome.newVersion) {
            toast.success(
              `${outcome.file.name} saved as version ${outcome.version.versionNumber}` +
                (outcome.evictedVersionNumber ? ` · v${outcome.evictedVersionNumber} removed` : ''),
            );
          } else if (outcome.deduplicated) {
            toast.success(`${outcome.file.name} uploaded · identical content stored once`);
          } else {
            toast.success(`${outcome.file.name} uploaded`);
          }
          try {
            await onUploadedRef.current(outcome);
          } catch {
            // The upload itself succeeded; a refresh failure must not mark it as failed.
          }
        } catch (caught) {
          update(next.id, { status: 'error', progress: 0, error: clientErrorMessage(caught, 'The upload failed. Please try again.') });
        }
      }
    } finally {
      processingRef.current = false;
      setRunning(false);
    }
  }, [tenantId, update]);

  const addFiles = useCallback(
    (files: File[]) => {
      if (files.length === 0) return;
      const additions: QueueItem[] = files.map((file) => {
        const check = preflight(file);
        return {
          id: crypto.randomUUID(),
          file,
          type: check.type,
          status: check.error ? 'error' : 'queued',
          progress: 0,
          error: check.error,
          willVersion: check.willVersion,
        };
      });
      applyItems((previous) => [...previous, ...additions]);
      if (!processingRef.current) void processQueue();
    },
    [applyItems, preflight, processQueue],
  );

  // Reset (or seed) the queue whenever the dialog opens.
  useEffect(() => {
    if (!open) return;
    knownNamesRef.current = new Set(existingNames);
    applyItems(() => []);
    if (initialFiles && initialFiles.length > 0) {
      const seeds = initialFiles;
      const additions: QueueItem[] = seeds.map((file) => {
        const check = preflight(file);
        return {
          id: crypto.randomUUID(),
          file,
          type: check.type,
          status: check.error ? 'error' : 'queued',
          progress: 0,
          error: check.error,
          willVersion: check.willVersion,
        };
      });
      applyItems(() => additions);
      void processQueue();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const handleOpenChange = (next: boolean) => {
    if (!next && processingRef.current) {
      toast.info('Uploads are still in progress. Hang tight until they finish.');
      return;
    }
    if (!next) {
      setDragging(false);
      applyItems(() => []);
    }
    onOpenChange(next);
  };

  const removeItem = (id: string) => {
    if (processingRef.current) return;
    applyItems((previous) => previous.filter((item) => item.id !== id));
  };

  const pickFiles = () => inputRef.current?.click();

  const onDrop = (event: React.DragEvent) => {
    event.preventDefault();
    setDragging(false);
    if (processingRef.current) return;
    const files = Array.from(event.dataTransfer.files ?? []);
    addFiles(files);
  };

  const completed = items.filter((item) => item.status === 'done').length;
  const failed = items.filter((item) => item.status === 'error').length;
  const active = items.find((item) => item.status === 'uploading' || item.status === 'finalizing');
  const remainingAfter = Math.max(0, usage.remainingBytes);

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-xl" hideClose>
        <DialogHeader>
          <DialogTitle>Upload files</DialogTitle>
          <DialogDescription>
            to <span className="font-medium text-foreground">{tenantName}</span> · PDF, PNG, JPG or DOCX up to 15 MB per file
          </DialogDescription>
        </DialogHeader>

        <DialogBody className="space-y-4">
          <input
            ref={inputRef}
            type="file"
            multiple
            accept={ACCEPT}
            className="sr-only"
            data-testid="upload-input"
            onChange={(event) => {
              const files = Array.from(event.target.files ?? []);
              event.target.value = '';
              addFiles(files);
            }}
          />

          <div
            role="button"
            tabIndex={running ? -1 : 0}
            aria-disabled={running}
            aria-label="Choose files to upload"
            data-testid="upload-dropzone"
            onClick={() => {
              if (!running) pickFiles();
            }}
            onKeyDown={(event) => {
              if (running) return;
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                pickFiles();
              }
            }}
            onDragOver={(event) => {
              event.preventDefault();
              if (!running) setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
            className={cn(
              'flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed px-5 py-8 text-center outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50',
              dragging ? 'border-primary bg-primary/5' : 'border-border bg-muted/30 hover:border-primary/40 hover:bg-accent/50',
              running && 'pointer-events-none cursor-default opacity-60',
            )}
          >
            <span className="flex size-11 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <CloudUpload className="size-5" aria-hidden="true" />
            </span>
            <p className="mt-3 text-sm font-medium text-foreground">
              {dragging ? 'Drop files to upload' : 'Drag & drop files here, or click to browse'}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">PDF · PNG · JPG · DOCX · max 15 MB per file</p>
          </div>

          {items.length > 0 ? (
            <ul className="space-y-2" aria-label="Upload queue" data-testid="upload-queue">
              {items.map((item) => (
                <li key={item.id} className="rounded-xl border border-border bg-card p-3">
                  <div className="flex items-start gap-3">
                    {item.type ? (
                      <FileTypeIcon type={item.type} size="sm" />
                    ) : (
                      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                        <CircleAlert className="size-4" aria-hidden="true" />
                      </span>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-foreground" title={item.file.name}>
                            {item.file.name}
                          </p>
                          <p className="mt-0.5 text-xs text-muted-foreground">
                            {formatBytes(item.file.size)}
                            {item.willVersion && item.status !== 'error' ? ' · new version of an existing file' : ''}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          <StatusIcon status={item.status} />
                          {item.status !== 'uploading' && item.status !== 'finalizing' ? (
                            <button
                              type="button"
                              aria-label={`Remove ${item.file.name} from the queue`}
                              onClick={() => removeItem(item.id)}
                              className="inline-flex size-7 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                            >
                              <X className="size-3.5" aria-hidden="true" />
                            </button>
                          ) : null}
                        </div>
                      </div>

                      {item.status === 'uploading' || item.status === 'finalizing' ? (
                        <div className="mt-2">
                          <Progress value={item.progress * 100} className="h-1.5" label={`Upload progress for ${item.file.name}`} />
                          <p className="mt-1 text-[11px] text-muted-foreground">
                            {item.status === 'finalizing' ? 'Validating and saving to your workspace…' : `Uploading… ${Math.round(item.progress * 100)}%`}
                          </p>
                        </div>
                      ) : null}

                      {item.status === 'error' && item.error ? (
                        <p role="alert" className="mt-1.5 text-xs font-medium text-destructive">
                          {item.error}
                        </p>
                      ) : null}

                      {item.status === 'done' && item.outcome ? (
                        <p className="mt-1 text-xs text-muted-foreground">
                          {item.outcome.newVersion
                            ? `Saved as version ${item.outcome.version.versionNumber}${
                                item.outcome.evictedVersionNumber ? ` · version ${item.outcome.evictedVersionNumber} removed (max 3 kept)` : ''
                              }`
                            : item.outcome.deduplicated
                              ? 'Uploaded · identical content was already stored, so no extra space is used'
                              : 'Uploaded to private cloud storage'}
                        </p>
                      ) : null}

                      {item.status === 'queued' ? <p className="mt-1 text-xs text-muted-foreground">Waiting to upload…</p> : null}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          ) : null}

          {failed > 0 && !running ? (
            <p className="text-xs text-muted-foreground">
              {failed} file{failed === 1 ? '' : 's'} failed. Fix the issue and add {failed === 1 ? 'it' : 'them'} again — nothing
              was saved for failed uploads.
            </p>
          ) : null}
        </DialogBody>

        <DialogFooter className="sm:justify-between">
          <div className="text-left text-xs text-muted-foreground">
            <p>
              <span className="font-medium text-foreground">{formatBytes(usage.usedBytes)}</span> of {formatBytes(usage.quotaBytes)} used ·{' '}
              <span className="font-medium text-foreground">{formatBytes(remainingAfter)}</span> available
            </p>
            {active ? <p className="mt-0.5">Keep this dialog open while files upload.</p> : null}
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center">
            {!running && items.length > 0 && completed < items.length ? (
              <Button variant="outline" onClick={pickFiles}>
                Add more
              </Button>
            ) : null}
            <Button className="sm:min-w-[88px]" disabled={running} loading={running} onClick={() => handleOpenChange(false)} data-testid="upload-close">
              {running ? 'Uploading…' : completed > 0 ? 'Done' : 'Close'}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function StatusIcon({ status }: { status: QueueStatus }) {
  if (status === 'done') return <CheckCircle2 className="size-4 text-emerald-600 dark:text-emerald-400" aria-label="Uploaded" />;
  if (status === 'error') return <CircleAlert className="size-4 text-destructive" aria-label="Failed" />;
  if (status === 'uploading' || status === 'finalizing') return <Loader2 className="size-4 animate-spin text-primary" aria-label="Uploading" />;
  return <Clock className="size-4 text-muted-foreground" aria-label="Queued" />;
}
