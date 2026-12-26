import { randomUUID } from 'node:crypto';
import { createServerClient } from '@supabase/ssr';
import pg from 'pg';
import { expect } from 'vitest';
import { FIXTURE_MIME, makeDocx, makeFile, makeJpg, makePdf, makePng, type FixtureExt } from './fixtures';

export const BASE_URL = process.env.TEST_BASE_URL || 'http://localhost:3100';
export const FAKE_URL = process.env.FAKE_URL || 'http://127.0.0.1:54321';
export const TEST_DB_URL = process.env.TEST_DB_URL || 'postgresql://postgres@127.0.0.1:55432/campusdrive_test';
export const ANON_KEY = process.env.FAKE_ANON_KEY || 'test-anon-key';
export const SERVICE_KEY = process.env.FAKE_SERVICE_KEY || 'test-service-key';

export { makeDocx, makeFile, makeJpg, makePdf, makePng, FIXTURE_MIME };
export type { FixtureExt };

export type Session = {
  userId: string;
  email: string;
  password: string;
  fullName: string;
  cookie: string;
  jar: Map<string, string>;
};

function newAuthClient() {
  const jar = new Map<string, string>();
  const supabase = createServerClient(FAKE_URL, ANON_KEY, {
    cookies: {
      getAll: () => Array.from(jar, ([name, value]) => ({ name, value })),
      setAll: (list) => {
        for (const { name, value } of list) {
          if (value) jar.set(name, value);
          else jar.delete(name);
        }
      },
    },
  });
  const cookie = () => Array.from(jar, ([name, value]) => `${name}=${value}`).join('; ');
  return { supabase, jar, cookie };
}

export async function registerUser(fullName = 'Test User'): Promise<Session> {
  const email = `u-${randomUUID().slice(0, 12)}@test.local`;
  const password = 'Password123!';
  const client = newAuthClient();
  const { data, error } = await client.supabase.auth.signUp({
    email,
    password,
    options: { data: { full_name: fullName } },
  });
  if (error || !data.user) {
    throw new Error(`signUp failed: ${error?.message ?? 'no user returned'}`);
  }
  return { userId: data.user.id, email, password, fullName, cookie: client.cookie(), jar: client.jar };
}

export async function loginUser(email: string, password: string): Promise<Session> {
  const client = newAuthClient();
  const { data, error } = await client.supabase.auth.signInWithPassword({ email, password });
  if (error || !data.user) {
    throw new Error(`signIn failed: ${error?.message ?? 'no user returned'}`);
  }
  return {
    userId: data.user.id,
    email,
    password,
    fullName: String(data.user.user_metadata?.full_name ?? ''),
    cookie: client.cookie(),
    jar: client.jar,
  };
}

export async function logoutSession(session: Session): Promise<void> {
  const parts = [...session.jar.entries()]
    .filter(([name]) => name.endsWith('-auth-token') || /-auth-token\.\d+$/.test(name))
    .sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }))
    .map(([, value]) => value)
    .join('');
  let accessToken: string | null = null;
  try {
    const raw = parts.startsWith('base64-') ? Buffer.from(parts.slice('base64-'.length), 'base64url').toString('utf8') : parts;
    accessToken = JSON.parse(raw).access_token ?? null;
  } catch {
    accessToken = null;
  }
  if (!accessToken) throw new Error('Could not extract an access token from the session cookie jar');
  const response = await fetch(`${FAKE_URL}/auth/v1/logout`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}`, apikey: ANON_KEY },
  });
  expect(response.status).toBe(204);
}

export type ApiResult = {
  status: number;
  headers: Headers;
  text: string;
  json: any;
  data: any;
  error: any;
};

export async function api(
  sessionOrCookie: Session | string | null | undefined,
  path: string,
  options: { method?: string; body?: unknown; form?: FormData; headers?: Record<string, string>; redirect?: RequestRedirect } = {},
): Promise<ApiResult> {
  const cookie =
    typeof sessionOrCookie === 'string' || sessionOrCookie === null || sessionOrCookie === undefined
      ? sessionOrCookie
      : sessionOrCookie.cookie;
  const headers: Record<string, string> = { ...(options.headers ?? {}) };
  if (cookie) headers.Cookie = cookie;
  let body: BodyInit | undefined;
  if (options.form) {
    body = options.form;
  } else if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(options.body);
  }
  const response = await fetch(`${BASE_URL}${path}`, {
    method: options.method ?? 'GET',
    headers,
    body,
    redirect: options.redirect ?? 'manual',
  });
  const text = await response.text();
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: response.status, headers: response.headers, text, json, data: json?.data, error: json?.error };
}

export function guessMime(name: string): string {
  const ext = name.slice(name.lastIndexOf('.') + 1).toLowerCase();
  return FIXTURE_MIME[ext as FixtureExt] ?? 'application/octet-stream';
}

// ---------------------------------------------------------------------------
// Domain helpers
// ---------------------------------------------------------------------------
export async function createWorkspace(
  session: Session,
  overrides: { name?: string; type?: 'club' | 'department' | 'society' | 'other' } = {},
) {
  const response = await api(session, '/api/tenants', {
    method: 'POST',
    body: { name: overrides.name ?? `Workspace ${randomUUID().slice(0, 6)}`, type: overrides.type ?? 'club' },
  });
  expect(response.status, JSON.stringify(response.json)).toBe(201);
  return response.data.tenant;
}

export async function createInvite(
  session: Session,
  tenantId: string,
  options: { maxUses?: number; expiresInHours?: number } = {},
) {
  const response = await api(session, `/api/tenants/${tenantId}/invites`, {
    method: 'POST',
    body: { maxUses: options.maxUses ?? 1, expiresInHours: options.expiresInHours ?? 24 },
  });
  return response;
}

export async function joinWithInvite(session: Session, code: string) {
  return api(session, '/api/tenants/join', { method: 'POST', body: { code } });
}

/** Create a workspace for a fresh owner plus a non-owner member. */
export async function setupWorkspaceWithMember() {
  const owner = await registerUser('Owner User');
  const tenant = await createWorkspace(owner, { name: `Club ${randomUUID().slice(0, 6)}` });
  const invite = await createInvite(owner, tenant.id, { maxUses: 1 });
  expect(invite.status, JSON.stringify(invite.json)).toBe(201);
  const member = await registerUser('Member User');
  const joined = await joinWithInvite(member, invite.data.code);
  expect(joined.status, JSON.stringify(joined.json)).toBe(200);
  return { owner, member, tenant, invite: invite.data.invite };
}

export async function uploadFile(
  session: Session,
  tenantId: string,
  name: string,
  bytes: Uint8Array,
  mime?: string,
): Promise<ApiResult> {
  const form = new FormData();
  form.set('tenantId', tenantId);
  form.set('file', new File([bytes as unknown as BlobPart], name, { type: mime ?? guessMime(name) }));
  return api(session, '/api/files', { method: 'POST', form });
}

/** Two-step direct-to-storage upload (used by the browser for files > 3.5 MB). */
export async function directUpload(
  session: Session,
  tenantId: string,
  name: string,
  bytes: Uint8Array,
  mime?: string,
) {
  const contentType = mime ?? guessMime(name);
  const initiate = await api(session, '/api/files/upload-url', {
    method: 'POST',
    body: { tenantId, fileName: name, sizeBytes: bytes.length, mimeType: contentType },
  });
  if (initiate.status !== 201) {
    return { initiate, put: null, finalize: null };
  }
  const put = await fetch(initiate.data.uploadUrl, {
    method: 'PUT',
    headers: {
      apikey: ANON_KEY,
      Authorization: `Bearer ${ANON_KEY}`,
      'Content-Type': contentType,
      'x-upsert': 'false',
    },
    body: bytes as unknown as BodyInit,
  });
  const finalize = await api(session, '/api/files', {
    method: 'POST',
    body: { tenantId, fileName: name, uploadId: initiate.data.uploadId },
  });
  return { initiate, put, finalize };
}

export async function getUsage(session: Session, tenantId: string) {
  const response = await api(session, `/api/tenants/${tenantId}/usage`);
  expect(response.status, JSON.stringify(response.json)).toBe(200);
  return response.data.usage as {
    usedBytes: number;
    quotaBytes: number;
    remainingBytes: number;
    usagePercent: number;
    objectCount: number;
    fileCount: number;
    versionCount: number;
  };
}

export async function listFiles(session: Session, tenantId: string, query: Record<string, string | number> = {}) {
  const params = new URLSearchParams({ tenantId: String(tenantId) });
  for (const [key, value] of Object.entries(query)) params.set(key, String(value));
  return api(session, `/api/files?${params.toString()}`);
}

export async function listAllFiles(session: Session, tenantId: string) {
  const response = await listFiles(session, tenantId, { limit: 48 });
  expect(response.status, JSON.stringify(response.json)).toBe(200);
  return response.data.items as any[];
}

/** Follow the download redirect and return the final bytes. */
export async function downloadFile(session: Session, fileId: string, version?: number) {
  const query = version !== undefined ? `?version=${version}` : '';
  const redirect = await api(session, `/api/files/${fileId}/download${query}`);
  if (redirect.status !== 302) {
    return { redirect, finalStatus: 0, bytes: null as Buffer | null, location: null as string | null, contentDisposition: null as string | null };
  }
  const location = redirect.headers.get('location') as string;
  const final = await fetch(location);
  const bytes = Buffer.from(await final.arrayBuffer());
  return {
    redirect,
    finalStatus: final.status,
    bytes,
    location,
    contentDisposition: final.headers.get('content-disposition'),
  };
}

// ---------------------------------------------------------------------------
// Fake Supabase helpers + direct test DB access
// ---------------------------------------------------------------------------
export async function fakeReset(): Promise<void> {
  const response = await fetch(`${FAKE_URL}/__test__/reset`, { method: 'POST' });
  expect(response.status).toBe(200);
}

export async function fakeObjects(): Promise<{ bucket: string; path: string; sizeBytes: number; mimeType: string; sha256: string }[]> {
  const response = await fetch(`${FAKE_URL}/__test__/storage/objects`);
  const json = (await response.json()) as { objects: any[] };
  return json.objects;
}

export async function fakeEmails(): Promise<{ to: string; type: string; actionLink: string; redirectTo: string }[]> {
  const response = await fetch(`${FAKE_URL}/__test__/emails`);
  const json = (await response.json()) as { emails: any[] };
  return json.emails;
}

export function createDbPool(): pg.Pool {
  return new pg.Pool({ connectionString: TEST_DB_URL, max: 3 });
}

export function errorMessage(response: ApiResult): string {
  return response.error?.message ?? response.text.slice(0, 200);
}
