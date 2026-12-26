import { describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import {
  ANON_KEY,
  BASE_URL,
  FAKE_URL,
  api,
  fakeReset,
  loginUser,
  logoutSession,
  registerUser,
} from '../support/api-helpers';

const id = randomUUID();

describe('GET /health', () => {
  it('is public and returns roll number, problem 3 and the real deployed commit', async () => {
    // No cookies, no auth headers — /health must be publicly accessible.
    const response = await fetch(`${BASE_URL}/health`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('application/json');
    const body = await response.json();
    expect(body.roll_no).toBe(process.env.EXPECTED_ROLL_NO);
    expect(body.roll_no).not.toBe('YOUR_ROLL_NUMBER');
    expect(body.problem).toBe(3);
    expect(body.commit).toBe(process.env.EXPECTED_COMMIT);
    expect(body.commit).toMatch(/^[0-9a-f]{7,40}$|^api-e2e-commit-/);
    expect(body.status).toBe('ok');
    expect(body.dependencies.database).toBe('ok');
  });

  it('does not leak secrets or credentials', async () => {
    const text = await (await fetch(`${BASE_URL}/health`)).text();
    expect(text).not.toContain(process.env.SUPABASE_SERVICE_ROLE_KEY ?? 'test-service-key');
    expect(text).not.toContain('postgresql://');
    expect(text).not.toContain('password');
  });
});

describe('authentication requirements', () => {
  it('rejects every protected endpoint without a session (401)', async () => {
    const fileId = randomUUID();
    const tenantId = randomUUID();
    const emptyForm = new FormData();
    const cases: { method: string; path: string; body?: unknown; form?: FormData }[] = [
      { method: 'GET', path: '/api/me' },
      { method: 'PATCH', path: '/api/me', body: { fullName: 'Nobody' } },
      { method: 'GET', path: '/api/tenants' },
      { method: 'POST', path: '/api/tenants', body: { name: 'Unauth Club', type: 'club' } },
      { method: 'POST', path: '/api/tenants/join', body: { code: 'AAAA-BBBB-CCCC-DDDD' } },
      { method: 'GET', path: `/api/tenants/${tenantId}` },
      { method: 'PATCH', path: `/api/tenants/${tenantId}`, body: { name: 'Hacked' } },
      { method: 'GET', path: `/api/tenants/${tenantId}/usage` },
      { method: 'GET', path: `/api/tenants/${tenantId}/activity` },
      { method: 'GET', path: `/api/tenants/${tenantId}/analytics` },
      { method: 'GET', path: `/api/tenants/${tenantId}/members` },
      { method: 'DELETE', path: `/api/tenants/${tenantId}/members/${randomUUID()}` },
      { method: 'GET', path: `/api/tenants/${tenantId}/invites` },
      { method: 'POST', path: `/api/tenants/${tenantId}/invites`, body: { maxUses: 1 } },
      { method: 'DELETE', path: `/api/tenants/${tenantId}/invites/${randomUUID()}` },
      { method: 'GET', path: `/api/tenants/${tenantId}/share-links` },
      { method: 'DELETE', path: `/api/share-links/${randomUUID()}` },
      { method: 'GET', path: `/api/files?tenantId=${tenantId}` },
      { method: 'POST', path: '/api/files', form: emptyForm },
      { method: 'POST', path: '/api/files', body: { tenantId, fileName: 'a.pdf', uploadId: randomUUID() } },
      { method: 'POST', path: '/api/files/upload-url', body: { tenantId, fileName: 'a.pdf', sizeBytes: 1000, mimeType: 'application/pdf' } },
      { method: 'GET', path: `/api/files/${fileId}` },
      { method: 'DELETE', path: `/api/files/${fileId}` },
      { method: 'GET', path: `/api/files/${fileId}/versions` },
      { method: 'POST', path: `/api/files/${fileId}/restore`, body: { versionNumber: 1 } },
      { method: 'POST', path: `/api/files/${fileId}/share` },
      { method: 'GET', path: `/api/files/${fileId}/download` },
      { method: 'GET', path: `/api/files/${fileId}/preview` },
    ];

    for (const testCase of cases) {
      const response = await api(null, testCase.path, { method: testCase.method, body: testCase.body, form: testCase.form });
      expect(response.status, `${testCase.method} ${testCase.path}`).toBe(401);
      expect(response.error?.code, `${testCase.method} ${testCase.path}`).toBe('unauthorized');
    }
  });

  it('rejects forged or garbage session cookies', async () => {
    const forged = await api('sb-127-auth-token=base64-eyJhY2Nlc3NfdG9rZW4iOiJmYWtlIn0=', '/api/me');
    expect(forged.status).toBe(401);
    expect(forged.error.code).toBe('unauthorized');

    const garbage = await api('session=not-a-real-session', '/api/tenants');
    expect(garbage.status).toBe(401);
  });

  it('redirects unauthenticated visitors away from app pages', async () => {
    for (const path of ['/app', '/app/files?w=123', '/app/settings', '/onboarding']) {
      const response = await fetch(`${BASE_URL}${path}`, { redirect: 'manual' });
      expect([302, 303, 307, 308], path).toContain(response.status);
      const location = response.headers.get('location') ?? '';
      expect(location, path).toContain('/login');
    }
    const withNext = await fetch(`${BASE_URL}/app/files?w=abc`, { redirect: 'manual' });
    expect(withNext.headers.get('location')).toContain('next=');
  });
});

describe('real authentication flow (Supabase Auth)', () => {
  it('registers a user, persists the session in cookies and identifies them on /api/me', async () => {
    await fakeReset();
    const session = await registerUser('Ada Lovelace');

    const me = await api(session, '/api/me');
    expect(me.status).toBe(200);
    expect(me.data.profile).toMatchObject({ id: session.userId, email: session.email, fullName: 'Ada Lovelace' });

    // The profile row was created by the auth.users trigger, not by the client.
    const list = await api(session, '/api/tenants');
    expect(list.status).toBe(200);
    expect(list.data.tenants).toEqual([]);
  });

  it('signs in with email + password and rejects wrong credentials', async () => {
    const session = await registerUser('Grace Hopper');

    // Simulate a brand new browser: sign in again with the same credentials.
    const fresh = await loginUser(session.email, session.password);
    const me = await api(fresh, '/api/tenants');
    expect(me.status).toBe(200);

    await expect(loginUser(session.email, 'wrong-password')).rejects.toThrow(/Invalid login credentials/);

    // Sign-in through Supabase's REST endpoint with an unknown email also fails.
    const bad = await fetch(`${FAKE_URL}/auth/v1/token?grant_type=password`, {
      method: 'POST',
      headers: { apikey: ANON_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: `missing-${randomUUID()}@test.local`, password: 'Password123!' }),
    });
    expect(bad.status).toBe(400);
  });

  it('invalidates the session on logout', async () => {
    const session = await registerUser('Logout Tester');
    expect((await api(session, '/api/me')).status).toBe(200);

    await logoutSession(session);

    const after = await api(session, '/api/me');
    expect(after.status).toBe(401);
    expect(after.error.code).toBe('unauthorized');
  });

  it('lets the user read and update only their own profile with validation', async () => {
    const session = await registerUser('Profile Owner');
    const other = await registerUser('Other Person');

    const updated = await api(session, '/api/me', { method: 'PATCH', body: { fullName: 'Renamed Owner' } });
    expect(updated.status).toBe(200);
    expect(updated.data.profile.fullName).toBe('Renamed Owner');

    const invalid = await api(session, '/api/me', { method: 'PATCH', body: { fullName: 'x' } });
    expect(invalid.status).toBe(400);
    expect(invalid.error.code).toBe('validation_error');

    // Both /api/me calls target the authenticated user — there is no id parameter to tamper with.
    const otherMe = await api(other, '/api/me');
    expect(otherMe.data.profile.id).toBe(other.userId);
    expect(otherMe.data.profile.fullName).toBe('Other Person');
  });
});
