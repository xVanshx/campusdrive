# Testing CampusDrive

CampusDrive ships with automated tests at four levels plus a restart-persistence check. **112 tests pass** in the current tree; the last local run is summarised at the bottom.

## 1. Suites at a glance

| Suite | Command | Tests | Needs | What it exercises |
| --- | --- | --- | --- | --- |
| Unit | `npm run test:unit` | 30 | Node only | Magic bytes, DOCX container checks, filename/MIME validation, formatting, SHA-256, token & invite-code generation, quota message formatting |
| Database & RLS | `npm run test:db` | 22 | Local PostgreSQL 16 binaries (auto-started) | Real `supabase/migrations/*.sql`: RLS isolation for every table, role rules, append-only logs, tenant-column protection, workflow functions, rate limiter, triggers, concurrency |
| API & security (E2E) | `npm run test:api` | 52 | Local PostgreSQL + test stack (auto) | Production `next build` + Postgres + Supabase Auth/Storage protocol emulator: auth, tenants, invites, files, quota, concurrency, versioning/restore, dedup, share links, adversarial isolation, analytics, activity, direct uploads, rate limits, health |
| Browser UI | `npm run test:ui` | 8 | Local PostgreSQL + Chromium (Playwright) | Real browser flows on the production build: registration/login/logout, onboarding, uploads (multipart + 5 MB direct), previews, versions/restore, share dialog, shared links/revoke, delete, activity filters, analytics, invites, settings, member restrictions, tampered URLs, password reset via emailed link, mobile layout |
| Persistence | `npm run verify:persistence` | script | Local PostgreSQL + test stack (auto) | Uploads a file, **restarts the Next.js server process**, verifies session, file list, usage, activity and downloaded bytes survive |

`npm run test:all` runs unit → db → api → ui in sequence. `npm test` runs the unit suite only (fast, no external dependencies).

**Ports used by the test stack:** PostgreSQL `127.0.0.1:55432` (throwaway cluster in `.tmp/pgdata`), Supabase emulator `127.0.0.1:54321`, production Next.js server `http://localhost:3100`. Stop any other process using `3100` or `54321` first (the stack reports a clear error). The emulator and app share the same machine, so tests take ~1–2 minutes including build.

## 2. How the local test harness works (and why it is honest)

The real application always talks to **Supabase over HTTP and PostgreSQL**. For automated tests without cloud credentials, the harness substitutes only the managed control plane:

```
┌──────────────────────────┐        ┌──────────────────────────────────────┐
│ Playwright / Vitest /    │  HTTP  │ next start (real production build)   │
│ API test client          ├───────►│ http://localhost:3100                │
└──────────────────────────┘        └───────┬───────────────────┬──────────┘
                                            │ SQL (pg)          │ Auth + Storage REST
                                            ▼                   ▼
                              ┌──────────────────────┐  ┌─────────────────────────────┐
                              │ PostgreSQL 16        │  │ tests/support/fake-supabase │
                              │ (real migrations,    │  │ Auth (GoTrue subset) +      │
                              │  real RLS policies)  │  │ Storage REST subset         │
                              └──────────────────────┘  └─────────────────────────────┘
```

- **PostgreSQL is real.** `scripts/local-db.mjs` boots a throwaway cluster (`.tmp/pgdata`, `initdb` + `pg_ctl`), loads [`scripts/sql/local-bootstrap.sql`](../scripts/sql/local-bootstrap.sql) (emulating only `auth.users`, `auth.uid()` and the `anon`/`authenticated`/`service_role` roles that Supabase provides) and applies **the exact five migration files** from `supabase/migrations/`. All RLS policies, triggers, constraints and security-definer functions run unchanged.
- **The Supabase emulator is test-only** ([`tests/support/fake-supabase.mjs`](../tests/support/fake-supabase.mjs)). It implements the GoTrue endpoints used by `@supabase/ssr` and `@supabase/supabase-js` (signup, password/refresh/PKCE token grants, user, logout, recover, verify, resend) and the Storage REST endpoints used by `src/lib/storage.ts` and the browser direct-upload flow (signed upload URLs, signed download URLs, authenticated download, upload, bulk delete). Objects live in memory **only inside the test process**; nothing in the application imports this file. It also exposes `/__test__/…` helpers so tests can inspect stored objects, read the recovery email link and count objects.
- **Nothing is mocked inside the app.** Cookies, JWT session handling, API handlers, validation, quota transactions, Storage REST calls, signed-URL redirects, HTML share-link pages, RLS-scoped queries and the production build are the real code paths.
- **PDF previews run the real PDF.js viewer.** The worker (`public/pdf.worker.min.mjs`, copied from `node_modules/pdfjs-dist/build/pdf.worker.min.mjs`) is served by the production build and committed so previews work on Vercel without a build step. UI tests assert the rendered `<canvas>`, page navigation and fit modes rather than an iframe.
- **Isolation guard:** database tests default to the throwaway local database. If you supply `TEST_DATABASE_URL` pointing outside localhost, the suite refuses to run unless `ALLOW_REMOTE_DB_TESTS=1` — never point it at a database with data you care about (the suite truncates tables).

### Stack orchestration

- [`scripts/lib/test-stack.mjs`](../scripts/lib/test-stack.mjs) — resets the test DB, runs `next build` with test `NEXT_PUBLIC_*` env values, starts the emulator and `next start` on port 3100, waits for health, exposes `restartApp()` and `stop()`.
- [`scripts/run-api-tests.mjs`](../scripts/run-api-tests.mjs) — starts the stack, runs `vitest run --config vitest.api.config.ts`, tears down.
- [`scripts/run-ui-tests.mjs`](../scripts/run-ui-tests.mjs) — starts the stack, runs Playwright (`playwright.config.ts`), tears down.
- [`scripts/verify-persistence.mjs`](../scripts/verify-persistence.mjs) — dedicated restart check.

Useful flags: `node scripts/run-api-tests.mjs --skip-build` (reuse `.next`), `node scripts/run-ui-tests.mjs --skip-build --grep "owner journey"`.

## 3. What each suite covers

### 3.1 Unit — `tests/unit/`

- `signature.test.ts` — real PDF/PNG/JPG/DOCX signatures detected; each documented magic number accepted; text, ELF, Windows PE, HTML, empty buffers and truncated signatures rejected; a generic ZIP or a ZIP missing `word/document.xml` / `wordprocessingml` is **not** accepted as DOCX; declared MIME must match content (generic `application/octet-stream` tolerated when signature is valid); pinned constants (`pdf,png,jpg,docx`, 15 MB, 600 s, 3 versions, problem 3).
- `validation.test.ts` — filename rules: allowed extensions case-insensitively, trimming, rejection of `.jpeg`/`.txt`/`.exe`/no extension/`.pdf`-only, path traversal (`../`, `/`, `\`), control characters, over-long names; MIME→type mapping.
- `format.test.ts` — `formatBytes` (e.g. `8388608 → "8 MB"`, `15728640 → "15 MB"`), quota percentages, `escapeLike`, countdown `10:00`, initials, relative time (fake timers), SHA-256 test vector, 200 unique URL-safe 43-char share tokens, 200 unique 80-bit invite codes with alphabet/no `0/O/1/I`, normalisation/hash consistency.

### 3.2 Database & RLS — `tests/db/`

`rls.test.ts` (16 tests) — every test seeds two+ tenants directly and then runs statements as `campusdrive_app` with real JWT claims (the same `SET LOCAL ROLE` + `set_config` mechanism the app uses), or as `authenticated`/`anon`:

- RLS is enabled on all 11 tables.
- Tenant B sees **zero** rows of tenant A across `tenants`, `tenant_members`, `files`, `file_versions`, `storage_objects`, `share_links`, `activity_logs`, `storage_usage_history`, `invitations`, `profiles`.
- Tenant B **cannot** insert/update/delete any of tenant A's rows (each attempted write fails with `42501` or affects 0 rows); owner A cannot move a file into tenant B; data verified unchanged.
- Members: can read their tenant; **cannot** delete files, edit the workspace, see/create invites, update/delete logs, forge activities as someone else, insert files as someone else, remove the owner or other members; can insert their own events and leave the workspace.
- Owners **cannot** rewrite or delete activity logs / usage history, and cannot insert events attributed to others or to nobody.
- Tenant creation: forging `created_by` is rejected; a huge `quota_bytes` is forced back to `15,728,640`; owner/identity/quota columns are immutable; no DELETE policy; a creator can only bootstrap themselves as **owner**.
- Share links: lifetime > 10 minutes is rejected by the policy; other members cannot revoke someone else's link; the creator or an owner can.
- `has_function_privilege`: `anon` and `authenticated` cannot execute any of the four workflow functions; `campusdrive_app` can. `anon` sees no application rows. Anonymous server context can call only the two share-link functions. `authenticated` (PostgREST path) is also tenant-isolated.

`functions.test.ts` (6 tests, more assertions):

- `app_redeem_invite`: join, consume one use, record `member_joined`; `already_member` does not consume; invalid / expired / revoked / exhausted codes rejected without membership; multi-use codes; **3 concurrent redemptions** of a single-use code → exactly one joins.
- `app_resolve_share_link` + `app_record_share_download`: active link returns file details; unknown/expired/revoked links return only a status (all file fields `NULL`); download increments `access_count`, sets `last_accessed_at` and appends an anonymous `download` activity; expired/revoked downloads return `false`.
- `app_rate_limit`: allows up to limit, then blocks; resets after the window; independent keys; invalid limits deny.
- Triggers: `storage_objects.ref_count` maintained on version inserts/deletes; negative `ref_count` rejected; file version must belong to the same tenant as its file (composite FK); tenant quota immutable.

### 3.3 API & security — `tests/api/`

Every file runs against the production build on `http://localhost:3100` with real PostgreSQL and the emulator. Helpers: [`tests/support/api-helpers.ts`](../tests/support/api-helpers.ts).

- **`health-auth.test.ts` (9 tests)** — `/health` is public, returns the configured roll number (not the placeholder), problem `3`, the exact `EXPECTED_COMMIT` env value and database `ok`; no secret/password strings leak. All 28 protected endpoint/method combinations return `401` without a session (including multipart upload). Forged/garbage cookies → `401`. Unauthenticated `/app`, `/app/files`, `/app/settings`, `/onboarding` redirect to `/login` with `next`. Registration persists a session and creates the profile via trigger; login works, wrong credentials fail; logout invalidates the session; profile read/update works and ignores other users.
- **`tenants.test.ts` (10 tests)** — create/list/get workspace with `role: owner`, 15 MB quota; validation errors and invalid JSON; owner-only updates (member `403`, outsider `404`); workspace creation rate limit (`429` on 11th per hour); invite codes: format, hash-only storage, member/outsider denial, owner list hides plaintext; invite parameter validation; join by code (case/format-insensitive), `409 already_member`, `410 exhausted`; invalid/short/expired/revoked codes (`400`/`410`), revoke conflicts (`409`), member cannot revoke (`403`), non-owner can't list; multi-use codes; 11th invalid redeem attempt in a minute → `429` with `Retry-After: 60`; member list with names/roles; owner removes member; member cannot remove others (`403`); member leaves; owner cannot leave (`400 owner_cannot_leave`); unknown member → `404`.
- **`files.test.ts` (8 tests)** — accepts PDF/PNG/JPG/DOCX, stores real objects under `tenants/{tenantId}/objects/…`, returns metadata + SHA-256, usage updated; rejects text as PDF, PNG as PDF (mismatched MIME and generic MIME), non-DOCX ZIP, `.exe`, `.txt`, declared MIME conflict, empty file, path traversal names, missing file, bad tenant ids, uploads to another tenant — with zero persisted files/objects/quota; listing/search (`ilike`, escaped `%`/`_`), type filter, name/size/date sorting, pagination, limits, member access, outsider `404`; detail/permissions (`canDelete` false for members, true for owners); previews (inline signed URL for PDFs, specific versions, image/docx kinds; the browser renders PDFs with PDF.js rather than an iframe) and downloads (302 → signed attachment, bytes match, version param, `404`/`400` cases, only downloads logged); versioning by same filename (case-insensitive) — 4 uploads retain `[4,3,2]`, oldest object deleted, usage 3000 B; restore clones older content into a new version (`v5` from `v2`, then `v6` from `v4`), rejects current (`already_current`), pruned/unknown/zero versions, updates usage correctly (objects shared), logs `restore`; delete is owner-only (member `403`, outsider `404`), frees bytes, removes blobs, invalidates share links, logs `delete`.
- **`quota-dedup.test.ts` (7 tests)** — 10 MB + 5 MB fit exactly; 6 MB → `413` with message **`Upload rejected. This file requires 6 MB, but only 5 MB is available.`** and detail bytes; tiny file at full quota → `… requires 700 B, but only 0 B is available.`; file larger than quota rejected with 15 MB available; failed uploads leave no file/object/quota; delete frees immediately (member cannot delete); **5 concurrent 4 MB uploads → exactly 3 succeed, 2 fail 413, used 12 MB**; 3 concurrent same-name uploads serialise into versions 1–3; version eviction projection (a 6 MB v5 after a 5 MB eviction frees exactly 5 MB → message `requires 6 MB, but only 5 MB is available`, `freedByVersionEvictionBytes: 5 MB`); dedup: identical 8 MB content across three filenames counted once (objectCount 1, ref_count 3), a different 6 MB fits (proves dedup), 2 MB new content rejected with only 1 MB available, deleting references keeps the object until the last one goes; cross-tenant identical content → two objects, separate quotas, deleting in tenant A doesn't affect tenant B.
- **`sharing-isolation.test.ts` (10 tests)** — share creation returns `/s/{43-char token}` URL, 600 s TTL exact, DB stores only SHA-256(token), share logged; anonymous open → 302 to signed Storage URL with `no-store`/`no-referrer`, attachment bytes match, access counted, anonymous `download` activity logged, link reusable, tampered signed URL rejected; expired link → **410 HTML “This link has expired”** with no file name/MIME/email and zero access count; revoked link → **410 “This link was revoked”**, creator/owner can revoke, other member `403`, `/s/` no longer works, idempotent revoke; unknown/malformed tokens → 404 HTML “Link not found” without file info; deleting the file cascades share links (404); Shared Links listing statuses, filters, `canRevoke` per role, outsider 404; share creation rate limit (31st → `429`, `Retry-After: 60`) and per-token resolve rate limit (61st open → `429` HTML, other tokens unaffected). **Adversarial isolation:** tenant B owner and member hit 23 tenant A endpoints (reads, updates, deletes, uploads, upload-url, finalize, invites, members, share-links, restore, download, preview) → every one `404 not_found` with no tenant name, file name or email in the response; tenant A's usage/files/members/activity/invite unchanged; tenant A's share link still works; members of A can't touch B. Tampered query/body IDs are ignored (`?tenantId=other`, `fileId`, PATCH body `id`, same filename in another tenant creates a separate file, cross-tenant invite joins only its own tenant, separate storage objects per tenant).
- **`analytics-activity.test.ts` (8 tests)** — direct upload flow: upload-url → PUT to signed URL → JSON finalize validates, stores, dedups, logs, cleans staging, replay rejected (`400 upload_expired`); upload-url validation (extension, MIME, 16 MB size → exact message, zero size, traversal, bad tenant, outsider); invalid bytes uploaded to staging → `415` at finalize, staging cleaned, no quota used; quota enforced at finalize (`requires 6 MB, but only 5 MB is available.`), signed upload URL single-use. Activity log: upload, download, share, restore, delete + workspace creation recorded in order with actor (current profile name), file names, metadata and timestamps; filters (`uploads`, `downloads`, `shares`, `restores`, `deletes`, `workspace`) return only matching actions; cursor pagination walks the full feed without duplicates; `PATCH`/`DELETE` on activity not allowed (`404/405`); member can read, outsider `404`; no cross-tenant leakage. Analytics: new workspace → one real data point, zeros, four distribution rows, invalid range `400`, outsider `404`; real uploads/downloads/shares/restores reflected exactly (used 4500 B, 4 versions, 3 objects, distribution per type), deletion updates immediately; historical series built from backdated real snapshots and activity (7-day window = 7 points, 30-day window clamped to workspace creation = 11 points, `all` = 11 points, carried-forward usage, no invented pre-creation data). Profile GET/PATCH.
- **`health-auth.test.ts`** also covers the auth callback invalid-code path.

### 3.4 Browser UI — `tests/ui/` (Playwright, Chromium)

Tests create users/workspaces fast through the real API, inject the resulting session cookies into the browser context, and then drive the **real production UI**.

- **`auth-onboarding.spec.ts` (2 tests)** — visiting `/app/files` while signed out redirects to `/login?next=…`; empty registration form shows field errors; register → onboarding; invite code client validation; create workspace → overview (greeting + getting-started panel); sign out via account menu; wrong password shows “Incorrect email or password.”; correct login lands in the same workspace and storage count (`0 B of 15 MB used`); signed-in visit to `/login` redirects to `/app`. Invalid auth callback redirects to login with a clear alert.
- **`owner-journey.spec.ts` (1 long serial test)** — empty state; upload 4 files via the dialog (queue shows 4 × “Uploaded to private cloud storage”); debounced search, empty search state, clear filters; type filter; list view + size sort; PDF preview in the in-app **PDF.js viewer** (a 3-page fixture: the `<canvas>` is rendered from the short-lived signed Storage URL, the indicator reads “Page 1 of 3”, prev is disabled on page 1, next walks to page 3 where next is disabled, prev returns to page 2; “Fit page” shrinks the canvas to the viewer height and “Fit width” restores it; the “Open PDF in a new tab” link points at the signed URL; download button), image preview with zoom 100 → 150% → fit 100%, DOCX info view; version history; upload a new version **and a 4 MB+ file through the browser** (direct-to-storage flow) → `v2 · 2 versions`; restore v1 through the confirm dialog → `Version 3`, “Restored from v1”, `v3 · 3 versions`; share dialog URL pattern + countdown + copy; Shared Links page shows the cached copy action, revoke via confirm → Revoked and the public `/s/` URL returns 410 “This link was revoked”; owner delete via menu + confirm; Recent page without search toolbar; Activity feed content + filter chips; Analytics renders with real numbers and switches to 30 days; generate/copy/revoke invite code; rename workspace (sidebar updates), storage tab, profile save; sign out.
- **`roles-and-recovery.spec.ts` (5 tests)** — member overview has no owner quick actions; member file menu has Preview/Download/Version history/Share link but **no Delete**; member creates a share link; tampered `?w=<other tenant>` falls back to the member's own workspace with their data only; Members page hides invite management/remove buttons and shows the informational card + Leave; Settings inputs disabled for members. Another tenant's owner with tampered URLs only sees their own data; a deep link to another tenant's file id opens the preview dialog showing “Preview unavailable / File not found.” without the file name; their Members page never shows the other tenant. New user joins via invite code typed in lower case (auto-formatted), sees invalid-code error for an unknown code, joins the real workspace, and the single remaining use is consumed (`410` for the next user). Password reset: request email → open the recovery link from the emulator → `/reset-password` → set a new password → lands in the app; sign out; old password rejected, new password logs in; unknown route shows the branded 404 page. Phone viewport (390×844): desktop sidebar hidden, hamburger opens the drawer, navigation works, file grid, PDF preview (PDF.js canvas, “Page 1 of 1”), analytics and shared links render; landing mobile menu opens and closes.
- **`auth-onboarding.spec.ts`** also asserts landing navigation indirectly via mobile test.

### 3.5 Restart persistence — `scripts/verify-persistence.mjs`

Registers a user via Supabase Auth, creates a workspace, uploads a real PDF through `POST /api/files` (77 bytes, with SHA-256 captured), then **kills and restarts the Next.js server process** while PostgreSQL and Storage remain. With the same session cookies it verifies: file list and hash, quota usage, a working download (302 → short-lived signed URL → identical 77 bytes) and the upload activity entry. Output ends with `PERSISTENCE VERIFIED`.

## 4. Running the tests

```bash
# one-time
npm install
npx playwright install chromium        # only needed for test:ui

# individual suites
npm run test:unit
npm run test:db
npm run test:api
npm run test:ui
npm run verify:persistence

# everything
npm run test:all
```

Notes:

- `test:db` and the API/UI stacks start a private PostgreSQL 16 cluster under `.tmp/pgdata` on port **55432** (`scripts/local-db.mjs`) and **reset the `campusdrive_test` database** on each run. No Supabase account is needed.
- To use a different disposable PostgreSQL for DB tests, set `TEST_DATABASE_URL=postgresql://…` (must be localhost unless `ALLOW_REMOTE_DB_TESTS=1`). The schema must be migrated; the setup runs `scripts/migrate.mjs` against it first.
- `--skip-build` on the API/UI runners skips `next build` and reuses `.next` (make sure it was built with the test env, which the runner does automatically).
- Playwright screenshots/traces of failures land in `test-results/` (git-ignored); `npx playwright show-trace <zip>` opens a trace.
- If a port is busy (`3100`, `54321`, `55432`), the runner reports it; stop the stray `next start`/emulator/dev server first.
- To run a single Playwright test: `node scripts/run-ui-tests.mjs --skip-build --grep "owner journey"`.

## 5. Latest local run (26 Dec 2026, Node 26, macOS)

```
✓ tests/unit (3 files)             30 passed
✓ tests/db   (2 files)             22 passed
✓ tests/api  (6 files)             52 passed
✓ tests/ui   (3 files, Chromium)    8 passed
✓ scripts/verify-persistence.mjs   PERSISTENCE VERIFIED (77 bytes before/after restart)
✓ npx tsc --noEmit                 no errors
✓ next build                       compiled successfully
```

The API tests and UI tests were executed against the real production build with PostgreSQL 16 and the local Auth/Storage protocol emulator; the automated suites do not require cloud credentials. The cloud deployment was verified separately afterwards — see section 6.

## 6. Live deployment verification

Performed on 26 Dec 2026 against **https://campusdrive2.vercel.app** — Vercel Hobby project `campusdrive2` (functions in `dub1`, linked to `xVanshx/campusdrive` `main`) and Supabase Free project `campusdrive` (`eu-west-1`, PostgreSQL 17 with RLS, Auth and private bucket `campusdrive`) — using a real Chromium browser and direct database inspection.

- **Health:** `GET /health` → `{"roll_no":"2500320101290","problem":3,"commit":"<real Vercel SHA>","status":"ok","dependencies":{"database":"ok"}}`; `/pdf.worker.min.mjs` served (1,375,838 bytes).
- **Owner journey (UI):** register (auto-confirmed session → `/onboarding`) → create workspace (`15 MB`) → upload 5 files: 4 multipart (`report.pdf` 3-page, `poster.png`, `team-photo.jpg`, `handbook.docx`) + a 4 MB PDF through the direct-to-storage flow (signed upload URL → PUT to Supabase Storage → finalize); usage `4.67 MB of 15 MB`.
- **Previews:** PDF.js rendered page 1 of 3 on a canvas (940×1330) from a 60 s signed Supabase URL; next/prev walked pages 1→2→3→2 with correct disabled states; fit-page shrank the canvas to 333×472 and fit-width restored it; image zoom 100→150→100%; DOCX info view.
- **Versioning:** second `report.pdf` upload → `v2 · 2 versions`; restore v1 → `v3 · 3 versions` with “Restored from v1”; the DB showed v3 referencing the same storage object as v1 (shared-object restore) and v2 a separate object.
- **Share links:** create link (`https://campusdrive2.vercel.app/s/<43 chars>`, countdown 10:00) → anonymous `GET` returns `302` to a signed `…supabase.co/storage/v1/object/sign/…` URL → `200` with PDF bytes (`%PDF-`) → revoke in the UI → same URL returns `410` with “This link was revoked”. DB: `expires_at − created_at = 600 s`, `access_count = 1`, `token_hash = SHA-256(token)` (64 hex, no plaintext).
- **Activity & analytics:** restore/share/share_revoked/download events present; Recharts charts render real snapshots; the `30 days` tab works.
- **Invite & member:** owner generated a 3-use code; the DB stores only `SHA-256(canonical code)` (64 hex, no plaintext), `used_count = 1`; a second user registered, joined via onboarding and landed as **Member**.
- **Roles (live):** the member's file menu has Preview / Version history / Share link but no Delete; `DELETE /api/files/<id>` as member → `403 forbidden`; the Members page hides invite controls. A tampered `?w=<other>` falls back to the member's own workspace.
- **Cross-tenant isolation (live):** an outsider account created its own workspace, then probed 19 endpoints for another workspace (files list/detail/download/preview/versions, restore, share create, file delete, share-link delete, member removal, multipart upload, tenant get/patch/usage/activity/analytics/members/invites list+create) → **every one returned `404 not_found`** with no workspace or file names in the body; `/api/tenants` listed only their own workspace.
- **Database / RLS (live):** 11 application tables with RLS enabled, 29 policies, 10 `SECURITY DEFINER` `app_*` functions (plus `app_uid`), 5 migrations recorded, private bucket `campusdrive` (15,728,640-byte limit, 4 MIME types). As `campusdrive_app` with a member's JWT claims, the member saw their workspace's 5 files and 1 tenant; `UPDATE` and `DELETE` on `activity_logs` affected **0 rows**; with no JWT claims every count was 0.
- **Hygiene:** every test user, workspace, row and Storage object created by the smoke checks was removed (`auth.users`, `tenants`, `files`, `storage.objects` all back to 0; the 5 migrations and schema are retained).

## 7. Adding your own tests

- **Unit:** drop a `*.test.ts` file in `tests/unit/`; use `tests/support/fixtures.ts` (`makePdf`, `makePng`, `makeJpg`, `makeDocx`, `makeZip`, `makeFile(ext, exactSize, seed)`).
- **DB:** use `tests/db/helpers.ts` (`resetDatabase`, `createUser`, `createTenant`, `seedFile`, `asUser`, `asRole`, `asAdmin`, `expectPgError`). Mark destructive tests in `tests/db/` only.
- **API:** use `tests/support/api-helpers.ts` (`registerUser`, `api`, `createWorkspace`, `createInvite`, `joinWithInvite`, `uploadFile`, `directUpload`, `downloadFile`, `getUsage`, `fakeObjects`, `createDbPool`, ...). Every test creates fresh users so the database-backed rate limits do not interfere across tests.
- **UI:** use `tests/ui/helpers.ts` (`apiRegister`, `createWorkspace`, `createInvite`, `addSession`, `filePayload`, `uploadViaApi`, `fetchRecoveryLink`). Prefer `data-testid` attributes that already exist in the app.
