/** Only allow same-origin relative redirect targets such as "/app/files". */
export function safeNextPath(next: string | null | undefined, fallback = '/app'): string {
  if (!next) return fallback;
  if (!next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) return fallback;
  return next;
}
