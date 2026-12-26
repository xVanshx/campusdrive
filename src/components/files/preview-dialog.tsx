'use client';

import { Minus, Plus, RotateCcw } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Button, buttonClasses } from '@/components/ui/button';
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
import { FILE_TYPE_LABEL } from '@/config/app-config';
import { apiFetch, clientErrorMessage } from '@/lib/client/api';
import type { FileDetail, FileType } from '@/lib/client/types';
import { formatBytes, shortHash } from '@/lib/format';
import { cn } from '@/lib/utils';
import { FileTypeIcon } from './file-type-icon';

type PreviewInfo = {
  url: string;
  kind: 'pdf' | 'image' | 'document';
  fileName: string;
  mimeType: string;
  type: FileType;
  versionNumber: number;
  sizeBytes: number;
};

export function PreviewDialog({
  fileId,
  open,
  onOpenChange,
}: {
  fileId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [detail, setDetail] = useState<FileDetail | null>(null);
  const [preview, setPreview] = useState<PreviewInfo | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [zoom, setZoom] = useState(1);

  useEffect(() => {
    if (!open || !fileId) return;
    let active = true;
    setLoading(true);
    setError(null);
    setDetail(null);
    setPreview(null);
    setZoom(1);
    Promise.all([
      apiFetch<FileDetail>(`/api/files/${fileId}`),
      apiFetch<PreviewInfo>(`/api/files/${fileId}/preview`),
    ])
      .then(([detailData, previewData]) => {
        if (!active) return;
        setDetail(detailData);
        setPreview(previewData);
      })
      .catch((caught) => {
        if (active) setError(clientErrorMessage(caught, 'The preview could not be loaded.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, fileId, reloadKey]);

  const download = useCallback(() => {
    if (!fileId) return;
    window.location.assign(`/api/files/${fileId}/download`);
  }, [fileId]);

  const file = detail?.file;
  const version = detail?.versions.find((item) => item.versionNumber === file?.currentVersionNumber) ?? detail?.versions[0];
  const title = file?.name ?? 'File preview';
  const zoomIn = () => setZoom((value) => Math.min(3, Math.round((value + 0.25) * 100) / 100));
  const zoomOut = () => setZoom((value) => Math.max(0.5, Math.round((value - 0.25) * 100) / 100));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-4xl">
        <DialogHeader>
          <div className="flex items-start gap-3 pr-1">
            {file ? <FileTypeIcon type={file.type} /> : <Skeleton className="size-10 shrink-0 rounded-xl" />}
            <div className="min-w-0">
              <DialogTitle className="truncate" title={title}>
                {title}
              </DialogTitle>
              <DialogDescription asChild>
                <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                  {loading && !file ? (
                    <Skeleton className="h-3 w-36" />
                  ) : (
                    <>
                      <span>{file ? FILE_TYPE_LABEL[file.type] : 'File'}</span>
                      {file ? (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{formatBytes(file.sizeBytes)}</span>
                          <span aria-hidden="true">·</span>
                          <span>Version {file.currentVersionNumber}</span>
                        </>
                      ) : null}
                    </>
                  )}
                </div>
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <DialogBody className="pt-1">
          {loading ? (
            <div className="space-y-3" data-testid="preview-loading">
              <Skeleton className="h-[46vh] min-h-[260px] w-full rounded-xl" />
              <div className="flex items-center justify-between">
                <Skeleton className="h-3 w-48" />
                <Skeleton className="h-3 w-28" />
              </div>
            </div>
          ) : error || !preview || !detail ? (
            <EmptyState
              icon={<FileTypeIcon type={file?.type ?? 'pdf'} size="md" className="!bg-transparent !ring-0" />}
              title="Preview unavailable"
              description={error ?? 'This file could not be previewed right now.'}
              action={
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <Button variant="outline" onClick={() => setReloadKey((value) => value + 1)}>
                    Try again
                  </Button>
                  {fileId ? (
                    <Button onClick={download}>Download instead</Button>
                  ) : null}
                </div>
              }
              className="rounded-xl border border-dashed border-border"
            />
          ) : preview.kind === 'pdf' ? (
            <div>
              <div className="overflow-hidden rounded-xl border border-border bg-white">
                <iframe
                  key={`${fileId}-${preview.versionNumber}-${reloadKey}`}
                  src={`${preview.url}#view=FitH&toolbar=1&navpanes=0`}
                  title={`PDF preview of ${preview.fileName}`}
                  className="h-[62vh] min-h-[320px] w-full"
                  data-testid="pdf-preview-frame"
                />
              </div>
              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                <span>Use the viewer toolbar to change pages, zoom or print.</span>
                <a
                  href={preview.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-medium text-primary underline-offset-4 hover:underline"
                >
                  Open PDF in a new tab
                </a>
              </div>
            </div>
          ) : preview.kind === 'image' ? (
            <div>
              <div className="relative flex max-h-[62vh] min-h-[240px] items-center justify-center overflow-auto rounded-xl border border-border bg-[repeating-conic-gradient(var(--muted)_0%_25%,transparent_0%_50%)] bg-[length:20px_20px] p-4 scrollbar-slim">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={preview.url}
                  alt={`Preview of ${preview.fileName}`}
                  draggable={false}
                  data-testid="image-preview"
                  className="max-h-[56vh] max-w-full rounded-md object-contain shadow-sm transition-transform duration-150"
                  style={{ transform: `scale(${zoom})`, transformOrigin: 'center center' }}
                />
              </div>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex items-center gap-1 rounded-lg border border-border bg-card p-1">
                  <button
                    type="button"
                    onClick={zoomOut}
                    disabled={zoom <= 0.5}
                    aria-label="Zoom out"
                    className="inline-flex size-7 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-40"
                  >
                    <Minus className="size-3.5" aria-hidden="true" />
                  </button>
                  <span className="min-w-11 text-center text-xs font-medium tabular-nums text-foreground" data-testid="zoom-level">
                    {Math.round(zoom * 100)}%
                  </span>
                  <button
                    type="button"
                    onClick={zoomIn}
                    disabled={zoom >= 3}
                    aria-label="Zoom in"
                    className="inline-flex size-7 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-40"
                  >
                    <Plus className="size-3.5" aria-hidden="true" />
                  </button>
                  <span className="mx-0.5 h-4 w-px bg-border" aria-hidden="true" />
                  <button
                    type="button"
                    onClick={() => setZoom(1)}
                    className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md px-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                  >
                    <RotateCcw className="size-3.5" aria-hidden="true" />
                    Fit
                  </button>
                </div>
                <a
                  href={preview.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs font-medium text-primary underline-offset-4 hover:underline"
                >
                  Open image in a new tab
                </a>
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-border bg-muted/25 px-5 py-8 text-center">
              <span className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-card shadow-xs ring-1 ring-border">
                <FileTypeIcon type="docx" size="md" className="!bg-transparent !ring-0" />
              </span>
              <h3 className="mt-4 text-[15px] font-semibold text-foreground">Word documents open in Word or Google Docs</h3>
              <p className="mx-auto mt-1.5 max-w-md text-sm leading-relaxed text-muted-foreground">
                Browsers can&apos;t reliably render DOCX files, so we show the file details instead. Download{' '}
                <span className="font-medium text-foreground">{file?.name}</span> to read it in Microsoft Word, Google Docs or
                LibreOffice.
              </p>
              <dl className="mx-auto mt-6 grid max-w-lg grid-cols-1 gap-x-8 gap-y-3 text-left text-sm sm:grid-cols-2">
                <div>
                  <dt className="text-xs text-muted-foreground">File name</dt>
                  <dd className="mt-0.5 truncate font-medium text-foreground" title={file?.name}>
                    {file?.name}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Type</dt>
                  <dd className="mt-0.5 font-medium text-foreground">{FILE_TYPE_LABEL.docx}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Size</dt>
                  <dd className="mt-0.5 font-medium text-foreground">{formatBytes(preview.sizeBytes)}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Version</dt>
                  <dd className="mt-0.5 font-medium text-foreground">v{preview.versionNumber}</dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="text-xs text-muted-foreground">SHA-256 checksum</dt>
                  <dd className="mt-0.5 break-all font-mono text-xs text-muted-foreground">{file?.sha256}</dd>
                </div>
              </dl>
              <div className="mt-6">
                <Button onClick={download} data-testid="docx-download">
                  Download DOCX
                </Button>
              </div>
            </div>
          )}
        </DialogBody>

        <DialogFooter className="sm:justify-between">
          <div className="min-w-0 text-left text-xs text-muted-foreground">
            {file && version ? (
              <>
                <p className="truncate">
                  Uploaded by <span className="font-medium text-foreground">{version.uploadedBy.fullName || 'a workspace member'}</span>
                  {version.uploadedBy.email ? ` (${version.uploadedBy.email})` : ''}
                </p>
                <p className="mt-0.5">
                  Version {version.versionNumber} · {new Date(version.createdAt).toLocaleString()} · SHA-256{' '}
                  <span className="font-mono" title={file.sha256}>
                    {shortHash(file.sha256)}
                  </span>
                </p>
              </>
            ) : (
              <Skeleton className="h-3 w-56" />
            )}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {preview ? (
              <a href={preview.url} target="_blank" rel="noopener noreferrer" className={cn(buttonClasses('outline', 'md', 'hidden sm:inline-flex'))}>
                Open in new tab
              </a>
            ) : null}
            <Button onClick={download} disabled={!fileId || loading} data-testid="preview-download">
              Download
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
