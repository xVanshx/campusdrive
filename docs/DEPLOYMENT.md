# Deploying CampusDrive — free tier only (Supabase Free · Vercel Hobby · GitHub)

This guide walks you through the **only manual part** of the project: creating your own free Supabase and Vercel accounts, running the database migrations and deploying the repository. Everything else (schema, RLS, storage bucket, API, UI, tests) is already in the repository.

> **Time:** about 15 minutes. **Cost:** ₹0 — no credit or debit card is required on Supabase Free, Vercel Hobby or GitHub Free.
>
> **What is already verified:** the complete application builds and passes 112 automated tests plus a restart-persistence check against a local PostgreSQL 16 database and a test-only Supabase protocol emulator. **Reference cloud deployment (26 Dec 2026):** **https://campusdrive2.vercel.app** — Vercel Hobby project `campusdrive2` (functions in `dub1`, linked to `xVanshx/campusdrive` `main`) and Supabase Free project `campusdrive` (`eu-west-1`, PostgreSQL 17); `/health` reports `status: "ok"`, `database: "ok"` and the real commit SHA, and the live browser smoke test + 19 cross-tenant API probes passed (see [`TESTING.md`](TESTING.md#6-live-deployment-verification)). Follow this guide to deploy your own copy.

---

## 0. Prerequisites

| Item | Notes |
| --- | --- |
| GitHub account | Push access to `https://github.com/xVanshx/campusdrive` (already prepared). |
| Supabase account | Sign in at <https://supabase.com> → **New project** → **Free** plan. No card. |
| Vercel account | Sign in at <https://vercel.com> with GitHub → **Hobby** plan. No card. |
| Node.js ≥ 20.9 + npm | Only needed locally to run migrations/tests (optional if you paste SQL in the dashboard). |
| Your **roll number** | `2500320101290` — already pre-filled in `.env.example` and `src/config/app-config.ts`. Set the same value as `ROLL_NO` in Vercel; `/health` returns it. |

---

## 1. Create the Supabase project

1. Go to <https://supabase.com/dashboard> → **New project**.
2. Organisation: your personal one. **Name:** `campusdrive`. **Database password:** click *Generate a password* and **save it** (password manager / local notes).
3. **Region:** choose **East US (North Virginia) `us-east-1`** if you will leave Vercel functions in their default `iad1` (Washington, D.C.). Any region works as long as you pick the matching Vercel function region (Vercel → Project → Settings → Functions → Region); the reference deployment pairs Supabase **`eu-west-1`** with Vercel **`dub1`** (Dublin).
4. **Plan:** Free. Click **Create new project** and wait ~1–2 minutes for provisioning.

### 1.1 Copy the credentials

**Project Settings → API** (or *Project Settings → Data API*):

| Value | Where to copy it |
| --- | --- |
| **Project URL** (`https://<ref>.supabase.co`) | `NEXT_PUBLIC_SUPABASE_URL` |
| **anon / publishable key** (`sb_publishable_…` or `eyJ…`) | `NEXT_PUBLIC_SUPABASE_ANON_KEY` |
| **service_role secret key** (`sb_secret_…` or `eyJ…`, click *Reveal*) | `SUPABASE_SERVICE_ROLE_KEY` — **server-only, never share or commit** |

**Project Settings → Database → Connection string** → select **Connection pooling** and copy:

| Connection | Port | Env var |
| --- | --- | --- |
| **Transaction pooler** (recommended for serverless) | `6543` | `DATABASE_URL` (append `?sslmode=require` if missing) |
| **Session pooler / direct** (for migrations) | `5432` | `DIRECT_URL` |

The pooler hostname looks like `aws-0-<region>.pooler.supabase.com` and the username looks like `postgres.<project-ref>`. Replace `[YOUR-PASSWORD]` with the database password from step 1 (URL-encode special characters such as `@` → `%40`, `#` → `%23`).

---

## 2. Run the database migrations

The five files in [`supabase/migrations/`](../supabase/migrations) create everything in this order:

| File | Creates |
| --- | --- |
| `0001_schema.sql` | `campusdrive_app` role, `app_uid()`, all 11 tables, indexes, constraints, triggers |
| `0002_functions.sql` | RLS helper functions (`app_is_member`, `app_is_owner`, …) |
| `0003_rls.sql` | Row Level Security enabled + policies on every table, grants |
| `0004_workflows.sql` | Atomic workflow functions (invite redemption, share resolution, rate limiter) |
| `0005_storage.sql` | Private Storage bucket `campusdrive` (15 MB, allowed MIME types) |

### Option A — CLI (recommended, one command)

```bash
# in the repository root
npm install
cp .env.example .env.local       # .env.local is git-ignored
```

Edit `.env.local` and fill at least `DATABASE_URL` and `DIRECT_URL` (`ROLL_NO=2500320101290` is already pre-filled; the public URL/keys can be added now too — see [`.env.example`](../.env.example)).

```bash
npm run db:migrate
```

Expected output:

```
+ 0001_schema.sql applied
+ 0002_functions.sql applied
+ 0003_rls.sql applied
+ 0004_workflows.sql applied
+ 0005_storage.sql applied
Applied 5 migration(s).
```

The runner records applied versions in `public.schema_migrations`; re-running it is safe (already-applied files are skipped).

### Option B — Supabase SQL Editor (no local setup)

1. Open **SQL Editor → New query**.
2. Paste the full contents of `0001_schema.sql`, click **Run**.
3. Repeat **in order** for `0002_functions.sql`, `0003_rls.sql`, `0004_workflows.sql`, `0005_storage.sql`.

Run each file exactly once. If a statement fails, read the error before continuing (common fixes are in section 7).

### 2.1 Confirm the bucket and the server role

- **Storage → Buckets:** you should see **`campusdrive`** with **Private** (not public) and a 15 MB file size limit.
  If the bucket is missing, create it manually: name `campusdrive`, **Private**, file size limit `15728640`, allowed MIME types: `application/pdf`, `image/png`, `image/jpeg`, `application/vnd.openxmlformats-officedocument.wordprocessingml.document`. Do **not** add any storage policies — the server uses the service-role key only.
- **SQL Editor:**

```sql
-- Must return true
select has_function_privilege('campusdrive_app', 'public.app_resolve_share_link(text)', 'execute');
-- Must return 4 (only the server role may call workflow functions)
select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.proname like 'app_%' and p.prosecdef;
-- Sanity: RLS is enabled on all 11 application tables
select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relrowsecurity
   and c.relname in ('profiles','tenants','tenant_members','invitations','storage_objects','files','file_versions','share_links','activity_logs','storage_usage_history','rate_limits');
```

---

## 3. Configure Supabase Auth

Open **Authentication → URL Configuration**:

| Setting | Value |
| --- | --- |
| **Site URL** | `https://<your-vercel-project>.vercel.app` (set after the first deploy — see section 4.4; for now `http://localhost:3000`) |
| **Redirect URLs** | Add each of these (wildcards `**` are supported): |

```
http://localhost:3000/**
https://<your-vercel-project>.vercel.app/**
https://*-<your-vercel-scope>.vercel.app/**      ← optional: preview deployments (replace with your Vercel team slug)
```

Why `/auth/callback`: signup confirmation and password-recovery emails redirect to
`https://<app>/auth/callback?next=/onboarding` (or `next=/reset-password`), where the server exchanges the PKCE `code` for a session and sets cookies.

**Email behaviour (Authentication → Providers → Email):**

- The default **“Confirm email”** setting is ON. Users must click the verification link before signing in; the app handles both cases (it shows “Check your inbox” if no session is returned).
- For quick demos you may switch **Confirm email OFF** (Authentication → Providers → Email → *Confirm email* toggle) so new accounts are signed in immediately after registering. This does not affect password reset links.
- The built-in Supabase email sender is rate-limited (a few emails per hour) and fine for testing. For heavier use configure your own SMTP under **Project Settings → Authentication → SMTP Settings** — optional and not required for the hackathon.
- **Password reset** works with the default email template (it uses `{{ .ConfirmationURL }}` → `/auth/callback?next=/reset-password`). No template edits are required.

---

## 4. Deploy on Vercel (Hobby)

### 4.1 Import the repository

1. <https://vercel.com/new> → **Import Git Repository** → choose `xVanshx/campusdrive` (authorise GitHub if prompted).
2. **Framework Preset:** Next.js (auto-detected). **Root directory:** `./`. Build command `next build`, output `.next` — keep the defaults.
3. **Plan:** Hobby (free, no card).

### 4.2 Environment variables (add BEFORE the first deploy)

Open **Environment Variables** and add the following for **Production** (add the same to **Preview** if you want previews to work):

| Name | Value | Notes |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | `https://<ref>.supabase.co` | build-time + runtime |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | anon / publishable key | build-time + runtime |
| `SUPABASE_SERVICE_ROLE_KEY` | service_role secret | **server-only secret** — mark as *Sensitive* |
| `DATABASE_URL` | pooler URI, port `6543`, `sslmode=require` | **Sensitive** |
| `DIRECT_URL` | session/direct URI, port `5432` (optional) | **Sensitive**; only for migrations |
| `SUPABASE_STORAGE_BUCKET` | `campusdrive` | optional |
| `ROLL_NO` | `2500320101290` (pre-filled) | roll number returned by `/health`; if omitted, the value configured in `app-config.ts` (`2500320101290`) is used |
| `NEXT_PUBLIC_APP_URL` | `https://<your-vercel-project>.vercel.app` | optional; set after deploy (step 4.4) |

> `NEXT_PUBLIC_*` values are inlined at **build time**. If you change them in Vercel, trigger a **new deployment**.
> Never prefix `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL` or `DIRECT_URL` with `NEXT_PUBLIC_`.

### 4.3 Deploy

Click **Deploy**. First build takes 1–2 minutes. Vercel runs `npm install` and `next build`.

If the build fails, open the build log: the most common cause here is a missing `NEXT_PUBLIC_SUPABASE_*` variable (add it, then redeploy).

### 4.4 Post-deploy configuration (2 minutes)

1. Copy your production URL, e.g. `https://campusdrive-xxxx.vercel.app`.
2. In Vercel → Project → **Settings → Environment Variables**:
   - set `NEXT_PUBLIC_APP_URL` to that URL,
   - confirm `ROLL_NO` is `2500320101290` (or omit it to use the configured default).
3. **Redeploy** so the new build picks up `NEXT_PUBLIC_APP_URL` (Deployments → ⋯ → Redeploy, or push an empty commit).
4. In Supabase → **Authentication → URL Configuration**:
   - **Site URL** = your Vercel URL,
   - **Redirect URLs** include `https://<your-vercel-project>.vercel.app/**`.
5. **Function region** (optional but recommended): Vercel → Project → Settings → Functions → choose the region closest to your Supabase region. The reference deployment sets `serverlessFunctionRegion` to `dub1` for Supabase `eu-west-1`; a new deployment is needed after changing it.

---

## 5. Verify `/health`

```bash
curl -s https://<your-vercel-project>.vercel.app/health
```

Expected JSON (fields may appear in any order):

```json
{
  "roll_no": "2500320101290",
  "problem": 3,
  "commit": "a1b2c3d…real gsha from Vercel…",
  "status": "ok",
  "service": "campusdrive",
  "timestamp": "2026-…",
  "dependencies": { "database": "ok", "database_latency_ms": 12 }
}
```

- `roll_no` comes from the `ROLL_NO` env var, or from the configured default `2500320101290` when the variable is not set.
- `commit` comes from `VERCEL_GIT_COMMIT_SHA` (real commit of the deployment) — never hard-coded.
- `dependencies.database` is `"ok"` when the API can reach PostgreSQL through `DATABASE_URL`; `"status": "degraded"` indicates a database connectivity problem (check the pooler URL/password).

---

## 6. Acceptance checklist (run these on the live URL)

| # | Check | How |
| --- | --- | --- |
| 1 | `/health` reports your roll number, problem `3` and the real commit | `curl …/health` (compare `commit` with the Vercel deployment SHA) |
| 2 | Register + login | Open `/register`, create an account, verify the email if confirmation is on, sign in |
| 3 | Onboarding | Create a workspace (e.g. *Robotics Club*) → lands on the Overview |
| 4 | Upload small + large file | Upload a few-KB PDF (multipart) and a **5–10 MB PDF** (automatic direct-to-storage flow). Both appear and download correctly |
| 5 | Storage bucket really holds the files | Supabase → Storage → `campusdrive` → `tenants/<tenantId>/objects/…` |
| 6 | Versioning | Upload the same filename again with new content → card shows `v2 · 2 versions`; open *Version history* → restore v1 → `v3` restored from v1 |
| 7 | Share link | File menu → *Share link* → open the `/s/…` URL in an incognito window → downloads; wait 10+ minutes (or revoke) → HTTP 410 page |
| 8 | Quota | Fill near 15 MB; the next upload is rejected with `Upload rejected. This file requires X, but only Y is available.` |
| 9 | Invite + roles | Members → *Invite member* → generate code → register a second account → join with the code. The member does **not** see Delete / Invite / Remove / workspace editing |
| 10 | Tenant isolation on the live API | As the second account, call `GET https://<app>/api/files/<fileId of tenant 1>` → **404** |
| 11 | Analytics + activity | Upload/download/restore/delete and check the Analytics charts and Activity feed update |
| 12 | Data persists | Redeploy (or wait for a new deployment) → the same files, versions, share links and logs are still there |

Optional database-level isolation check (Supabase SQL Editor):

```sql
begin;
set local role campusdrive_app;
select set_config('request.jwt.claims', '{"sub":"<USER_B_UUID>"}', true);  -- a member of tenant B only
select count(*) from public.files where tenant_id = '<TENANT_A_UUID>';     -- must return 0
rollback;
```

---

## 7. Troubleshooting

| Symptom | Cause & fix |
| --- | --- |
| Migration fails: `permission denied to grant role campusdrive_app` | The migration user lacks `CREATEROLE`. Run `grant campusdrive_app to postgres;` in the SQL Editor as the project owner (or run migrations as `postgres`), then re-run `npm run db:migrate`. |
| API returns `500` with log `permission denied for schema auth` | An older migration was applied; re-apply `0001`–`0004` from this repo (policies use `public.app_uid()` instead of calling `auth.uid()` directly). |
| API returns `503 database_unavailable` or `DATABASE_URL is not configured` | `DATABASE_URL` missing in Vercel or wrong password/username. Use the **transaction pooler** URL (port 6543) with username `postgres.<project-ref>` and `?sslmode=require`; redeploy after editing env vars. |
| Pooler error `Tenant or user not found` | Wrong pooler hostname/region or username format. Copy the string directly from **Project Settings → Database → Connection string → Connection pooling**. |
| TLS error `self-signed certificate in certificate chain` | `pg` 8.16+ treats `sslmode=require` like `verify-full` unless `uselibpqcompat=true` is present. The current code ([`src/lib/db/connection-string.ts`](../src/lib/db/connection-string.ts) and [`scripts/migrate.mjs`](../scripts/migrate.mjs)) adds it automatically for `require`/`prefer`/`verify-ca`; make sure you deployed the latest `main`. If you are on an older copy, append `&uselibpqcompat=true` to `DATABASE_URL`. |
| Email link opens `localhost` or fails with “redirect URL not allowed” | **Authentication → URL Configuration**: set Site URL to your Vercel URL and add `https://<app>/**` (and `http://localhost:3000/**` for local dev) to Redirect URLs. Set `NEXT_PUBLIC_APP_URL` to the Vercel URL and redeploy. |
| No confirmation / reset email arrives | Built-in Supabase SMTP is rate-limited. Wait a few minutes, check spam, or temporarily turn **Confirm email** off for the demo. Password reset from the Settings page uses the same SMTP. |
| `Upload rejected...` when uploading a 5–15 MB file although quota is free | Check the message numbers; total quota is 15 MB minus used. A single file can never exceed 15 MB. On Vercel, files above 3.5 MB use the direct-to-storage flow automatically — make sure `NEXT_PUBLIC_SUPABASE_URL` is set at build time and Storage is reachable from the browser. |
| Browser console CORS error when uploading directly to Storage | Ensure `NEXT_PUBLIC_SUPABASE_URL` is the exact project URL (`https://<ref>.supabase.co`) and that the `campusdrive` bucket exists. Supabase Storage allows browser uploads to signed URLs by default. |
| Share link redirects to `http://localhost:3100` or the wrong host | Set `NEXT_PUBLIC_APP_URL` to your production URL and redeploy (share URLs are built from it). |
| `/health` shows `"commit": "unknown"` | You are not on a Vercel Git deployment (or built locally). On Vercel the system env `VERCEL_GIT_COMMIT_SHA` is provided automatically. |
| `/health` shows an unexpected `roll_no` | If `ROLL_NO` is set to another value, change it in Vercel to `2500320101290` and redeploy; removing `ROLL_NO` falls back to the configured `2500320101290`. |
| `401` immediately after sign-in | Confirm the Supabase URL/anon key in Vercel match the project; clear cookies for the site and try again. Check `NEXT_PUBLIC_*` values were present at build time (change → redeploy). |
| Bucket `campusdrive` missing | Create it manually as described in section 2.1 (Private, no policies) or run `0005_storage.sql` again in the SQL Editor. |
| Signup fails with “Database error saving new user” | The `on_auth_user_created` trigger from `0001_schema.sql` was not created (migration partially applied). Check Table Editor → `profiles` exists and the trigger exists on `auth.users`. |

---

## 8. Operating notes

- **Deploys:** every push to `main` creates a Vercel production deployment from GitHub; pull requests get preview URLs (add `https://*-<scope>.vercel.app/**` to Supabase Redirect URLs if you use auth on previews).
- **Rollbacks:** Vercel → Deployments → promote a previous deployment. No data lives in the deployment, so rollbacks are safe.
- **Logs:** Vercel → Project → Logs (runtime) and Deployment → Build Logs; Supabase → Logs (API, Postgres, Auth, Storage).
- **Secrets:** if a key is ever exposed, rotate it in Supabase and update the Vercel env vars. `.env*` files other than `.env.example` are git-ignored.
- **Free-tier limits:** keep an eye on Supabase Storage/Auth usage and Vercel usage in their dashboards. See README section 4 and 5 for why this project fits comfortably within free tiers and how it scales.
- **No paid upgrades are needed** for the hackathon.

---

## 9. What was verified here vs. what requires your accounts

| Item | Status |
| --- | --- |
| TypeScript strict check, production `next build` | ✅ verified locally |
| 30 unit + 22 PostgreSQL/RLS + 52 API/security + 8 Playwright tests | ✅ passed locally (real PostgreSQL 16 + protocol emulator of Supabase Auth/Storage) |
| Restart persistence check (`npm run verify:persistence`) | ✅ passed locally |
| Real Supabase project (database, auth, storage bucket) | ✅ live reference deployment — project `campusdrive`, `eu-west-1`, PostgreSQL 17, 5 migrations, 11 RLS tables, private bucket |
| Live Vercel deployment + domain env + `/health` with real commit | ✅ **https://campusdrive2.vercel.app** · **https://campusdrive2.vercel.app/health** (`status: "ok"`, `database: "ok"`, roll number `2500320101290`, problem `3`, real commit SHA) |
| Live acceptance checklist + isolation | ✅ browser smoke test passed (uploads incl. 4 MB direct, PDF.js preview, versioning/restore, share → 410, activity, analytics, invite/join, member restrictions) and 19 cross-tenant API probes returned `404`; test data removed — details in [`TESTING.md`](TESTING.md#6-live-deployment-verification) |
| Deploying **your own** copy | Follow sections 1–6 above (~15 minutes, free tiers only) |
