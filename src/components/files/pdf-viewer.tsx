'use client';

import { ChevronLeft, ChevronRight, FileWarning, Loader2, Maximize2, MoveHorizontal } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { SimpleTooltip } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';

/**
 * In-app PDF viewer built on PDF.js.
 *
 * The PDF is fetched from a short-lived signed Storage URL and rendered to a
 * <canvas> page by page, so previews work consistently in every browser
 * (including mobile and headless environments) without exposing the file
 * publicly. Page navigation is handled by the toolbar below the document.
 */
export function PdfViewer({ url, fileName }: { url: string; fileName: string }) {
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [pageNumber, setPageNumber] = useState(1);
  const [loading, setLoading] = useState(true);
  const [rendering, setRendering] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [sizeKey, setSizeKey] = useState(0);
  const [fitMode, setFitMode] = useState<'width' | 'page'>('width');
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  // Load the document whenever the signed URL changes.
  useEffect(() => {
    let cancelled = false;
    let loadedDoc: PDFDocumentProxy | null = null;
    setLoading(true);
    setError(null);
    setDoc(null);
    setNumPages(0);
    setPageNumber(1);

    (async () => {
      try {
        const pdfjs = await import('pdfjs-dist');
        pdfjs.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';
        const task = pdfjs.getDocument({ url, isEvalSupported: false });
        loadedDoc = await task.promise;
        if (cancelled) {
          void loadedDoc.destroy();
          return;
        }
        setDoc(loadedDoc);
        setNumPages(loadedDoc.numPages);
      } catch (caught) {
        if (cancelled) return;
        console.error('[pdf-viewer] could not load document:', caught instanceof Error ? caught.message : caught);
        setError('The PDF could not be rendered in the viewer. You can still download it or open it in a new tab.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
      if (loadedDoc) void loadedDoc.destroy();
    };
  }, [url, reloadKey]);

  // Re-fit the page when the dialog/viewport is resized.
  useEffect(() => {
    const onResize = () => setSizeKey((value) => value + 1);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Render the current page to the canvas, scaled to fit the dialog width.
  useEffect(() => {
    if (!doc) return;
    let cancelled = false;
    let renderTask: { cancel: () => void; promise: Promise<void> } | null = null;

    (async () => {
      try {
        setRendering(true);
        const page = await doc.getPage(pageNumber);
        if (cancelled) return;
        const baseViewport = page.getViewport({ scale: 1 });
        const box = scrollRef.current?.getBoundingClientRect();
        const availableWidth = Math.max(280, Math.min((box?.width ?? 880) - 32, 1100));
        const availableHeight = Math.max(240, (box?.height ?? 520) - 32);
        const widthScale = availableWidth / baseViewport.width;
        const scale = fitMode === 'page' ? Math.max(0.3, Math.min(widthScale, availableHeight / baseViewport.height)) : Math.max(0.4, widthScale);
        const viewport = page.getViewport({ scale });
        const outputScale = Math.min(2, window.devicePixelRatio || 1);
        const canvas = canvasRef.current;
        if (!canvas) return;
        canvas.width = Math.floor(viewport.width * outputScale);
        canvas.height = Math.floor(viewport.height * outputScale);
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;
        const context = canvas.getContext('2d');
        if (!context) return;
        renderTask = page.render({
          canvasContext: context,
          viewport,
          transform: outputScale !== 1 ? [outputScale, 0, 0, outputScale, 0, 0] : undefined,
        });
        await renderTask.promise;
        if (!cancelled) setRendering(false);
      } catch (caught) {
        const name = (caught as { name?: string } | null)?.name;
        if (!cancelled && name !== 'RenderingCancelledException') {
          console.error('[pdf-viewer] render failed:', caught instanceof Error ? caught.message : caught);
          setRendering(false);
        }
      }
    })();

    return () => {
      cancelled = true;
      try {
        renderTask?.cancel();
      } catch {
        // the render task may already be finished
      }
    };
  }, [doc, pageNumber, sizeKey, fitMode]);

  const goToPage = useCallback((next: number) => {
    setPageNumber((current) => {
      if (!numPages) return current;
      const clamped = Math.min(numPages, Math.max(1, next));
      if (clamped !== current) scrollRef.current?.scrollTo({ top: 0 });
      return clamped;
    });
  }, [numPages]);

  if (error) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-border bg-muted/30 px-6 py-14 text-center">
        <span className="flex size-11 items-center justify-center rounded-xl bg-muted text-muted-foreground">
          <FileWarning className="size-5" aria-hidden="true" />
        </span>
        <p className="max-w-sm text-sm text-muted-foreground">{error}</p>
        <button
          type="button"
          onClick={() => setReloadKey((value) => value + 1)}
          className="inline-flex h-8 cursor-pointer items-center rounded-lg border border-border bg-card px-3 text-xs font-medium text-foreground shadow-xs transition-colors hover:bg-accent"
        >
          Try again
        </button>
      </div>
    );
  }

  return (
    <div data-testid="pdf-viewer">
      <div className="overflow-hidden rounded-xl border border-border bg-muted/40">
        <div className="flex items-center justify-between gap-2 border-b border-border bg-card px-3 py-2">
          <p className="min-w-0 truncate text-xs font-medium text-muted-foreground" title={fileName}>
            {fileName}
          </p>
          <div className="flex shrink-0 items-center gap-1">
            <div className="mr-1 flex items-center gap-0.5 rounded-md border border-border bg-muted/40 p-0.5" role="group" aria-label="Zoom">
              <SimpleTooltip label="Fit page">
                <button
                  type="button"
                  aria-label="Fit page"
                  aria-pressed={fitMode === 'page'}
                  data-testid="pdf-fit-page"
                  onClick={() => setFitMode('page')}
                  className={cn(
                    'inline-flex size-6 cursor-pointer items-center justify-center rounded outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/60',
                    fitMode === 'page' ? 'bg-card text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  <Maximize2 className="size-3.5" aria-hidden="true" />
                </button>
              </SimpleTooltip>
              <SimpleTooltip label="Fit width">
                <button
                  type="button"
                  aria-label="Fit width"
                  aria-pressed={fitMode === 'width'}
                  data-testid="pdf-fit-width"
                  onClick={() => setFitMode('width')}
                  className={cn(
                    'inline-flex size-6 cursor-pointer items-center justify-center rounded outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/60',
                    fitMode === 'width' ? 'bg-card text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  <MoveHorizontal className="size-3.5" aria-hidden="true" />
                </button>
              </SimpleTooltip>
            </div>
            <button
              type="button"
              onClick={() => goToPage(pageNumber - 1)}
              disabled={pageNumber <= 1 || loading}
              aria-label="Previous page"
              data-testid="pdf-prev"
              className="inline-flex size-7 cursor-pointer items-center justify-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60 disabled:pointer-events-none disabled:opacity-40"
            >
              <ChevronLeft className="size-4" aria-hidden="true" />
            </button>
            <span className="min-w-[92px] text-center text-xs font-medium tabular-nums text-foreground" data-testid="pdf-page-indicator" aria-live="polite">
              {loading ? 'Loading…' : `Page ${pageNumber} of ${numPages}`}
            </span>
            <button
              type="button"
              onClick={() => goToPage(pageNumber + 1)}
              disabled={pageNumber >= numPages || loading}
              aria-label="Next page"
              data-testid="pdf-next"
              className="inline-flex size-7 cursor-pointer items-center justify-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60 disabled:pointer-events-none disabled:opacity-40"
            >
              <ChevronRight className="size-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div ref={scrollRef} className="scrollbar-slim flex h-[56vh] min-h-[300px] max-h-[620px] items-start justify-center overflow-auto bg-muted/40 p-4">
          {loading ? (
            <div className="flex min-h-[280px] flex-col items-center justify-center gap-2.5 text-sm text-muted-foreground">
              <Loader2 className="size-5 animate-spin text-primary" aria-hidden="true" />
              Rendering PDF…
            </div>
          ) : (
            <div className="relative">
              <canvas
                ref={canvasRef}
                data-testid="pdf-canvas"
                aria-label={`${fileName} — page ${pageNumber} of ${numPages}`}
                role="img"
                className="block rounded-sm bg-white shadow-md ring-1 ring-black/5"
              />
              {rendering ? (
                <span className="absolute right-2 top-2 inline-flex items-center gap-1 rounded-md bg-zinc-900/70 px-1.5 py-1 text-[10px] font-medium text-white">
                  <Loader2 className="size-3 animate-spin" aria-hidden="true" />
                  Rendering
                </span>
              ) : null}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
