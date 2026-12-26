import { createServerClient } from '@supabase/ssr';
import type { BrowserContext } from '@playwright/test';
import { makeFile, type FixtureExt } from '../support/fixtures';

export const BASE_URL = process.env.TEST_BASE_URL || 'http://localhost:3100';
export const FAKE_URL = process.env.FAKE_URL || 'http://127.0.0.1:54321';
const ANON_KEY = 'test-anon-key';

export type ApiSession = {
  userId: string;
  email: string;
  password: string;
  fullName: string;
  jar: Map<string, string>;
};

function cookieHeader(session: ApiSession): string {
  return [...session.jar.entries()].map(([name, value]) => `${name}=${value}`).join('; ');
}

/** Register a user through the real (emulated) Supabase Auth API using @supabase/ssr. */
export async function apiRegister(fullName = 'Test User'): Promise<ApiSession> {
  const email = `ui-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@test.local`;
  const password = 'CampusDrive#2026';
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
  const { data, error } = await supabase.auth.signUp({ email, password, options: { data: { full_name: fullName } } });
  if (error || !data.user) throw new Error(`apiRegister failed: ${error?.message ?? 'no user'}`);
  return { userId: data.user.id, email, password, fullName, jar };
}

export async function apiCall<T = any>(
  session: ApiSession,
  path: string,
  options: { method?: string; body?: unknown } = {},
): Promise<T> {
  const headers: Record<string, string> = { Cookie: cookieHeader(session) };
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch(`${BASE_URL}${path}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    redirect: 'manual',
  });
  const json = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(`API ${options.method ?? 'GET'} ${path} failed (${response.status}): ${JSON.stringify(json)}`);
  }
  return (json as { data: T }).data;
}

export async function createWorkspace(session: ApiSession, name = 'UI Test Club', type: 'club' | 'department' | 'society' | 'other' = 'club') {
  return (await apiCall<{ tenant: any }>(session, '/api/tenants', { method: 'POST', body: { name, type } })).tenant;
}

export async function createInvite(session: ApiSession, tenantId: string, maxUses = 1) {
  return apiCall<{ invite: any; code: string }>(session, `/api/tenants/${tenantId}/invites`, {
    method: 'POST',
    body: { maxUses, expiresInHours: 24 },
  });
}

export async function joinWorkspace(session: ApiSession, code: string) {
  return (await apiCall<{ tenant: any }>(session, '/api/tenants/join', { method: 'POST', body: { code } })).tenant;
}

export async function uploadViaApi(
  session: ApiSession,
  tenantId: string,
  name: string,
  ext: FixtureExt,
  size?: number,
  seed?: string,
) {
  const file = makeFile(ext, size, seed ?? name);
  const form = new FormData();
  form.set('tenantId', tenantId);
  form.set('file', new File([file.bytes as unknown as BlobPart], name, { type: file.mime }));
  const response = await fetch(`${BASE_URL}/api/files`, {
    method: 'POST',
    headers: { Cookie: cookieHeader(session) },
    body: form,
  });
  const json = await response.json().catch(() => null);
  if (!response.ok) throw new Error(`uploadViaApi failed (${response.status}): ${JSON.stringify(json)}`);
  return (json as { data: any }).data;
}

/** Inject the API session cookies into a Playwright browser context. */
export async function addSession(context: BrowserContext, session: ApiSession): Promise<void> {
  await context.addCookies(
    [...session.jar.entries()].map(([name, value]) => ({
      name,
      value,
      url: BASE_URL,
    })),
  );
}

/** FilePayload for page.setInputFiles, built from the shared fixtures. */
export function filePayload(ext: FixtureExt, name: string, size?: number, seed?: string, pages = 1) {
  const file = makeFile(ext, size, seed ?? name, pages);
  return { name, mimeType: file.mime, buffer: Buffer.from(file.bytes) };
}

export async function fetchRecoveryLink(email: string): Promise<string> {
  const response = await fetch(`${FAKE_URL}/__test__/emails`);
  const json = (await response.json()) as { emails: { to: string; type: string; actionLink: string }[] };
  const mail = json.emails.filter((item) => item.to === email && item.type === 'recovery').at(-1);
  if (!mail) throw new Error(`No recovery email found for ${email}`);
  return mail.actionLink;
}
