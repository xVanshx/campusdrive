/**
 * Session-scoped (sessionStorage) cache of share URLs created by this browser.
 *
 * Security model: the server stores only SHA-256 hashes of share tokens, so a
 * plaintext link cannot be recovered after creation. For convenience the
 * browser remembers links it created for the current tab session; anything
 * else requires generating a fresh link.
 */
const STORAGE_KEY = 'campusdrive.share-links';

export type CachedShareLink = {
  url: string;
  expiresAt: string;
  fileName: string;
};

type CacheMap = Record<string, CachedShareLink>;

function readMap(): CacheMap {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as CacheMap;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeMap(map: CacheMap): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Storage may be unavailable (private mode/quota); copying still works in the dialog.
  }
}

/** Snapshot of every share URL remembered in this browser session. */
export function readShareCache(): Record<string, CachedShareLink> {
  return readMap();
}

export function rememberShareLink(id: string, link: CachedShareLink): void {
  const map = readMap();
  map[id] = link;
  writeMap(map);
}

export function getRememberedShareLink(id: string): CachedShareLink | null {
  return readMap()[id] ?? null;
}

export function forgetShareLink(id: string): void {
  const map = readMap();
  if (id in map) {
    delete map[id];
    writeMap(map);
  }
}
