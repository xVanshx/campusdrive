'use client';

import {
  Check,
  ChevronLeft,
  ChevronRight,
  CloudUpload,
  Download,
  Ellipsis,
  Eye,
  FolderOpen,
  History,
  LayoutGrid,
  Link2,
  List,
  Search,
  SearchX,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { useWorkspace } from '@/components/app/workspace-context';
import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { EmptyState } from '@/components/ui/empty-state';
import { Select } from '@/components/ui/select';
import { ErrorCard, Skeleton } from '@/components/ui/skeleton';
import { SimpleTooltip } from '@/components/ui/tooltip';
import { APP_CONFIG } from '@/config/app-config';
import { apiFetch, clientErrorMessage } from '@/lib/client/api';
import type { FileSummary, WorkspaceRole } from '@/lib/client/types';
import { formatBytes, formatDateTime, timeAgo } from '@/lib/format';
import { cn } from '@/lib/utils';
import { FileTypeIcon } from './file-type-icon';
import { PreviewDialog } from './preview-dialog';
import { ShareDialog } from './share-dialog';
import { UploadDialog } from './upload-dialog';
import { VersionsDialog } from './versions-dialog';

type ListResponse = {
  items: FileSummary[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
  role: WorkspaceRole;
};

type DeleteTarget = { kind: 'single'; file: FileSummary } | { kind: 'bulk'; files: FileSummary[] } | null;
type ViewMode = 'grid' | 'list';

const PAGE_SIZE = 12;

const TYPE_OPTIONS = [
  { value: 'all', label: 'All types' },
  { value: 'pdf', label: 'PDF' },
  { value: 'png', label: 'PNG' },
  { value: 'jpg', label: 'JPG' },
  { value: 'docx', label: 'DOCX' },
];

const SORT_OPTIONS = [
  { value: 'date:desc', label: 'Newest first' },
  { value: 'date:asc', label: 'Oldest first' },
  { value: 'name:asc', label: 'Name A–Z' },
  { value: 'name:desc', label: 'Name Z–A' },
  { value: 'size:desc', label: 'Largest first' },
  { value: 'size:asc', label: 'Smallest first' },
];

const TYPE_VALUES = new Set(TYPE_OPTIONS.map((option) => option.value));
const SORT_VALUES = new Set(['date', 'name', 'size']);

// ---------------------------------------------------------------------------
// Small presentational helpers
// ---------------------------------------------------------------------------
function SelectBox({ checked, onChange, label }: { checked: boolean; onChange: () => void; label: string }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      onClick={(event) => {
        event.stopPropagation();
        onChange();
      }}
      className={cn(
        'inline-flex size-[18px] shrink-0 cursor-pointer items-center justify-center rounded-[5px] border outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/60',
        checked ? 'border-primary bg-primary text-primary-foreground' : 'border-input bg-card hover:border-primary/50',
      )}
    >
      {checked ? <Check className="size-3" strokeWidth={3} aria-hidden="true" /> : null}
    </button>
  );
}

function FileMenu({
  file,
  canDelete,
  onPreview,
  onDownload,
  onVersions,
  onShare,
  onDelete,
}: {
  file: FileSummary;
  canDelete: boolean;
  onPreview: () => void;
  onDownload: () => void;
  onVersions: () => void;
  onShare: () => void;
  onDelete: () => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={`Actions for ${file.name}`}
          data-testid={`file-menu-${file.name}`}
          className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60 data-[state=open]:bg-accent data-[state=open]:text-foreground"
        >
          <Ellipsis className="size-4" aria-hidden="true" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        <DropdownMenuItem onSelect={onPreview}>
          <Eye aria-hidden="true" />
          Preview
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={onDownload}>
          <Download aria-hidden="true" />
          Download
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={onVersions}>
          <History aria-hidden="true" />
          Version history
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={onShare}>
          <Link2 aria-hidden="true" />
          Share link
        </DropdownMenuItem>
        {canDelete ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem destructive onSelect={onDelete}>
              <Trash2 aria-hidden="true" />
              Delete file
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function ViewButton({ active, label, onClick, children }: { active: boolean; label: string; onClick: () => void; children: ReactNode }) {
  return (
    <SimpleTooltip label={label}>
      <button
        type="button"
        aria-label={label}
        aria-pressed={active}
        onClick={onClick}
        className={cn(
          'inline-flex size-7 cursor-pointer items-center justify-center rounded-md outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/60',
          active ? 'bg-card text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground',
        )}
      >
        {children}
      </button>
    </SimpleTooltip>
  );
}

// ---------------------------------------------------------------------------
// FileExplorer
// ---------------------------------------------------------------------------
export function FileExplorer({ mode }: { mode: 'all' | 'recent' }) {
  const isRecent = mode === 'recent';
  const { tenant, role, refresh } = useWorkspace();
  const tenantId = tenant?.id ?? '';
  const canDelete = role === 'owner';
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  // ---- URL-driven state (all mode) / fixed state (recent mode) ----
  const rawSearch = isRecent ? '' : searchParams.get('search') ?? '';
  const urlTypeRaw = isRecent ? 'all' : searchParams.get('type') ?? 'all';
  const urlType = TYPE_VALUES.has(urlTypeRaw) ? urlTypeRaw : 'all';
  const urlSortRaw = isRecent ? 'date' : searchParams.get('sort') ?? 'date';
  const urlSort = SORT_VALUES.has(urlSortRaw) ? urlSortRaw : 'date';
  const urlOrderRaw = isRecent ? 'desc' : searchParams.get('order');
  const urlOrder = urlOrderRaw === 'asc' || urlOrderRaw === 'desc' ? urlOrderRaw : urlSort === 'name' ? 'asc' : 'desc';
  const view: ViewMode = isRecent ? 'list' : searchParams.get('view') === 'list' ? 'list' : 'grid';
  const page = isRecent ? 1 : Math.max(1, Number.parseInt(searchParams.get('page') ?? '1', 10) || 1);
  const urlPreview = isRecent ? null : searchParams.get('preview');
  const urlUpload = !isRecent && searchParams.get('upload') === '1';
  const urlFocusSearch = !isRecent && searchParams.get('focus') === 'search';

  const updateParams = useCallback(
    (updates: Record<string, string | null>) => {
      if (!tenantId) return;
      const params = new URLSearchParams(searchParams.toString());
      for (const [key, value] of Object.entries(updates)) {
        if (value === null || value === '') params.delete(key);
        else params.set(key, value);
      }
      params.set('w', tenantId);
      router.replace(`${pathname}?${params.toString()}`, { scroll: false });
    },
    [pathname, router, searchParams, tenantId],
  );

  // ---- Data fetching ----
  const [data, setData] = useState<ListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const query = useMemo(() => {
    if (isRecent) {
      return { search: '', type: 'all', sort: 'date', order: 'desc', page: 1 };
    }
    return { search: rawSearch.trim(), type: urlType, sort: urlSort, order: urlOrder, page };
  }, [isRecent, rawSearch, urlType, urlSort, urlOrder, page]);

  useEffect(() => {
    if (!tenantId) return;
    let active = true;
    setLoading(true);
    setError(null);
    const params = new URLSearchParams({
      tenantId,
      sort: query.sort,
      order: query.order,
      page: String(query.page),
      limit: String(PAGE_SIZE),
    });
    if (query.type !== 'all') params.set('type', query.type);
    if (query.search) params.set('search', query.search);
    apiFetch<ListResponse>(`/api/files?${params.toString()}`)
      .then((response) => {
        if (active) setData(response);
      })
      .catch((caught) => {
        if (active) setError(clientErrorMessage(caught, 'We could not load the files in this workspace.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [tenantId, query, reloadKey]);

  const reload = useCallback(async () => {
    await refresh();
    setReloadKey((value) => value + 1);
  }, [refresh]);

  // ---- Search with debounce ----
  const [searchInput, setSearchInput] = useState(rawSearch);
  const searchInputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    setSearchInput(rawSearch);
  }, [rawSearch]);

  useEffect(() => {
    if (isRecent) return;
    const timer = setTimeout(() => {
      const next = searchInput.trim();
      if (next === rawSearch) return;
      updateParams({ search: next || null, page: null, preview: null });
    }, 350);
    return () => clearTimeout(timer);
  }, [searchInput, rawSearch, isRecent, updateParams]);

  useEffect(() => {
    if (!urlFocusSearch) return;
    searchInputRef.current?.focus();
    updateParams({ focus: null });
  }, [urlFocusSearch, updateParams]);

  // ---- Dialog state ----
  const [previewFileId, setPreviewFileId] = useState<string | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [versionsFileId, setVersionsFileId] = useState<string | null>(null);
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [shareFile, setShareFile] = useState<{ id: string; name: string } | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [pendingFiles, setPendingFiles] = useState<File[] | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [draggingFiles, setDraggingFiles] = useState(false);
  const dragDepth = useRef(0);

  // Reset transient state when switching workspace. Declared BEFORE the deep-link
  // effects below so on first mount the reset runs first and cannot wipe a
  // `?preview=` / `?upload=1` deep link that arrived with the page.
  useEffect(() => {
    setSelectedIds(new Set());
    setData(null);
    setPreviewOpen(false);
    setPreviewFileId(null);
    setShareOpen(false);
    setVersionsOpen(false);
    setDeleteTarget(null);
    setUploadOpen(false);
    setPendingFiles(null);
  }, [tenantId]);

  // Deep links: ?preview=<fileId>, ?upload=1
  useEffect(() => {
    if (isRecent || !urlPreview) return;
    setPreviewFileId(urlPreview);
    setPreviewOpen(true);
  }, [isRecent, urlPreview]);

  useEffect(() => {
    if (isRecent || !urlUpload) return;
    setPendingFiles(null);
    setUploadOpen(true);
    updateParams({ upload: null });
  }, [isRecent, urlUpload, updateParams]);

  // Keep selection limited to files visible on the current page.
  useEffect(() => {
    const visible = new Set((data?.items ?? []).map((file) => file.id));
    setSelectedIds((previous) => {
      const next = new Set([...previous].filter((id) => visible.has(id)));
      return next.size === previous.size ? previous : next;
    });
  }, [data]);

  // ---- Window-level drag & drop → upload dialog ----
  useEffect(() => {
    const hasFiles = (event: DragEvent) => Array.from(event.dataTransfer?.types ?? []).includes('Files');
    const insideDialog = (event: DragEvent) => event.target instanceof Element && Boolean(event.target.closest('[role="dialog"]'));

    const onEnter = (event: DragEvent) => {
      if (!hasFiles(event) || insideDialog(event)) return;
      event.preventDefault();
      dragDepth.current += 1;
      setDraggingFiles(true);
    };
    const onOver = (event: DragEvent) => {
      if (!hasFiles(event) || insideDialog(event)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    };
    const onLeave = (event: DragEvent) => {
      if (!hasFiles(event) || insideDialog(event)) return;
      dragDepth.current = Math.max(0, dragDepth.current - 1);
      if (dragDepth.current === 0) setDraggingFiles(false);
    };
    const onDrop = (event: DragEvent) => {
      if (!hasFiles(event) || insideDialog(event)) return;
      event.preventDefault();
      dragDepth.current = 0;
      setDraggingFiles(false);
      const files = Array.from(event.dataTransfer?.files ?? []);
      if (files.length > 0) {
        setPendingFiles(files);
        setUploadOpen(true);
      }
    };

    window.addEventListener('dragenter', onEnter);
    window.addEventListener('dragover', onOver);
    window.addEventListener('dragleave', onLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragenter', onEnter);
      window.removeEventListener('dragover', onOver);
      window.removeEventListener('dragleave', onLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, []);

  // ---- Actions ----
  const openPreview = useCallback((file: FileSummary) => {
    setPreviewFileId(file.id);
    setPreviewOpen(true);
  }, []);
  const download = useCallback((file: FileSummary) => {
    window.location.assign(`/api/files/${file.id}/download`);
  }, []);
  const openVersions = useCallback((file: FileSummary) => {
    setVersionsFileId(file.id);
    setVersionsOpen(true);
  }, []);
  const openShare = useCallback((file: FileSummary) => {
    setShareFile({ id: file.id, name: file.name });
    setShareOpen(true);
  }, []);
  const askDelete = useCallback((file: FileSummary) => setDeleteTarget({ kind: 'single', file }), []);
  const openUpload = useCallback((files?: File[] | null) => {
    setPendingFiles(files && files.length > 0 ? files : null);
    setUploadOpen(true);
  }, []);

  const toggleSelect = useCallback((id: string) => {
    setSelectedIds((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const items = data?.items ?? [];
  const selectedFiles = useMemo(() => items.filter((file) => selectedIds.has(file.id)), [items, selectedIds]);
  const allSelected = items.length > 0 && selectedFiles.length === items.length;
  const existingNames = useMemo(() => new Set(items.map((file) => file.name.toLowerCase())), [items]);

  const closePreview = (open: boolean) => {
    setPreviewOpen(open);
    if (!open) {
      setPreviewFileId(null);
      if (urlPreview) updateParams({ preview: null });
    }
  };

  const performDelete = async (files: FileSummary[]) => {
    const failures: string[] = [];
    let deleted = 0;
    for (const file of files) {
      try {
        await apiFetch(`/api/files/${file.id}`, { method: 'DELETE' });
        deleted += 1;
      } catch (caught) {
        failures.push(`${file.name}: ${clientErrorMessage(caught, 'delete failed')}`);
      }
    }
    if (deleted > 0) {
      toast.success(files.length === 1 ? `Deleted ${files[0].name}` : `Deleted ${deleted} file${deleted === 1 ? '' : 's'}`);
    }
    setSelectedIds(new Set());
    await reload();
    if (failures.length > 0) {
      throw new Error(failures.length === 1 ? failures[0] : `${failures.length} files could not be deleted. ${failures[0]}`);
    }
  };

  const clearFilters = () => {
    setSearchInput('');
    updateParams({ search: null, type: null, page: null, preview: null });
  };

  const goToPage = (nextPage: number) => {
    updateParams({ page: nextPage <= 1 ? null : String(nextPage) });
    if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  if (!tenant) return null;

  const hasFilters = Boolean(query.search) || (query.type !== 'all' && !isRecent);
  const total = data?.pagination.total ?? 0;
  const totalPages = data?.pagination.totalPages ?? 1;
  const firstIndex = total === 0 ? 0 : (data!.pagination.page - 1) * data!.pagination.limit + 1;
  const lastIndex = Math.min(total, firstIndex + items.length - 1);
  const sortSelectValue = `${urlSort}:${urlOrder}`;

  return (
    <div>
      {draggingFiles && !uploadOpen ? (
        <div className="pointer-events-none fixed inset-0 z-40 flex items-center justify-center bg-background/80 p-6 backdrop-blur-sm" aria-hidden="true">
          <div className="flex flex-col items-center gap-3 rounded-2xl border-2 border-dashed border-primary/50 bg-card px-12 py-10 text-center shadow-2xl">
            <span className="flex size-12 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <CloudUpload className="size-6" />
            </span>
            <p className="text-base font-semibold text-foreground">Drop files to upload</p>
            <p className="text-sm text-muted-foreground">They&apos;ll be added to {tenant.name}</p>
          </div>
        </div>
      ) : null}

      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-[-0.025em] text-foreground">{isRecent ? 'Recent' : 'All files'}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {isRecent ? (
              <>Files updated most recently in {tenant.name}.</>
            ) : loading && !data ? (
              'Loading files…'
            ) : (
              <>
                {total} file{total === 1 ? '' : 's'} · {formatBytes(tenant.usedBytes)} of {formatBytes(tenant.quotaBytes)} used in{' '}
                {tenant.name}
              </>
            )}
          </p>
        </div>
        <Button onClick={() => openUpload()} data-testid="open-upload">
          <Upload aria-hidden="true" />
          Upload files
        </Button>
      </div>

      {!isRecent ? (
        <div className="mt-5 flex flex-col gap-2.5 rounded-xl border border-border bg-card p-3 shadow-xs lg:flex-row lg:items-center">
          <div className="relative min-w-0 flex-1 lg:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <input
              ref={searchInputRef}
              type="search"
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder="Search files by name…"
              aria-label="Search files by name"
              data-testid="file-search"
              className="h-9 w-full rounded-lg border border-input bg-card pl-9 pr-3 text-sm text-foreground shadow-xs outline-none transition-colors placeholder:text-muted-foreground/70 focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/25"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Select
              aria-label="Filter by file type"
              data-testid="type-filter"
              value={urlType}
              className="w-[128px]"
              onChange={(event) => updateParams({ type: event.target.value === 'all' ? null : event.target.value, page: null })}
            >
              {TYPE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
            <Select
              aria-label="Sort files"
              data-testid="sort-select"
              value={sortSelectValue}
              className="w-[156px]"
              onChange={(event) => {
                const [nextSort, nextOrder] = event.target.value.split(':');
                updateParams({
                  sort: nextSort === 'date' ? null : nextSort,
                  order: nextOrder === (nextSort === 'name' ? 'asc' : 'desc') ? null : nextOrder,
                  page: null,
                });
              }}
            >
              {SORT_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
            <span className="mx-1 hidden h-5 w-px bg-border sm:block" aria-hidden="true" />
            <div className="flex items-center rounded-lg border border-border bg-muted/40 p-0.5" role="group" aria-label="Layout">
              <ViewButton active={view === 'grid'} label="Grid view" onClick={() => updateParams({ view: null })}>
                <LayoutGrid className="size-4" aria-hidden="true" />
              </ViewButton>
              <ViewButton active={view === 'list'} label="List view" onClick={() => updateParams({ view: 'list' })}>
                <List className="size-4" aria-hidden="true" />
              </ViewButton>
            </div>
          </div>
        </div>
      ) : null}

      {selectedIds.size > 0 ? (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/20 bg-primary/[0.04] px-3.5 py-2.5">
          <div className="flex items-center gap-2 text-sm text-foreground">
            <Badge variant="default">{selectedIds.size} selected</Badge>
            {!canDelete ? <span className="text-xs text-muted-foreground">Only workspace owners can delete files.</span> : null}
          </div>
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" onClick={() => setSelectedIds(new Set())}>
              <X aria-hidden="true" />
              Clear
            </Button>
            {canDelete ? (
              <Button variant="destructiveOutline" size="sm" onClick={() => setDeleteTarget({ kind: 'bulk', files: selectedFiles })} data-testid="bulk-delete">
                <Trash2 aria-hidden="true" />
                Delete selected
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}

      <div className="mt-5">
        {loading ? (
          view === 'grid' ? (
            <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4" aria-label="Loading files">
              {Array.from({ length: 8 }).map((_, index) => (
                <li key={index} className="rounded-xl border border-border bg-card p-4">
                  <div className="flex items-start gap-3">
                    <Skeleton className="size-10 shrink-0 rounded-xl" />
                    <div className="flex-1 space-y-2 pt-0.5">
                      <Skeleton className="h-3.5 w-4/5" />
                      <Skeleton className="h-3 w-2/5" />
                    </div>
                  </div>
                  <div className="mt-4 flex items-center justify-between border-t border-border/70 pt-3">
                    <Skeleton className="h-3 w-24" />
                    <Skeleton className="h-3 w-14" />
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <div className="overflow-hidden rounded-xl border border-border bg-card" aria-label="Loading files">
              {Array.from({ length: 6 }).map((_, index) => (
                <div key={index} className="flex items-center gap-3 border-b border-border/70 p-4 last:border-b-0">
                  <Skeleton className="size-4 rounded" />
                  <Skeleton className="size-8 rounded-lg" />
                  <div className="flex-1 space-y-2">
                    <Skeleton className="h-3.5 w-2/5" />
                    <Skeleton className="h-3 w-1/4" />
                  </div>
                  <Skeleton className="hidden h-3 w-16 sm:block" />
                  <Skeleton className="hidden h-3 w-20 md:block" />
                </div>
              ))}
            </div>
          )
        ) : error ? (
          <ErrorCard message={error} onRetry={() => setReloadKey((value) => value + 1)} />
        ) : items.length === 0 ? (
          hasFilters ? (
            <EmptyState
              icon={<SearchX aria-hidden="true" />}
              title="No files match your filters"
              description={
                query.search
                  ? `Nothing matched “${query.search}”${query.type !== 'all' ? ` with the ${query.type.toUpperCase()} filter` : ''}. Try a different name or clear the filters.`
                  : `No ${query.type.toUpperCase()} files are in this workspace yet. Clear the filter to see everything.`
              }
              action={
                <Button variant="outline" onClick={clearFilters}>
                  Clear filters
                </Button>
              }
              className="rounded-xl border border-dashed border-border bg-card/50"
            />
          ) : (
            <EmptyState
              icon={<FolderOpen aria-hidden="true" />}
              title={isRecent ? 'Nothing here yet' : 'Your workspace is ready for its first file'}
              description={
                isRecent
                  ? 'Files you upload or update will appear here.'
                  : 'Upload a PDF, PNG, JPG or DOCX. Files stay private to this workspace and every upload is versioned.'
              }
              action={
                <Button onClick={() => openUpload()} data-testid="empty-upload">
                  <Upload aria-hidden="true" />
                  Upload files
                </Button>
              }
              className="rounded-xl border border-dashed border-border bg-card/50"
            />
          )
        ) : view === 'grid' ? (
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4" data-testid="file-grid">
            {items.map((file) => {
              const selected = selectedIds.has(file.id);
              const uploader = file.currentUploaderName || file.uploadedBy.fullName || 'Workspace member';
              return (
                <li key={file.id}>
                  <div
                    data-testid="file-card"
                    className={cn(
                      'group relative flex h-full flex-col rounded-xl border bg-card p-4 shadow-xs transition-[border-color,box-shadow] hover:border-primary/30 hover:shadow-md hover:shadow-zinc-950/[0.04]',
                      selected ? 'border-primary/50 ring-1 ring-primary/20' : 'border-border',
                    )}
                  >
                    <div className="flex items-start gap-2">
                      <button
                        type="button"
                        onClick={() => openPreview(file)}
                        aria-label={`Preview ${file.name}`}
                        className="flex min-w-0 flex-1 items-start gap-3 rounded-lg text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                      >
                        <FileTypeIcon type={file.type} />
                        <span className="min-w-0 flex-1 pt-0.5">
                          <span className="block truncate text-sm font-medium text-foreground" title={file.name}>
                            {file.name}
                          </span>
                          <span className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                            <span>{formatBytes(file.sizeBytes)}</span>
                            {file.versionCount > 1 ? (
                              <Badge variant="neutral" className="px-1.5 py-0 font-normal">
                                v{file.currentVersionNumber} · {file.versionCount} versions
                              </Badge>
                            ) : null}
                          </span>
                        </span>
                      </button>
                      <div className="flex shrink-0 items-center gap-0.5">
                        <SelectBox
                          checked={selected}
                          onChange={() => toggleSelect(file.id)}
                          label={`${selected ? 'Deselect' : 'Select'} ${file.name}`}
                        />
                        <FileMenu
                          file={file}
                          canDelete={canDelete}
                          onPreview={() => openPreview(file)}
                          onDownload={() => download(file)}
                          onVersions={() => openVersions(file)}
                          onShare={() => openShare(file)}
                          onDelete={() => askDelete(file)}
                        />
                      </div>
                    </div>
                    <div className="mt-4 flex items-center justify-between gap-2 border-t border-border/70 pt-3">
                      <span className="inline-flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                        <Avatar name={uploader} size="xs" />
                        <span className="truncate">{uploader}</span>
                      </span>
                      <span className="shrink-0 text-xs text-muted-foreground" title={`Updated ${formatDateTime(file.updatedAt)}`}>
                        {timeAgo(file.updatedAt)}
                      </span>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="overflow-hidden rounded-xl border border-border bg-card shadow-xs" data-testid="file-list">
            {/* Desktop table */}
            <table className="hidden w-full text-left text-sm md:table">
              <thead>
                <tr className="border-b border-border text-xs text-muted-foreground">
                  <th scope="col" className="w-11 py-3 pl-4 pr-1">
                    <SelectBox
                      checked={allSelected}
                      onChange={() => setSelectedIds(allSelected ? new Set() : new Set(items.map((file) => file.id)))}
                      label={allSelected ? 'Deselect all files on this page' : 'Select all files on this page'}
                    />
                  </th>
                  <th scope="col" className="py-3 pr-4 font-medium">File</th>
                  <th scope="col" className="w-24 py-3 pr-4 font-medium">Size</th>
                  <th scope="col" className="w-28 py-3 pr-4 font-medium">Versions</th>
                  <th scope="col" className="w-36 py-3 pr-4 font-medium">Updated</th>
                  <th scope="col" className="w-44 py-3 pr-4 font-medium">Uploaded by</th>
                  <th scope="col" className="w-12 py-3 pr-4"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {items.map((file) => {
                  const selected = selectedIds.has(file.id);
                  const uploader = file.currentUploaderName || file.uploadedBy.fullName || 'Workspace member';
                  return (
                    <tr key={file.id} className={cn('border-b border-border/70 transition-colors last:border-b-0', selected ? 'bg-primary/[0.04]' : 'hover:bg-accent/40')} data-testid="file-row">
                      <td className="py-3 pl-4 pr-1 align-middle">
                        <SelectBox checked={selected} onChange={() => toggleSelect(file.id)} label={`${selected ? 'Deselect' : 'Select'} ${file.name}`} />
                      </td>
                      <td className="py-3 pr-4 align-middle">
                        <button
                          type="button"
                          onClick={() => openPreview(file)}
                          className="flex min-w-0 max-w-[320px] items-center gap-3 rounded-lg text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                          aria-label={`Preview ${file.name}`}
                        >
                          <FileTypeIcon type={file.type} size="sm" />
                          <span className="min-w-0">
                            <span className="block truncate font-medium text-foreground" title={file.name}>
                              {file.name}
                            </span>
                            <span className="block text-xs text-muted-foreground">
                              {file.type === 'pdf' ? 'PDF document' : file.type === 'docx' ? 'Word document' : `${file.type.toUpperCase()} image`}
                            </span>
                          </span>
                        </button>
                      </td>
                      <td className="whitespace-nowrap py-3 pr-4 align-middle text-muted-foreground">{formatBytes(file.sizeBytes)}</td>
                      <td className="whitespace-nowrap py-3 pr-4 align-middle">
                        <span className="text-muted-foreground">
                          v{file.currentVersionNumber}
                          {file.versionCount > 1 ? <span className="text-muted-foreground/70"> · {file.versionCount} versions</span> : null}
                        </span>
                      </td>
                      <td className="whitespace-nowrap py-3 pr-4 align-middle text-muted-foreground" title={formatDateTime(file.updatedAt)}>
                        {timeAgo(file.updatedAt)}
                      </td>
                      <td className="py-3 pr-4 align-middle">
                        <span className="inline-flex min-w-0 items-center gap-2 text-muted-foreground">
                          <Avatar name={uploader} size="xs" />
                          <span className="truncate">{uploader}</span>
                        </span>
                      </td>
                      <td className="py-3 pr-3 align-middle">
                        <FileMenu
                          file={file}
                          canDelete={canDelete}
                          onPreview={() => openPreview(file)}
                          onDownload={() => download(file)}
                          onVersions={() => openVersions(file)}
                          onShare={() => openShare(file)}
                          onDelete={() => askDelete(file)}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            {/* Mobile list */}
            <ul className="divide-y divide-border/70 md:hidden">
              {items.map((file) => {
                const selected = selectedIds.has(file.id);
                const uploader = file.currentUploaderName || file.uploadedBy.fullName || 'Workspace member';
                return (
                  <li key={file.id} className={cn('flex items-start gap-2.5 p-3.5', selected && 'bg-primary/[0.04]')}>
                    <div className="pt-1.5">
                      <SelectBox checked={selected} onChange={() => toggleSelect(file.id)} label={`${selected ? 'Deselect' : 'Select'} ${file.name}`} />
                    </div>
                    <button type="button" onClick={() => openPreview(file)} className="flex min-w-0 flex-1 items-start gap-3 rounded-lg text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/50" aria-label={`Preview ${file.name}`}>
                      <FileTypeIcon type={file.type} size="sm" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-foreground">{file.name}</span>
                        <span className="mt-0.5 block text-xs text-muted-foreground">
                          {formatBytes(file.sizeBytes)} · v{file.currentVersionNumber}
                          {file.versionCount > 1 ? ` · ${file.versionCount} versions` : ''} · {timeAgo(file.updatedAt)}
                        </span>
                        <span className="mt-1 block truncate text-xs text-muted-foreground/80">{uploader}</span>
                      </span>
                    </button>
                    <FileMenu
                      file={file}
                      canDelete={canDelete}
                      onPreview={() => openPreview(file)}
                      onDownload={() => download(file)}
                      onVersions={() => openVersions(file)}
                      onShare={() => openShare(file)}
                      onDelete={() => askDelete(file)}
                    />
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>

      {/* Footer: pagination (All files) or link to all files (Recent) */}
      {!loading && !error && items.length > 0 ? (
        isRecent ? (
          total > items.length ? (
            <div className="mt-5 flex items-center justify-between gap-3 text-sm text-muted-foreground">
              <span>
                Showing the {items.length} most recently updated of {total} files.
              </span>
              <Button variant="outline" size="sm" onClick={() => router.push(`/app/files?w=${tenantId}`)}>
                View all files
              </Button>
            </div>
          ) : null
        ) : (
          <div className="mt-5 flex flex-col-reverse items-center justify-between gap-3 sm:flex-row">
            <p className="text-sm text-muted-foreground">
              Showing <span className="font-medium text-foreground">{firstIndex}–{lastIndex}</span> of{' '}
              <span className="font-medium text-foreground">{total}</span> files
            </p>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={() => goToPage(page - 1)} disabled={page <= 1 || loading} aria-label="Previous page">
                <ChevronLeft aria-hidden="true" />
                Previous
              </Button>
              <span className="px-1 text-xs text-muted-foreground">
                Page {Math.min(page, totalPages)} of {totalPages}
              </span>
              <Button variant="outline" size="sm" onClick={() => goToPage(page + 1)} disabled={page >= totalPages || loading} aria-label="Next page">
                Next
                <ChevronRight aria-hidden="true" />
              </Button>
            </div>
          </div>
        )
      ) : null}

      {/* Dialogs */}
      <PreviewDialog fileId={previewFileId} open={previewOpen} onOpenChange={closePreview} />
      <VersionsDialog
        fileId={versionsFileId}
        open={versionsOpen}
        onOpenChange={setVersionsOpen}
        onChanged={reload}
      />
      <ShareDialog file={shareFile} open={shareOpen} onOpenChange={setShareOpen} />
      <UploadDialog
        open={uploadOpen}
        onOpenChange={(open) => {
          setUploadOpen(open);
          if (!open) setPendingFiles(null);
        }}
        tenantId={tenant.id}
        tenantName={tenant.name}
        usage={{ usedBytes: tenant.usedBytes, quotaBytes: tenant.quotaBytes, remainingBytes: tenant.remainingBytes }}
        existingNames={existingNames}
        initialFiles={pendingFiles}
        onUploaded={async () => {
          await reload();
        }}
      />
      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        destructive
        title={
          deleteTarget?.kind === 'single'
            ? `Delete ${deleteTarget.file.name}?`
            : deleteTarget?.kind === 'bulk'
              ? `Delete ${deleteTarget.files.length} file${deleteTarget.files.length === 1 ? '' : 's'}?`
              : 'Delete files?'
        }
        description={
          deleteTarget?.kind === 'bulk'
            ? 'This permanently removes the selected files, all of their versions and any active share links. Their storage is freed immediately.'
            : 'This permanently removes the file, all of its versions and any active share links. Its storage is freed immediately.'
        }
        confirmLabel={deleteTarget?.kind === 'bulk' ? `Delete ${deleteTarget.files.length} file${deleteTarget.files.length === 1 ? '' : 's'}` : 'Delete file'}
        pendingLabel="Deleting…"
        onConfirm={async () => {
          if (!deleteTarget) return;
          await performDelete(deleteTarget.kind === 'single' ? [deleteTarget.file] : deleteTarget.files);
        }}
      />
    </div>
  );
}
