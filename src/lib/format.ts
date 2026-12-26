/**
 * Pure formatting helpers shared by server and client code.
 */
const BYTE_UNITS = ['B', 'KB', 'MB', 'GB', 'TB'] as const;

/**
 * Human-readable byte size using binary units (1 KB = 1024 B).
 * Examples: 8388608 -> "8 MB", 5242880 -> "5 MB", 15728640 -> "15 MB".
 */
export function formatBytes(bytes: number, options: { maxFractionDigits?: number } = {}): string {
  if (!Number.isFinite(bytes)) return '—';
  const sign = bytes < 0 ? '-' : '';
  const abs = Math.abs(bytes);
  if (abs < 1024) return `${sign}${Math.round(abs)} B`;

  let value = abs;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < BYTE_UNITS.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  const defaultDigits = unitIndex >= 2 ? 2 : 1;
  const digits = options.maxFractionDigits ?? defaultDigits;
  const rounded = Number(value.toFixed(digits));
  return `${sign}${rounded} ${BYTE_UNITS[unitIndex]}`;
}

/** 8388608 -> "8 MB" (no decimal when the value is a whole number). */
export function formatBytesCompact(bytes: number): string {
  if (!Number.isFinite(bytes)) return '—';
  const abs = Math.abs(bytes);
  if (abs < 1024) return `${Math.round(abs)} B`;
  const mb = abs / (1024 * 1024);
  if (mb >= 1) {
    const rounded = Math.round(mb * 100) / 100;
    return `${rounded} MB`;
  }
  const kb = Math.round((abs / 1024) * 10) / 10;
  return `${kb} KB`;
}

export function bytesToMb(bytes: number, digits = 2): number {
  return Number((bytes / (1024 * 1024)).toFixed(digits));
}

/** Percentage (0-100) rounded to two decimals. */
export function usagePercent(usedBytes: number, quotaBytes: number): number {
  if (!Number.isFinite(usedBytes) || !Number.isFinite(quotaBytes) || quotaBytes <= 0) return 0;
  return Math.round(Math.min(100, Math.max(0, (usedBytes / quotaBytes) * 100)) * 100) / 100;
}

export function formatPercent(value: number, digits = 1): string {
  if (!Number.isFinite(value)) return '—';
  const rounded = Number(value.toFixed(digits));
  return `${rounded}%`;
}

const DATE_LOCALE = 'en-US';

export function formatDate(input: string | Date, options: Intl.DateTimeFormatOptions = {}): string {
  const date = typeof input === 'string' ? new Date(input) : input;
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat(DATE_LOCALE, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    ...options,
  }).format(date);
}

export function formatDateTime(input: string | Date): string {
  const date = typeof input === 'string' ? new Date(input) : input;
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat(DATE_LOCALE, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);
}

export function formatTime(input: string | Date): string {
  const date = typeof input === 'string' ? new Date(input) : input;
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat(DATE_LOCALE, { hour: 'numeric', minute: '2-digit' }).format(date);
}

/** Short relative time such as "just now", "5 min ago", "3 hr ago", "2 days ago". */
export function timeAgo(input: string | Date): string {
  const date = typeof input === 'string' ? new Date(input) : input;
  if (Number.isNaN(date.getTime())) return '—';
  const seconds = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));
  if (seconds < 45) return 'just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${Math.max(1, minutes)} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hr ago`;
  const days = Math.floor(hours / 24);
  if (days === 1) return 'yesterday';
  if (days < 7) return `${days} days ago`;
  const weeks = Math.floor(days / 7);
  if (weeks < 5) return `${weeks} week${weeks === 1 ? '' : 's'} ago`;
  return formatDate(date);
}

/** mm:ss countdown for share links. */
export function formatCountdown(msRemaining: number): string {
  const totalSeconds = Math.max(0, Math.floor(msRemaining / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

export function pluralize(count: number, singular: string, plural = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

export function initials(name: string | null | undefined, fallback = '?'): string {
  const trimmed = (name ?? '').trim();
  if (!trimmed) return fallback.toUpperCase();
  const parts = trimmed.split(/\s+/).filter(Boolean);
  const first = parts[0]?.[0] ?? '';
  const second = parts.length > 1 ? parts[parts.length - 1]?.[0] ?? '' : '';
  return (first + second).toUpperCase() || fallback.toUpperCase();
}

/** Escape a user-provided search term for a SQL LIKE/ILIKE pattern (escape char `\`). */
export function escapeLike(term: string): string {
  return term.replace(/[\\%_]/g, (match) => `\\${match}`);
}

/** Shorten a SHA-256 hash for display. */
export function shortHash(hash: string, length = 12): string {
  if (hash.length <= length) return hash;
  return `${hash.slice(0, length)}…`;
}
