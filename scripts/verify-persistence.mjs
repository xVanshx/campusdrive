#!/usr/bin/env node
/**
 * npm run verify:persistence [-- --skip-build]
 *
 * Proves CampusDrive is stateless: it registers a user, creates a workspace,
 * uploads a file through the real API, RESTARTS the Next.js server process and
 * then verifies that the session, file list, metadata, usage and downloadable
 * bytes are all still there (from PostgreSQL + object storage).
 */
import { createServerClient } from '@supabase/ssr';
import { startTestStack, TEST_ANON_KEY } from './lib/test-stack.mjs';

const skipBuild = process.argv.includes('--skip-build');
const stack = await startTestStack({ build: !skipBuild, resetDb: true });
let exitCode = 1;

try {
  // --- 1. Register a user through Supabase Auth (cookie jar via @supabase/ssr) ---
  const jar = new Map();
  const supabase = createServerClient(stack.fakeUrl, TEST_ANON_KEY, {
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
  const email = `persist.${Date.now()}@test.local`;
  const { data: signUpData, error: signUpError } = await supabase.auth.signUp({
    email,
    password: 'PersistPass#2026',
    options: { data: { full_name: 'Persistence Tester' } },
  });
  if (signUpError || !signUpData.user) throw new Error(`sign-up failed: ${signUpError?.message}`);

  const cookie = () => Array.from(jar.entries()).map(([name, value]) => `${name}=${value}`).join('; ');
  async function api(path, init = {}) {
    const headers = { Cookie: cookie(), ...(init.headers ?? {}) };
    let body = init.body;
    if (body !== undefined && !(body instanceof FormData)) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(body);
    }
    const response = await fetch(`${stack.appUrl}${path}`, { ...init, headers, body, redirect: 'manual' });
    const json = await response.json().catch(() => null);
    if (!response.ok) throw new Error(`${init.method ?? 'GET'} ${path} → ${response.status}: ${JSON.stringify(json)}`);
    return json?.data ?? json;
  }

  // --- 2. Create a workspace and upload a real PDF ---
  const { tenant } = await api('/api/tenants', { method: 'POST', body: { name: 'Persistence Club', type: 'club' } });
  const pdf = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n', 'latin1');
  const form = new FormData();
  form.set('tenantId', tenant.id);
  form.set('file', new File([pdf], 'survives-redeploy.pdf', { type: 'application/pdf' }));
  const uploaded = await api('/api/files', { method: 'POST', body: form });
  const fileId = uploaded.file.id;
  const sha = uploaded.file.sha256;

  const beforeList = await api(`/api/files?tenantId=${tenant.id}`);
  const beforeUsage = await api(`/api/tenants/${tenant.id}/usage`);
  console.log(`before restart: ${beforeList.items.length} file(s), used ${beforeUsage.usage.usedBytes} bytes, sha256 ${sha.slice(0, 12)}…`);

  // --- 3. Restart the Next.js server process (PostgreSQL + object storage stay up) ---
  console.log('restarting the Next.js server process…');
  await stack.restartApp();
  console.log('server restarted; verifying data with the same session cookies…');

  // --- 4. Everything must still be there ---
  const afterList = await api(`/api/files?tenantId=${tenant.id}`);
  if (afterList.items.length !== 1 || afterList.items[0].id !== fileId || afterList.items[0].sha256 !== sha) {
    throw new Error('File list did not survive the restart.');
  }
  const afterUsage = await api(`/api/tenants/${tenant.id}/usage`);
  if (afterUsage.usage.usedBytes !== pdf.length) {
    throw new Error(`Usage mismatch after restart: ${afterUsage.usage.usedBytes} !== ${pdf.length}`);
  }
  // Downloads redirect (302) to a short-lived signed URL, so request it manually.
  const download = await fetch(`${stack.appUrl}/api/files/${fileId}/download`, { headers: { Cookie: cookie() }, redirect: 'manual' });
  if (download.status !== 302) throw new Error(`Expected a signed-URL redirect, got ${download.status}`);
  const signed = await fetch(download.headers.get('location'));
  const bytes = Buffer.from(await signed.arrayBuffer());
  if (!bytes.equals(pdf)) throw new Error('Downloaded bytes differ after the restart.');

  const afterActivity = await api(`/api/tenants/${tenant.id}/activity?filter=uploads`);
  if (afterActivity.items.length !== 1) throw new Error('Activity log did not survive the restart.');

  console.log(`after restart:  ${afterList.items.length} file(s), used ${afterUsage.usage.usedBytes} bytes, download verified (${bytes.length} bytes), activity preserved`);
  console.log('\nPERSISTENCE VERIFIED — application state lives in PostgreSQL and object storage, not in the server process.');
  exitCode = 0;
} catch (error) {
  console.error('\nPERSISTENCE CHECK FAILED:', error.message);
  exitCode = 1;
} finally {
  await stack.stop();
}

process.exit(exitCode);
