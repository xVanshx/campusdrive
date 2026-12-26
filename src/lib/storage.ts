/**
 * Server-only Supabase Storage REST client.
 *
 * The private bucket is only ever touched with the service-role key from the
 * server. Browsers either receive short-lived signed download URLs or a
 * one-time signed upload URL scoped to a single generated object path.
 */
import { APP_CONFIG } from '@/config/app-config';

export class StorageError extends Error {
  readonly status: number;
  constructor(message: string, status = 0) {
    super(message);
    this.name = 'StorageError';
    this.status = status;
  }
}

type StorageConfig = {
  supabaseUrl: string;
  storageUrl: string;
  serviceKey: string;
  bucket: string;
};

function getStorageConfig(): StorageConfig {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceKey) {
    throw new StorageError('Supabase Storage is not configured (NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY).');
  }
  const base = supabaseUrl.replace(/\/+$/, '');
  return {
    supabaseUrl: base,
    storageUrl: `${base}/storage/v1`,
    serviceKey,
    bucket: process.env.SUPABASE_STORAGE_BUCKET || APP_CONFIG.storageBucket,
  };
}

export function getStorageBucket(): string {
  return getStorageConfig().bucket;
}

function serviceHeaders(extra: Record<string, string> = {}): Record<string, string> {
  const { serviceKey } = getStorageConfig();
  return {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
    ...extra,
  };
}

function encodeObjectPath(bucket: string, objectPath: string): string {
  return `${encodeURIComponent(bucket)}/${objectPath.split('/').map(encodeURIComponent).join('/')}`;
}

/** Turn a Storage API relative URL into an absolute URL. */
function resolveStorageUrl(storageUrl: string, raw: string): string {
  if (/^https?:\/\//i.test(raw)) return raw;
  if (raw.startsWith('/storage/v1/')) return `${new URL(storageUrl).origin}${raw}`;
  if (raw.startsWith('/')) return `${storageUrl}${raw}`;
  return `${storageUrl}/${raw}`;
}

async function safeErrorDetail(response: Response): Promise<string> {
  try {
    const text = await response.text();
    return text.slice(0, 300);
  } catch {
    return '';
  }
}

/** Upload bytes to a private bucket (service role). */
export async function uploadObject(bucket: string, objectPath: string, bytes: Uint8Array, contentType: string): Promise<void> {
  const { storageUrl } = getStorageConfig();
  let response: Response;
  try {
    response = await fetch(`${storageUrl}/object/${encodeObjectPath(bucket, objectPath)}`, {
      method: 'POST',
      headers: serviceHeaders({
        'Content-Type': contentType,
        'x-upsert': 'false',
        'cache-control': '3600',
      }),
      body: bytes as unknown as BodyInit,
      cache: 'no-store',
    });
  } catch (error) {
    throw new StorageError(`Storage upload failed: ${error instanceof Error ? error.message : 'network error'}`);
  }
  if (!response.ok) {
    const detail = await safeErrorDetail(response);
    console.error(`[storage] upload failed (${response.status}): ${detail}`);
    throw new StorageError('Storage upload failed', response.status);
  }
  await response.body?.cancel().catch(() => {});
}

/**
 * Create a short-lived signed download URL for a private object.
 * The bucket never becomes public.
 */
export async function createSignedDownloadUrl(
  bucket: string,
  objectPath: string,
  expiresInSeconds: number = APP_CONFIG.signedUrlTtlSeconds,
  downloadName?: string,
): Promise<string> {
  const { storageUrl } = getStorageConfig();
  let response: Response;
  try {
    response = await fetch(`${storageUrl}/object/sign/${encodeObjectPath(bucket, objectPath)}`, {
      method: 'POST',
      headers: serviceHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ expiresIn: expiresInSeconds }),
      cache: 'no-store',
    });
  } catch (error) {
    throw new StorageError(`Could not sign download URL: ${error instanceof Error ? error.message : 'network error'}`);
  }
  if (!response.ok) {
    const detail = await safeErrorDetail(response);
    console.error(`[storage] sign failed (${response.status}): ${detail}`);
    throw new StorageError('Could not sign download URL', response.status);
  }
  const payload = (await response.json()) as { signedURL?: string; signedUrl?: string; url?: string };
  const raw = payload.signedURL ?? payload.signedUrl ?? payload.url;
  if (!raw) {
    throw new StorageError('Storage sign response did not include a URL');
  }
  let url = resolveStorageUrl(storageUrl, raw);
  if (downloadName) {
    url += `${url.includes('?') ? '&' : '?'}download=${encodeURIComponent(downloadName)}`;
  }
  return url;
}

/**
 * Create a one-time signed upload URL for a specific, server-generated path.
 * The returned URL lets the browser upload directly to Storage without ever
 * seeing the service-role key — required because Vercel Hobby functions reject
 * request bodies above 4.5 MB.
 */
export async function createSignedUploadUrl(
  bucket: string,
  objectPath: string,
): Promise<{ uploadUrl: string; token: string | null }> {
  const { storageUrl } = getStorageConfig();
  let response: Response;
  try {
    response = await fetch(`${storageUrl}/object/upload/sign/${encodeObjectPath(bucket, objectPath)}`, {
      method: 'POST',
      headers: serviceHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({}),
      cache: 'no-store',
    });
  } catch (error) {
    throw new StorageError(`Could not create signed upload URL: ${error instanceof Error ? error.message : 'network error'}`);
  }
  if (!response.ok) {
    const detail = await safeErrorDetail(response);
    console.error(`[storage] signed upload URL failed (${response.status}): ${detail}`);
    throw new StorageError('Could not create signed upload URL', response.status);
  }
  const payload = (await response.json()) as { url?: string; signedURL?: string; signedUrl?: string };
  const raw = payload.url ?? payload.signedURL ?? payload.signedUrl;
  if (!raw) {
    throw new StorageError('Storage signed-upload response did not include a URL');
  }
  const uploadUrl = resolveStorageUrl(storageUrl, raw);
  let token: string | null = null;
  try {
    token = new URL(uploadUrl).searchParams.get('token');
  } catch {
    token = null;
  }
  return { uploadUrl, token };
}

/**
 * Download a private object's bytes with the service key (used to validate a
 * file that was uploaded directly to Storage before it is finalized).
 */
export async function downloadObject(bucket: string, objectPath: string): Promise<Uint8Array> {
  const { storageUrl } = getStorageConfig();
  let response: Response;
  try {
    response = await fetch(`${storageUrl}/object/authenticated/${encodeObjectPath(bucket, objectPath)}`, {
      method: 'GET',
      headers: serviceHeaders(),
      cache: 'no-store',
    });
  } catch (error) {
    throw new StorageError(`Storage download failed: ${error instanceof Error ? error.message : 'network error'}`);
  }
  if (!response.ok) {
    const detail = await safeErrorDetail(response);
    throw new StorageError(`Storage object could not be read (${response.status}): ${detail}`, response.status);
  }
  const buffer = await response.arrayBuffer();
  return new Uint8Array(buffer);
}

export type StoredObjectRef = { bucket: string; path: string };

/** Permanently delete one or more objects (grouped per bucket). */
export async function deleteObjects(objects: StoredObjectRef[]): Promise<void> {
  if (objects.length === 0) return;
  const { storageUrl } = getStorageConfig();
  const byBucket = new Map<string, string[]>();
  for (const object of objects) {
    const list = byBucket.get(object.bucket) ?? [];
    list.push(object.path);
    byBucket.set(object.bucket, list);
  }
  for (const [bucket, prefixes] of byBucket) {
    let response: Response;
    try {
      response = await fetch(`${storageUrl}/object/${encodeURIComponent(bucket)}`, {
        method: 'DELETE',
        headers: serviceHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ prefixes }),
        cache: 'no-store',
      });
    } catch (error) {
      throw new StorageError(`Storage delete failed: ${error instanceof Error ? error.message : 'network error'}`);
    }
    if (!response.ok) {
      const detail = await safeErrorDetail(response);
      console.error(`[storage] delete failed (${response.status}): ${detail}`);
      throw new StorageError('Storage delete failed', response.status);
    }
    await response.body?.cancel().catch(() => {});
  }
}

/**
 * Best-effort cleanup used after a database transaction has committed: the
 * database is authoritative, so a failed physical delete only leaves an
 * unreferenced blob (never a broken file record).
 */
export async function deleteObjectsBestEffort(objects: StoredObjectRef[]): Promise<void> {
  if (objects.length === 0) return;
  try {
    await deleteObjects(objects);
  } catch (error) {
    console.error('[storage] orphan cleanup failed:', error instanceof Error ? error.message : error);
  }
}
