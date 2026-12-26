/**
 * TEST-ONLY Supabase protocol emulator (Auth GoTrue + Storage REST).
 *
 * The real CampusDrive app talks to Supabase over HTTP. Automated tests run the
 * production Next.js build against this local server plus a real PostgreSQL
 * database, so the application code paths (cookies, signed URLs, magic-byte
 * validation, RLS) are exercised without needing cloud credentials.
 *
 * This file is NOT used by the application at runtime and is never deployed
 * as part of the app. It stores objects in memory on purpose.
 *
 * Run standalone for UI tests / local development:
 *   FAKE_DB_URL=postgresql://postgres@127.0.0.1:55432/campusdrive_test \
 *   node tests/support/fake-supabase.mjs
 */
import http from 'node:http';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const ANON_KEY = process.env.FAKE_ANON_KEY || 'test-anon-key';
const SERVICE_KEY = process.env.FAKE_SERVICE_KEY || 'test-service-key';
const MAX_BODY = 25 * 1024 * 1024;

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS,HEAD',
  'Access-Control-Allow-Headers':
    'authorization, apikey, content-type, x-upsert, x-client-info, x-supabase-api-version, cache-control, accept, accept-profile, content-profile, prefer, range, x-retry-count',
  'Access-Control-Expose-Headers': 'content-disposition, content-length, content-range, x-total-count, location',
};

function createState() {
  return {
    users: new Map(), // id -> user record (includes password)
    sessions: new Map(), // access_token -> { userId, expiresAt }
    refreshTokens: new Map(), // refresh_token -> userId
    codes: new Map(), // pkce code -> userId
    recoveryTokens: new Map(), // token -> { userId, expiresAt }
    emails: [],
    objects: new Map(), // `${bucket}/${path}` -> { bucket, path, bytes, mimeType, createdAt }
    signedUploadTokens: new Map(), // token -> { bucket, path, expiresAt }
    signedDownloadTokens: new Map(), // token -> { bucket, path, expiresAt }
  };
}

function nowSeconds() {
  return Math.floor(Date.now() / 1000);
}

function sha256Hex(data) {
  return createHash('sha256').update(data).digest('hex');
}

function escapeLike(value) {
  return String(value).replace(/[\\%_]/g, (m) => `\\${m}`);
}

export function createFakeSupabase({ port = 54321, dbUrl, quiet = true } = {}) {
  const state = createState();
  const connectionString = dbUrl || process.env.FAKE_DB_URL || process.env.DATABASE_URL;
  if (!connectionString) throw new Error('fake-supabase: database URL is required (FAKE_DB_URL / DATABASE_URL)');
  const db = new pg.Pool({ connectionString, max: 4 });

  const log = (...args) => {
    if (!quiet) console.log('[fake-supabase]', ...args);
  };

  // -------------------------------------------------------------------------
  // HTTP helpers
  // -------------------------------------------------------------------------
  function baseHeaders(extra = {}) {
    return { 'Access-Control-Allow-Origin': CORS_HEADERS['Access-Control-Allow-Origin'], ...extra };
  }

  function sendJson(res, status, body, extraHeaders = {}) {
    const payload = JSON.stringify(body ?? {});
    res.writeHead(status, {
      ...CORS_HEADERS,
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': Buffer.byteLength(payload),
      'Cache-Control': 'no-store',
      ...extraHeaders,
    });
    res.end(payload);
  }

  function sendError(res, status, error, message, extra = {}) {
    sendJson(res, status, { statusCode: String(status), error, message, ...extra });
  }

  async function readBody(req) {
    const chunks = [];
    let total = 0;
    for await (const chunk of req) {
      total += chunk.length;
      if (total > MAX_BODY) {
        const error = new Error('Request body too large');
        error.code = 'BODY_TOO_LARGE';
        throw error;
      }
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  }

  async function readJson(req) {
    const raw = await readBody(req);
    if (raw.length === 0) return {};
    try {
      return JSON.parse(raw.toString('utf8'));
    } catch {
      return {};
    }
  }

  function bearer(req) {
    const header = req.headers.authorization || '';
    return header.startsWith('Bearer ') ? header.slice(7) : '';
  }

  function isService(req) {
    return bearer(req) === SERVICE_KEY || req.headers.apikey === SERVICE_KEY;
  }

  function readCookies(req) {
    const header = req.headers.cookie || '';
    const jar = new Map();
    for (const part of header.split(';')) {
      const index = part.indexOf('=');
      if (index === -1) continue;
      const name = part.slice(0, index).trim();
      const value = part.slice(index + 1).trim();
      try {
        jar.set(name, decodeURIComponent(value));
      } catch {
        jar.set(name, value);
      }
    }
    return jar;
  }

  function decodeNextRedirect(raw) {
    // Supabase's verify endpoint receives cookies from the previous redirect.
    return raw;
  }

  // -------------------------------------------------------------------------
  // Auth (GoTrue-compatible subset)
  // -------------------------------------------------------------------------
  function publicUser(user) {
    return {
      id: user.id,
      aud: 'authenticated',
      role: 'authenticated',
      email: user.email,
      email_confirmed_at: user.createdAt,
      phone: '',
      confirmed_at: user.createdAt,
      last_sign_in_at: new Date().toISOString(),
      app_metadata: { provider: 'email', providers: ['email'] },
      user_metadata: user.userMetadata ?? {},
      identities: [
        {
          identity_id: user.id,
          id: user.id,
          user_id: user.id,
          identity_data: { email: user.email, email_verified: true, sub: user.id },
          provider: 'email',
          last_sign_in_at: user.createdAt,
          created_at: user.createdAt,
          updated_at: user.createdAt,
          email: user.email,
        },
      ],
      created_at: user.createdAt,
      updated_at: user.createdAt,
      is_anonymous: false,
    };
  }

  function makeSession(user) {
    const accessToken = `at_${randomBytes(24).toString('hex')}`;
    const refreshToken = `rt_${randomBytes(24).toString('hex')}`;
    const expiresIn = 3600;
    const expiresAt = nowSeconds() + expiresIn;
    state.sessions.set(accessToken, { userId: user.id, expiresAt });
    state.refreshTokens.set(refreshToken, user.id);
    return {
      access_token: accessToken,
      token_type: 'bearer',
      expires_in: expiresIn,
      expires_at: expiresAt,
      refresh_token: refreshToken,
      user: publicUser(user),
    };
  }

  function sessionUser(req) {
    const token = bearer(req);
    if (!token) return null;
    const session = state.sessions.get(token);
    if (!session) return null;
    if (session.expiresAt <= nowSeconds()) {
      state.sessions.delete(token);
      return null;
    }
    return state.users.get(session.userId) ?? null;
  }

  function authError(res, status, code, message) {
    sendJson(res, status, { code: status, error_code: code, msg: message });
  }

  async function handleAuth(req, res, url) {
    const path = url.pathname;

    if (path === '/auth/v1/signup' && req.method === 'POST') {
      const body = await readJson(req);
      const email = String(body.email ?? '').trim().toLowerCase();
      const password = String(body.password ?? '');
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return authError(res, 400, 'validation_failed', 'Unable to validate email address: invalid format');
      }
      if (password.length < 6) {
        return authError(res, 422, 'weak_password', 'Password should be at least 6 characters.');
      }
      if ([...state.users.values()].some((u) => u.email === email)) {
        return authError(res, 422, 'user_already_exists', 'User already registered');
      }
      const id = randomUUID();
      const createdAt = new Date().toISOString();
      const userMetadata = body.data && typeof body.data === 'object' ? { ...body.data } : {};
      try {
        await db.query('insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3::jsonb)', [
          id,
          email,
          JSON.stringify(userMetadata),
        ]);
      } catch (error) {
        console.error('[fake-supabase] failed to create auth.users row:', error.message);
        return authError(res, 500, 'unexpected_failure', 'Database error creating new user');
      }
      const user = { id, email, password, userMetadata, createdAt };
      state.users.set(id, user);
      log('signup', email);
      return sendJson(res, 200, makeSession(user));
    }

    if (path === '/auth/v1/token' && req.method === 'POST') {
      const grantType = url.searchParams.get('grant_type') || 'password';
      const body = await readJson(req);

      if (grantType === 'password') {
        const email = String(body.email ?? '').trim().toLowerCase();
        const password = String(body.password ?? '');
        const user = [...state.users.values()].find((u) => u.email === email);
        if (!user || user.password !== password) {
          return sendJson(res, 400, { error: 'invalid_grant', error_description: 'Invalid login credentials' });
        }
        return sendJson(res, 200, makeSession(user));
      }

      if (grantType === 'refresh_token') {
        const userId = state.refreshTokens.get(body.refresh_token);
        if (!userId) {
          return sendJson(res, 400, { error: 'invalid_grant', error_description: 'Invalid Refresh Token: Refresh Token Not Found' });
        }
        state.refreshTokens.delete(body.refresh_token);
        const user = state.users.get(userId);
        if (!user) {
          return sendJson(res, 400, { error: 'invalid_grant', error_description: 'Invalid Refresh Token: User Not Found' });
        }
        return sendJson(res, 200, makeSession(user));
      }

      if (grantType === 'pkce') {
        const userId = state.codes.get(body.auth_code);
        if (!userId) {
          return sendJson(res, 400, { error: 'invalid_grant', error_description: 'invalid flow state, no valid flow state found' });
        }
        state.codes.delete(body.auth_code);
        const user = state.users.get(userId);
        if (!user) {
          return sendJson(res, 400, { error: 'invalid_grant', error_description: 'Invalid login credentials' });
        }
        return sendJson(res, 200, makeSession(user));
      }

      return sendJson(res, 400, { error: 'unsupported_grant_type', error_description: `Unsupported grant type: ${grantType}` });
    }

    if (path === '/auth/v1/logout' && req.method === 'POST') {
      const token = bearer(req);
      if (token) state.sessions.delete(token);
      res.writeHead(204, { ...CORS_HEADERS });
      return res.end();
    }

    if (path === '/auth/v1/user' && req.method === 'GET') {
      const user = sessionUser(req);
      if (!user) return authError(res, 401, 'bad_jwt', 'invalid JWT: token is expired or malformed');
      return sendJson(res, 200, publicUser(user));
    }

    if (path === '/auth/v1/user' && req.method === 'PUT') {
      const user = sessionUser(req);
      if (!user) return authError(res, 401, 'bad_jwt', 'invalid JWT: token is expired or malformed');
      const body = await readJson(req);
      if (typeof body.password === 'string') {
        if (body.password.length < 6) return authError(res, 422, 'weak_password', 'Password should be at least 6 characters.');
        user.password = body.password;
      }
      if (body.data && typeof body.data === 'object') {
        user.userMetadata = { ...user.userMetadata, ...body.data };
      }
      if (typeof body.email === 'string' && body.email.trim()) {
        const nextEmail = body.email.trim().toLowerCase();
        if ([...state.users.values()].some((u) => u.email === nextEmail && u.id !== user.id)) {
          return authError(res, 422, 'email_exists', 'A user with this email address has already been registered');
        }
        user.email = nextEmail;
        await db.query('update auth.users set email = $2 where id = $1', [user.id, nextEmail]).catch(() => {});
      }
      return sendJson(res, 200, publicUser(user));
    }

    if (path === '/auth/v1/recover' && req.method === 'POST') {
      const body = await readJson(req);
      const email = String(body.email ?? '').trim().toLowerCase();
      const redirectTo = url.searchParams.get('redirect_to') || body.redirect_to || '';
      const user = [...state.users.values()].find((u) => u.email === email);
      if (user) {
        const token = randomBytes(20).toString('hex');
        state.recoveryTokens.set(token, { userId: user.id, expiresAt: nowSeconds() + 3600 });
        const verifyUrl = new URL(`${url.origin}/auth/v1/verify`);
        verifyUrl.searchParams.set('token', token);
        verifyUrl.searchParams.set('type', 'recovery');
        verifyUrl.searchParams.set('redirect_to', redirectTo);
        state.emails.push({
          to: email,
          type: 'recovery',
          actionLink: verifyUrl.toString(),
          redirectTo,
          createdAt: new Date().toISOString(),
        });
        log('recovery email for', email);
      }
      return sendJson(res, 200, {});
    }

    if (path === '/auth/v1/verify' && req.method === 'GET') {
      const token = url.searchParams.get('token') || '';
      const type = url.searchParams.get('type') || '';
      let redirectTo = url.searchParams.get('redirect_to') || '';
      if (redirectTo && !redirectTo.startsWith('http')) {
        // Relative redirect targets are resolved against the app origin passed by tests.
        redirectTo = `${process.env.FAKE_APP_URL || 'http://127.0.0.1:3100'}${redirectTo.startsWith('/') ? '' : '/'}${redirectTo}`;
      }
      const record = state.recoveryTokens.get(token);
      if (!record || record.expiresAt <= nowSeconds() || type !== 'recovery') {
        return sendJson(res, 401, { code: 401, error_code: 'otp_expired', msg: 'Email link is invalid or has expired' });
      }
      state.recoveryTokens.delete(token);
      const code = `code_${randomBytes(16).toString('hex')}`;
      state.codes.set(code, record.userId);
      if (!redirectTo) return sendJson(res, 200, { ok: true });
      const destination = new URL(decodeNextRedirect(redirectTo));
      destination.searchParams.set('code', code);
      res.writeHead(302, { ...CORS_HEADERS, Location: destination.toString(), 'Cache-Control': 'no-store' });
      return res.end();
    }

    if (path === '/auth/v1/resend' && req.method === 'POST') {
      await readJson(req);
      return sendJson(res, 200, {});
    }

    if (path === '/auth/v1/settings' && req.method === 'GET') {
      return sendJson(res, 200, { external: {}, disable_signup: false, mailer_autoconfirm: true });
    }

    return sendJson(res, 404, { code: 404, error_code: 'not_found', msg: `Unknown auth endpoint: ${req.method} ${path}` });
  }

  // -------------------------------------------------------------------------
  // Storage (storage-api compatible subset)
  // -------------------------------------------------------------------------
  function objectKey(bucket, path) {
    return `${bucket}/${path}`;
  }

  function decodeStoragePath(pathname, prefix) {
    const rest = pathname.slice(prefix.length);
    const segments = rest.split('/').filter((s) => s.length > 0).map((s) => decodeURIComponent(s));
    const bucket = segments.shift();
    return { bucket, path: segments.join('/') };
  }

  async function handleStorage(req, res, url) {
    const path = url.pathname;

    // --- signed upload URL creation (service role) -------------------------
    if (path.startsWith('/storage/v1/object/upload/sign/') && req.method === 'POST') {
      if (!isService(req)) return sendError(res, 403, 'Unauthorized', 'Missing service role credentials');
      await readBody(req);
      const { bucket, path: objectPath } = decodeStoragePath(path, '/storage/v1/object/upload/sign/');
      if (!bucket || !objectPath) return sendError(res, 400, 'InvalidRequest', 'Invalid path');
      const token = `sut_${randomBytes(24).toString('hex')}`;
      state.signedUploadTokens.set(token, { bucket, path: objectPath, expiresAt: nowSeconds() + 7200 });
      const encodedPath = objectPath.split('/').map(encodeURIComponent).join('/');
      return sendJson(res, 200, { url: `/object/upload/sign/${encodeURIComponent(bucket)}/${encodedPath}?token=${token}` });
    }

    // --- signed upload (browser, token) ------------------------------------
    if (path.startsWith('/storage/v1/object/upload/sign/') && req.method === 'PUT') {
      const { bucket, path: objectPath } = decodeStoragePath(path, '/storage/v1/object/upload/sign/');
      const token = url.searchParams.get('token') || '';
      const record = state.signedUploadTokens.get(token);
      if (!record || record.bucket !== bucket || record.path !== objectPath || record.expiresAt <= nowSeconds()) {
        return sendError(res, 400, 'InvalidSignature', 'Invalid or expired signed upload token');
      }
      const bytes = await readBody(req);
      const key = objectKey(bucket, objectPath);
      if (state.objects.has(key) && String(req.headers['x-upsert']).toLowerCase() !== 'true') {
        return sendError(res, 409, 'Duplicate', 'The resource already exists');
      }
      const mimeType = String(req.headers['content-type'] || 'application/octet-stream').split(';')[0].trim();
      state.objects.set(key, { bucket, path: objectPath, bytes, mimeType, createdAt: new Date().toISOString() });
      state.signedUploadTokens.delete(token);
      return sendJson(res, 200, { Key: key, Id: randomUUID() });
    }

    // --- signed download URL creation (service role) -----------------------
    if (path.startsWith('/storage/v1/object/sign/') && req.method === 'POST') {
      if (!isService(req)) return sendError(res, 403, 'Unauthorized', 'Missing service role credentials');
      const body = await readJson(req);
      const { bucket, path: objectPath } = decodeStoragePath(path, '/storage/v1/object/sign/');
      const object = state.objects.get(objectKey(bucket, objectPath));
      if (!object) return sendError(res, 404, 'not_found', 'Object not found');
      const expiresIn = Math.min(Math.max(Number(body.expiresIn) || 60, 1), 604800);
      const token = `sdt_${randomBytes(24).toString('hex')}`;
      state.signedDownloadTokens.set(token, {
        bucket,
        path: objectPath,
        expiresAt: nowSeconds() + expiresIn,
        createdAt: nowSeconds(),
      });
      const encodedPath = objectPath.split('/').map(encodeURIComponent).join('/');
      return sendJson(res, 200, { signedURL: `/object/sign/${encodeURIComponent(bucket)}/${encodedPath}?token=${token}` });
    }

    // --- signed download (public with token) --------------------------------
    if (path.startsWith('/storage/v1/object/sign/') && req.method === 'GET') {
      const { bucket, path: objectPath } = decodeStoragePath(path, '/storage/v1/object/sign/');
      const token = url.searchParams.get('token') || '';
      const record = state.signedDownloadTokens.get(token);
      if (!record || record.bucket !== bucket || record.path !== objectPath || record.expiresAt <= nowSeconds()) {
        return sendError(res, 400, 'InvalidSignature', 'Invalid or expired signed URL');
      }
      const object = state.objects.get(objectKey(bucket, objectPath));
      if (!object) return sendError(res, 404, 'not_found', 'Object not found');
      const download = url.searchParams.get('download');
      const disposition =
        download !== null
          ? `attachment; filename*=UTF-8''${encodeURIComponent(download || 'download')}`
          : 'inline';
      res.writeHead(200, {
        ...CORS_HEADERS,
        'Content-Type': object.mimeType,
        'Content-Length': object.bytes.length,
        'Content-Disposition': disposition,
        'Cache-Control': 'no-store',
      });
      return res.end(object.bytes);
    }

    // --- authenticated download (service role) -----------------------------
    if (path.startsWith('/storage/v1/object/authenticated/') && req.method === 'GET') {
      if (!isService(req)) return sendError(res, 403, 'Unauthorized', 'Missing service role credentials');
      const { bucket, path: objectPath } = decodeStoragePath(path, '/storage/v1/object/authenticated/');
      const object = state.objects.get(objectKey(bucket, objectPath));
      if (!object) return sendError(res, 404, 'not_found', 'Object not found');
      res.writeHead(200, {
        ...CORS_HEADERS,
        'Content-Type': object.mimeType,
        'Content-Length': object.bytes.length,
        'Cache-Control': 'no-store',
      });
      return res.end(object.bytes);
    }

    // --- bulk delete (service role) -----------------------------------------
    if (path.startsWith('/storage/v1/object/') && req.method === 'DELETE') {
      if (!isService(req)) return sendError(res, 403, 'Unauthorized', 'Missing service role credentials');
      const { bucket } = decodeStoragePath(path, '/storage/v1/object/');
      if (!bucket) return sendError(res, 400, 'InvalidRequest', 'Bucket is required');
      const body = await readJson(req);
      const prefixes = Array.isArray(body.prefixes) ? body.prefixes : [];
      const deleted = [];
      for (const prefix of prefixes) {
        const key = objectKey(bucket, String(prefix));
        if (state.objects.delete(key)) {
          deleted.push({ name: String(prefix), bucket_id: bucket });
        }
      }
      return sendJson(res, 200, deleted);
    }

    // --- direct upload (service role) ---------------------------------------
    if (path.startsWith('/storage/v1/object/') && req.method === 'POST') {
      if (!isService(req)) return sendError(res, 403, 'Unauthorized', 'Missing service role credentials');
      const { bucket, path: objectPath } = decodeStoragePath(path, '/storage/v1/object/');
      if (!bucket || !objectPath) return sendError(res, 400, 'InvalidRequest', 'Invalid path');
      const bytes = await readBody(req);
      const key = objectKey(bucket, objectPath);
      if (state.objects.has(key) && String(req.headers['x-upsert']).toLowerCase() !== 'true') {
        return sendError(res, 409, 'Duplicate', 'The resource already exists');
      }
      const mimeType = String(req.headers['content-type'] || 'application/octet-stream').split(';')[0].trim();
      state.objects.set(key, { bucket, path: objectPath, bytes, mimeType, createdAt: new Date().toISOString() });
      return sendJson(res, 200, { Key: key, Id: randomUUID() });
    }

    return sendError(res, 404, 'not_found', `Unknown storage endpoint: ${req.method} ${path}`);
  }

  // -------------------------------------------------------------------------
  // Test control + router
  // -------------------------------------------------------------------------
  async function handleTest(req, res, url) {
    if (url.pathname === '/__test__/reset' && req.method === 'POST') {
      Object.assign(state, createState());
      return sendJson(res, 200, { ok: true });
    }
    if (url.pathname === '/__test__/emails' && req.method === 'GET') {
      return sendJson(res, 200, { emails: state.emails });
    }
    if (url.pathname === '/__test__/storage/objects' && req.method === 'GET') {
      const objects = [...state.objects.values()].map((o) => ({
        bucket: o.bucket,
        path: o.path,
        sizeBytes: o.bytes.length,
        mimeType: o.mimeType,
        sha256: sha256Hex(o.bytes),
        createdAt: o.createdAt,
      }));
      return sendJson(res, 200, { objects });
    }
    if (url.pathname === '/__test__/users' && req.method === 'GET') {
      return sendJson(res, 200, {
        users: [...state.users.values()].map((u) => ({ id: u.id, email: u.email, createdAt: u.createdAt })),
      });
    }
    if (url.pathname === '/__test__/sessions' && req.method === 'GET') {
      return sendJson(res, 200, { sessions: state.sessions.size });
    }
    if (url.pathname === '/__health' && req.method === 'GET') {
      return sendJson(res, 200, { ok: true });
    }
    return sendError(res, 404, 'not_found', 'Unknown test endpoint');
  }

  const server = http.createServer(async (req, res) => {
    const host = req.headers.host || `127.0.0.1:${port}`;
    const url = new URL(req.url || '/', `http://${host}`);

    if (req.method === 'OPTIONS') {
      res.writeHead(204, { ...CORS_HEADERS, 'Access-Control-Max-Age': '600' });
      return res.end();
    }

    try {
      if (url.pathname.startsWith('/auth/v1/')) {
        return await handleAuth(req, res, url);
      }
      if (url.pathname.startsWith('/storage/v1/')) {
        return await handleStorage(req, res, url);
      }
      if (url.pathname.startsWith('/__test__/') || url.pathname === '/__health') {
        return await handleTest(req, res, url);
      }
      return sendError(res, 404, 'not_found', 'Not found');
    } catch (error) {
      if (error?.code === 'BODY_TOO_LARGE') {
        return sendError(res, 413, 'PayloadTooLarge', 'Request body too large');
      }
      console.error('[fake-supabase] unhandled error:', error);
      return sendError(res, 500, 'internal_error', 'Internal error');
    }
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      const address = server.address();
      const actualPort = typeof address === 'object' && address ? address.port : port;
      resolve({
        port: actualPort,
        url: `http://127.0.0.1:${actualPort}`,
        anonKey: ANON_KEY,
        serviceKey: SERVICE_KEY,
        state,
        server,
        async close() {
          await new Promise((done) => server.close(done));
          await db.end().catch(() => {});
        },
      });
    });
  });
}

// Standalone mode
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.FAKE_SUPABASE_PORT || 54321);
  createFakeSupabase({ port, quiet: false })
    .then((instance) => {
      console.log(`Fake Supabase listening on ${instance.url}`);
      console.log(`  anon key    : ${instance.anonKey}`);
      console.log(`  service key : ${instance.serviceKey}`);
    })
    .catch((error) => {
      console.error(error);
      process.exit(1);
    });
}

export { escapeLike };
