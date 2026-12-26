# CampusDrive

**One cloud. Every club. Private spaces.**

A production-grade, multi-tenant SaaS cloud file vault for **ABES Engineering College** — built for **ABES Cloud Hackathon 2026, Problem Statement 3**. Every club, department, society or student community gets its own isolated workspace with private object storage, a 15 MB quota, automatic versioning, expiring share links, activity logs and storage analytics.

<p>
  <img src="docs/screenshots/landing-hero.png" alt="CampusDrive landing page" width="100%" />
</p>

| Overview | File manager | Analytics |
| --- | --- | --- |
| ![Overview](docs/screenshots/overview.png) | ![Files](docs/screenshots/files-grid.png) | ![Analytics](docs/screenshots/analytics.png) |

<p>
  <a href="docs/demo/campusdrive-demo.mp4"><img src="docs/demo/campusdrive-demo-poster.jpg" alt="CampusDrive 2-minute demo video" width="100%" /></a>
</p>

> **▶ 2-minute demo video:** [`docs/demo/campusdrive-demo.mp4`](docs/demo/campusdrive-demo.mp4) — a narrated walkthrough recorded from the real production build (storyboard and transcript in [`docs/demo/`](docs/demo/README.md)).

> **Author:** Vansh Saxena (`xVanshx`) · **Roll number:** 2500320101290 · **Repository:** https://github.com/xVanshx/campusdrive

---

## 1. Project overview

### What CampusDrive does

CampusDrive is one cloud deployment shared by many independent campus tenants. A student signs up, creates a workspace for their club (or joins one with an invite code) and immediately gets a private file vault:

- **Real authentication** with Supabase Auth (email + password, session cookies, email confirmation, password reset through PKCE email links).
- **Workspaces (tenants)** with owner and member roles, invite codes that expire and have usage limits, member management and workspace settings.
- **Private cloud storage** on Supabase Storage. PDF, PNG, JPG and DOCX files are validated by **magic bytes**, container structure (DOCX), declared MIME type and extension — never by the filename alone.
- **15 MB storage quota** per workspace, enforced by the backend and the database with exact human-readable error messages, safe under concurrent uploads.
- **Automatic versioning**: uploading a file with an existing name creates a new version; only the three most recent versions are kept; older versions can be restored by cloning them into a new version.
- **SHA-256 content deduplication** within each tenant with reference counting — identical content is stored once and counted once; identical files in different tenants never share a physical object.
- **Expiring public share links** (`/s/{token}`) that live for exactly **10 minutes**, are stored only as SHA-256 hashes, can be revoked, and redirect to a 60-second signed Storage URL.
- **Append-only activity logs** for uploads, downloads, share links, restores, deletes and workspace/membership events — no API and no database policy allows editing history.
- **Storage analytics** (7 days / 30 days / all time) built from real snapshots recorded after every storage change, rendered with Recharts.
- **Browser previews**: in-app PDF viewer (PDF.js canvas rendered from a short-lived signed URL, with page navigation and fit-page / fit-width modes), zoomable image modal, DOCX information view with download.
- **Premium, responsive UI** — light theme by default, optional dark theme, usable on phones, tablets and desktops.

### Screens in the product

| | |
| --- | --- |
| **Public landing page** — hero, live product preview, features, how it works, security and infrastructure sections | ![Landing](docs/screenshots/landing-full.png) |
| **Authentication** — split-screen login / register / forgot password / reset password | ![Login](docs/screenshots/login.png) |
| **Onboarding** — create a workspace or join with an invite code | ![Onboarding](docs/screenshots/onboarding.png) |
| **File manager** — grid/list views, search, filters, sorting, drag & drop, multi-select, context menus | ![Files](docs/screenshots/files-grid.png) |
| **Upload dialog** — per-file progress, version detection, validation errors, remaining storage | ![Upload](docs/screenshots/upload-dialog.png) |
| **Previews** — PDF (PDF.js viewer with page navigation + fit modes), images (zoom + fit), DOCX (safe info view) | ![Preview](docs/screenshots/preview-docx.png) |
| **Version history** — restore with confirmation; history is never rewritten | ![Versions](docs/screenshots/versions.png) |
| **Share links** — one-time display, live countdown, copy and revoke | ![Share](docs/screenshots/share-dialog.png) |
| **Shared Links page** — statuses (active / expired / revoked), access counts, revoke | ![Links](docs/screenshots/shared-links.png) |
| **Activity** — append-only audit trail with filters and date grouping | ![Activity](docs/screenshots/activity.png) |
| **Analytics** — real storage trend, upload/download activity and deduplicated type distribution | ![Analytics](docs/screenshots/analytics.png) |
| **Members** — roles, invite codes with expiry/usage limits, removal | ![Members](docs/screenshots/members.png) |
| **Settings** — workspace, storage explanation and profile | ![Settings](docs/screenshots/settings.png) |
| **Dark theme** and **mobile** layouts | ![Dark](docs/screenshots/dark-overview.png) ![Mobile](docs/screenshots/mobile-overview.png) |

### Roles and permissions

| Action | Owner | Member | Outsider / other tenant |
| --- | :-: | :-: | :-: |
| List, search and preview files in the workspace | ✅ | ✅ | 404 |
| Upload files and new versions | ✅ | ✅ | 404 |
| Download files and older versions | ✅ | ✅ | 404 |
| Restore an older version (clones into a new version) | ✅ | ✅ | 404 |
| Create share links | ✅ | ✅ | 404 |
| Revoke share links | ✅ (any link) | ✅ (own links only) | 404 |
| Delete files | ✅ | ❌ 403 | 404 |
| View members, activity, analytics, usage | ✅ | ✅ | 404 |
| View the invite list, generate or revoke invite codes | ✅ | ❌ 403 / hidden | 404 |
| Remove members / change workspace settings | ✅ | ❌ 403 / hidden | 404 |
| Leave the workspace | ❌ (owners cannot orphan a workspace) | ✅ | — |

The UI never renders controls a role cannot use, **and** every API handler and PostgreSQL policy enforces the same matrix independently.

### Honest project status

- ✅ The full application is implemented and verified against real PostgreSQL (PostgreSQL 16 locally, Supabase PostgreSQL 17 in production) and a protocol-level Supabase Auth/Storage emulator — the exact production build is exercised end-to-end.
- ✅ Automated tests pass: **30 unit tests, 22 database/RLS tests, 52 API/security tests, 8 Playwright browser tests**, plus a **server-restart persistence check** (details in [`docs/TESTING.md`](docs/TESTING.md)).
- ✅ **Live on Vercel Hobby + Supabase Free:** **https://campusdrive2.vercel.app** · **https://campusdrive2.vercel.app/health** — Vercel project `campusdrive2` (linked to this repository's `main`, functions in `dub1`) and Supabase project `campusdrive` (`eu-west-1`, PostgreSQL 17, Auth, private bucket). `/health` reports `roll_no: "2500320101290"`, `problem: 3`, the real Vercel commit SHA, `status: "ok"` and `database: "ok"`. A live browser smoke test on the deployed build verified sign-up, workspace creation, multipart + 4 MB direct-to-storage uploads, PDF.js preview from signed Storage URLs, versioning/restore, share-link creation and revocation (`410`), activity, analytics, invite/join, role restrictions and **19 cross-tenant API probes returning `404`** with no data leakage; all test data was removed afterwards ([live verification details](docs/TESTING.md#6-live-deployment-verification)).
- 🔁 To deploy your own copy on free tiers, follow [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) (about 15 minutes).

---

## 2. System parameters

All hackathon-specific values live in one file — [`src/config/app-config.ts`](src/config/app-config.ts) — and are mirrored in database constraints/policies so they cannot be bypassed by a direct API call.

| Parameter | Value | Where it is enforced |
| --- | --- | --- |
| Problem statement | **3** | `APP_CONFIG.problemStatement`, returned by `GET /health` |
| Tenant storage quota | **15 MB** (`15 × 1024 × 1024 = 15,728,640` bytes) | App config, `tenants.quota_bytes` check + immutability trigger, `tenants_insert`/`tenants_update` RLS policies, atomic quota check in `finalizeUpload()` |
| Share-link lifetime | **10 minutes** exactly (`created_at → expires_at = 600 s`) | `make_interval(secs => 600)` in the insert, `share_links_insert`/`share_links_update` RLS check (`expires_at ≤ created_at + 10 minutes`), backend expiry check in `app_resolve_share_link()` |
| Retained versions | **3** (a 4th upload automatically removes the oldest) | `finalizeUpload()` / `restoreVersion()` prune logic, `file_versions` ordering |
| Allowed formats | **PDF, PNG, JPG, DOCX** | Extension allow-list + signature detection (magic bytes / DOCX ZIP structure) + declared MIME check + Storage bucket `allowed_mime_types` |
| Max upload size | 15 MB (cannot exceed the whole quota) | `POST /api/files` guard, quota check, `initiateDirectUpload` pre-check |
| Deduplication | SHA-256 per tenant, reference counted | `storage_objects` unique `(tenant_id, sha256)` + `file_versions` triggers maintaining `ref_count` |
| Share token | 32 random bytes (`base64url`, 256 bits); only SHA-256 hash stored | `generateShareToken()` / `hashShareToken()`, `share_links.token_hash` |
| Invite code | 16 chars × 32-symbol alphabet (80 bits), `XXXX-XXXX-XXXX-XXXX`; only SHA-256 hash stored | `generateInviteCode()`, `app_redeem_invite()` |
| Roll number | `2500320101290` (in `app-config.ts`; `ROLL_NO` env overrides) | `GET /health` |
| Commit hash | `VERCEL_GIT_COMMIT_SHA` (or `GIT_COMMIT_SHA`) | `GET /health` — never a fake value |

**These defaults are never silently changed.** If you genuinely need different limits, change `APP_CONFIG` *and* the matching SQL constraint/policy (they are commented with the parameter name), then re-run the test suites — several tests assert the exact numbers above.

Additional fixed limits: max 3 versions, max 200-char password, max 60-char workspace name, max 80-char profile name, page size ≤ 48 files, activity page ≤ 100 events, rate limits (below).

---

## 3. Technical architecture

![CampusDrive architecture diagram](docs/architecture-diagram.png)

*Source: [`docs/architecture-diagram.svg`](docs/architecture-diagram.svg) · PNG: [`docs/architecture-diagram.png`](docs/architecture-diagram.png)*

### 3.1 Layers, cloud services and service models

| Layer | Service used | Service model | Why this model fits |
| --- | --- | --- | --- |
| Frontend (UI) | **Next.js 15 App Router + React 19 + TypeScript + Tailwind CSS + Recharts + Lucide + React Hook Form + Zod**, hosted on **Vercel Hobby** | **PaaS** (frontend + serverless hosting) | Zero server management, immutable deployments, global CDN, Git-based releases. The UI is delivered as static/SSR React from the same project that hosts the API. |
| Backend / REST API | **Next.js Route Handlers on Vercel Serverless Functions (Node.js runtime)** + Edge Middleware | **PaaS / FaaS** | Stateless functions scale per request and need no servers; they are co-located with the frontend and deploy atomically with it. Free Hobby tier is sufficient for a hackathon. |
| Database | **Supabase PostgreSQL 16** (managed Postgres with Row Level Security) | **PaaS** (managed database) | The *database itself* enforces tenant isolation via RLS and transactional guarantees (locks, constraints, triggers), not just application code. Managed backups, connection pooler and observability come for free. |
| Authentication | **Supabase Auth (GoTrue)** | **SaaS / managed BaaS** | Handles password hashing, JWT sessions, email confirmation and password recovery links securely without us storing credentials. |
| Object storage | **Supabase Storage** (S3-compatible, private bucket) | **SaaS / managed BaaS** | Files never touch the Vercel filesystem or function memory for downloads; the browser talks directly to storage via signed URLs, and large uploads go directly to storage through one-time signed upload URLs. |
| Source control & CI | **GitHub** | **SaaS** | Every push to `main` triggers a Vercel production deployment. |
| Hosting for the test harness (not production) | Local PostgreSQL 16 + a Node test-only Supabase protocol emulator | Local | Lets automated tests run against the real production build without cloud credentials; never deployed with the app. |

**Everything runs on free tiers:** Vercel Hobby, Supabase Free and GitHub. No paid hosting, no credit card, no other platform (no Render, AWS, GCP, DigitalOcean or Railway).

### 3.2 Multi-tenancy and tenant isolation

CampusDrive is a *shared-database, shared-schema* multi-tenant system. Tenant isolation is enforced in **four independent layers** so a single mistake cannot leak another workspace's data:

1. **Authentication (identity):** the user ID always comes from a verified Supabase Auth session cookie (`supabase.auth.getUser()`). It is never read from a request body, query string or header. Missing, forged or revoked sessions receive `401`.
2. **Backend authorization (membership & role):** every handler resolves the resource first (file → tenant, tenant → membership) using the verified user and returns **404** for resources the caller cannot access (so the API does not confirm that another tenant's IDs exist). Owner-only operations (`DELETE file`, workspace update, invite management, member removal) return **403** for members. Tenant IDs supplied by the client are only ever used as *lookup keys*, never trusted as authorization.
3. **PostgreSQL Row Level Security (database):** every user-scoped transaction runs as the non-privileged `campusdrive_app` role with the user's JWT claims set on the transaction (`request.jwt.claims`, `request.jwt.claim.sub`). RLS is enabled on **all 11 tables**; policies call `app_is_member(tenant_id)` and `app_is_owner(tenant_id)` (security-definer helpers). If application code forgot a `WHERE tenant_id = …`, PostgreSQL still returns zero rows. The database tests prove this by querying as tenant B with tenant A's exact IDs.
4. **Private object storage (data):** the `campusdrive` bucket is private. No anonymous or authenticated storage policies exist; only the server's service-role key (never exposed to the browser) can sign URLs. Stored object paths are `tenants/{tenantId}/objects/{objectId}` — random UUIDs, no user file names, no path traversal. Object rows are also constrained to a tenant's own files by composite foreign keys (`file_versions(file_id, tenant_id)`, `share_links(file_id, tenant_id)`), so a row can never reference another tenant's file.

Additional hardening:

- **RLS policies are the only way** for `campusdrive_app` to reach data; the four workflow functions (`app_rate_limit`, `app_redeem_invite`, `app_resolve_share_link`, `app_record_share_download`) are `SECURITY DEFINER` with a pinned `search_path`, validate their inputs and `auth.uid()`, and are executable **only** by `campusdrive_app` (revoked from `PUBLIC`, `anon`, `authenticated`).
- **Append-only history:** `activity_logs` and `storage_usage_history` have `SELECT`/`INSERT` policies only. No role — not even an owner — can `UPDATE` or `DELETE` them.
- **Tenant column protection:** a trigger forces `quota_bytes = 15728640` and makes `id`, `created_by`, `created_at`, `quota_bytes` immutable on `tenants`.
- **Anon share resolution** runs in a transaction with no JWT claims (`withAnonymous`): RLS hides every table; only the two narrow share-link functions are executable.
- **Direct PostgREST access** (if someone used the public anon key with a user JWT) is also covered by RLS for the standard `authenticated` role, and the workflow functions are not callable by it.
- **Service-role key** is read only in server modules (`src/lib/storage.ts`) and is never sent to the browser. `.env*` files are git-ignored; `.env.example` contains placeholders only.

### 3.3 Database design

Normalised PostgreSQL schema in [`supabase/migrations/`](supabase/migrations):

| Table | Purpose | Key columns / constraints |
| --- | --- | --- |
| `profiles` | Display name & email, 1:1 with `auth.users` (auto-created by trigger) | `id → auth.users`, `full_name` |
| `tenants` | Workspace; fixed quota & owner | `quota_bytes = 15728640` (trigger-protected), `type ∈ club, department, society, other` |
| `tenant_members` | Membership and role | PK `(tenant_id, user_id)`, `role ∈ owner, member` |
| `invitations` | Hashed invite codes with expiry & usage limits | `code_hash` unique (SHA-256), `used_count ≤ max_uses`, `expires_at > created_at` |
| `storage_objects` | One physical object per unique content per tenant (dedup) | unique `(tenant_id, sha256)`, `object_path` unique, `ref_count ≥ 0` |
| `files` | Logical file, current version pointer & denormalised current metadata | unique `(tenant_id, name_normalized)`, `current_version_number` |
| `file_versions` | Immutable version records → storage object | unique `(file_id, version_number)`, composite FK `(file_id, tenant_id)` |
| `share_links` | Hashed share tokens with 10-minute expiry & access counters | `token_hash` unique, composite FK `(file_id, tenant_id)` cascade |
| `activity_logs` | Append-only audit events (bigserial id cursor) | action check-list, `file_id` ON DELETE SET NULL |
| `storage_usage_history` | Real usage snapshots after storage changes | `used_bytes, object_count, file_count, version_count, reason` |
| `rate_limits` | Fixed-window counters shared across serverless instances | PK `key`; no direct table privileges for app roles |

Migrations (`supabase/migrations/0001…0005`) create the schema, helper functions, RLS policies/grants, security-definer workflows and the private Storage bucket. They are applied once and tracked in `schema_migrations` by [`scripts/migrate.mjs`](scripts/migrate.mjs) — or can be pasted into the Supabase SQL editor in order.

### 3.4 How object storage works

- **Bucket:** `campusdrive`, created private (`public = false`, 15 MB file limit, four allowed MIME types).
- **Layout:** immutable objects at `tenants/{tenantId}/objects/{objectId}`; direct uploads are staged at `tenants/{tenantId}/staging/{uploadId}` and removed after finalization.
- **Server-only access:** uploads, sign, and delete calls use the service-role key from Vercel server code (`src/lib/storage.ts`).
- **Downloads:** `GET /api/files/{id}/download` verifies session + membership, logs a `download`, asks Storage for a signed URL valid for **60 seconds**, and replies `302`. The bytes flow from Supabase Storage to the browser, not through Vercel.
- **Uploads on Vercel Hobby:** function request bodies are capped at **4.5 MB**, so the client uses
  - **≤ 3.5 MB:** `POST /api/files` as `multipart/form-data` (drawn with real upload progress via XHR), or
  - **> 3.5 MB (up to 15 MB):** `POST /api/files/upload-url` → one-time signed upload URL → browser `PUT`s straight to Storage → `POST /api/files` with JSON `{ tenantId, fileName, uploadId }` re-downloads the staged object, validates bytes, applies quota/dedup/versioning exactly like the multipart path, and deletes the staging object.
  `NEXT_PUBLIC` code never sees the service key. Both paths share one `finalizeUpload()` implementation.
- **No local filesystem storage** is used for persistent files anywhere.

### 3.5 How versioning and restore work

- File identity = `(tenant_id, lower(trimmed filename))`.
- Uploading an existing name increments `current_version_number` and inserts a row in `file_versions` referencing a storage object. A trigger increments `storage_objects.ref_count`.
- When more than **3** versions would exist, the oldest version row is deleted in the same transaction; its object's `ref_count` decrements, and any object that reaches `0` references is deleted from Storage **after** the database commit.
- **Restore** never rewrites history: it appends a new version that points at the *same* storage object as the chosen older version (`restored_from_version` records the source). The oldest version is rotated out as usual. Restoring the current version is rejected (`400 already_current`).
- `files` caches current `mime_type/size_bytes/sha256` for fast listing; the authoritative content lives in `file_versions → storage_objects`.

### 3.6 How the quota is calculated (exactly)

- **Used bytes** = `SUM(storage_objects.size_bytes)` for the tenant `WHERE ref_count > 0`. Because identical content within a tenant maps to one object, it is counted **once**, however many files/versions reference it. Objects are never shared across tenants, so each tenant is charged independently.
- **Remaining** = `15 MB − used`; percentage = `used / quota × 100`.
- Every upload/restore/delete runs `finalizeUpload()` etc. inside one transaction that first takes `pg_advisory_xact_lock(hashtextextended(tenant_id, 0))`. This serialises quota changes **per tenant** without blocking other tenants.
- Before writing, the upload path computes the **projected** usage: `used + (new object ? size : 0) − (space freed by the version that will be evicted, if its object reaches ref_count 0)`. If a new physical object is needed and `size > quota − projectedUsed`, it rolls back with **HTTP 413** and the exact message:
  > `Upload rejected. This file requires 6 MB, but only 5 MB is available.`
  plus `details: { requiredBytes, availableBytes, quotaBytes, usedBytes, freedByVersionEvictionBytes }`.
- Concurrent uploads are tested: five simultaneous 4 MB uploads on an empty workspace produce exactly three `201`s, two `413`s and 12 MB used — never more than 15 MB.
- Deleting a file cascades versions, decrements ref counts, removes zero-reference objects (after commit) and records a new snapshot; the freed space is immediately available.

### 3.7 How expiring share links work

1. `POST /api/files/{id}/share` (member or owner; rate-limited 30/min/user) generates a 256-bit random token with `crypto.randomBytes(32).toString('base64url')`.
2. The database stores **only `SHA-256(token)`**. The response returns the URL once: `{NEXT_PUBLIC_APP_URL or request origin}/s/{token}`.
3. `created_at` and `expires_at = created_at + INTERVAL '10 minutes'` are written in the same statement; the RLS policy rejects anything longer than 10 minutes.
4. `GET /s/{token}` (public, unauthenticated):
   - rejects implausible tokens with `404` before touching the database;
   - runs `app_resolve_share_link(hash)` as the anonymous RLS role (60 requests/min/token rate limit), which returns file details **only** if the link exists, is not revoked, is not expired and the file still exists; otherwise just a status (`not_found`, `expired`, `revoked`, `file_missing`);
   - `expired` / `revoked` → **HTTP 410** HTML page with a clear message and **no file information**; unknown token → **404**;
   - on success it calls `app_record_share_download()` (increments `access_count`, sets `last_accessed_at`, appends an anonymous `download` activity event), signs a **60-second** Storage URL and returns `302`. Headers include `Cache-Control: no-store`, `Referrer-Policy: no-referrer`, `X-Robots-Tag: noindex`.
5. Deleting a file cascades to its share links, so they stop working immediately.
6. **Revoking:** the creator or a workspace owner can revoke an active link (`DELETE /api/share-links/{id}`); revocation is logged. Links are “shown once” by design — because only hashes are stored, the Shared Links page can copy a link only in the browser session that created it (kept in `sessionStorage`), otherwise it offers to generate a fresh link.

### 3.8 How deduplication works

- The server computes `SHA-256(bytes)` after content validation.
- `storage_objects` has `UNIQUE (tenant_id, sha256)`. If a row exists in the same tenant, the upload (or restore) reuses it — no Storage `POST`, no extra quota — and the new `file_versions` row increments `ref_count` via trigger.
- If the hash exists only in another tenant, a new object is created; nothing is shared across tenants (tested).
- Deletion/pruning decrements `ref_count`; objects are removed only when `ref_count = 0`.

### 3.9 Why CampusDrive is stateless

Neither the browser, Vercel functions nor middleware keep persistent application state:

- sessions live in Supabase Auth (JWT cookies on the browser);
- metadata lives in Supabase PostgreSQL;
- bytes live in Supabase Storage;
- rate limits live in PostgreSQL (`rate_limits`);
- share-link URLs are not stored (only hashes) — the browser's `sessionStorage` is merely a convenience copy cache and holds no authoritative data.

Any function instance can serve any request, and restarting/redeploying the app loses nothing. The persistence check (`npm run verify:persistence`) restarts the Next.js server process mid-test and confirms the same session, file list, usage, activity and downloadable bytes remain.

### 3.10 Security controls summary

| Threat | Control |
| --- | --- |
| Cross-tenant read/write (IDOR) | Verified session → membership lookup → RLS-scoped queries; 404 on non-members; proven by 52 API tests (including 50+ cross-tenant attack attempts) and 22 DB tests |
| Privilege escalation (member → owner) | Role checks in code + RLS; only a workspace creator can insert the first owner membership; members cannot remove owners or edit workspace settings |
| Forged uploads (renamed executables, fake DOCX, MIME spoofing) | Magic-byte signatures (`%PDF-`, PNG, JPEG), ZIP container check for `[Content_Types].xml` + `word/document.xml` + `wordprocessingml`, declared MIME vs actual vs extension, non-empty, filename sanitisation |
| Quota bypass via races | Per-tenant `pg_advisory_xact_lock`, projection including evictions, DB constraint, concurrency tests |
| Share-link brute force / reuse | 256-bit tokens, hash-only storage, rate limit 60/min/token, 10-minute expiry, 60-second signed URLs |
| Invite code brute force | 80-bit codes, hash-only storage, expiry, usage limit, rate limit 10/min/user, atomic row lock |
| Forged/duplicate activity entries | Append-only tables, insert policies bind `user_id = auth.uid()`; anonymous downloads only through security-definer function |
| Stored XSS | React escaping everywhere; no `dangerouslySetInnerHTML`; share-link error pages escape all text; filenames never rendered as HTML |
| CSRF | Cookie-authenticated mutations are JSON-only API calls; Supabase session cookies are `SameSite=Lax`; no state-changing GET endpoints |
| Secret leakage | Service-role key server-only; `.env*` ignored; health endpoint exposes only non-sensitive status; safe error envelope with no stack traces |
| Abuse / DoS | PostgreSQL-backed rate limits per user/token on share creation, uploads, invites, tenant creation, share resolution |
| Open redirects | `safeNextPath()` only accepts single-slash relative paths; auth callback builds redirects from the forwarded Host header |
| Clickjacking / framing & referrer leakage | Share/download responses set `Referrer-Policy: no-referrer` and `no-store`; share pages send `X-Robots-Tag: noindex` |

**Rate limits** (`APP_CONFIG.rateLimits`, stored in PostgreSQL, fixed window):

| Action | Limit | Key |
| --- | --- | --- |
| Uploads (multipart or direct finalize) | 60 / minute | user |
| Share-link creation | 30 / minute | user |
| Invite code generation | 20 / hour | user |
| Invite code redemption attempts | 10 / minute | user |
| Workspace creation | 10 / hour | user |
| Public share-link resolution | 60 / minute | token hash |

### 3.11 Technology stack

- **Next.js 15.5** (App Router, Route Handlers, Middleware), **React 19**, **TypeScript 5.9** (`strict: true`), **Tailwind CSS v4**, **Lucide** icons, **Recharts 3**, **React Hook Form + Zod**, **Sonner** toasts, **next-themes**, Radix UI primitives (Dialog, AlertDialog, DropdownMenu, Tooltip), **PDF.js (`pdfjs-dist`)** for the in-app PDF preview.
- **`pg`** (node-postgres) connecting to Supabase PostgreSQL's transaction pooler; **`@supabase/ssr` + `@supabase/supabase-js`** for auth cookies; direct `fetch` against Supabase Storage REST (service key, server only).
- **Vitest** (unit, database, API suites), **Playwright** (browser suite).
- No ORM, no state-management library, no UI kit template, no CSS-in-JS runtime.

### 3.12 Repository structure

```
campusdrive/
├── src/
│   ├── app/                      # Pages + Route Handlers (App Router)
│   │   ├── page.tsx              # Public landing page
│   │   ├── login|register|forgot-password|reset-password/
│   │   ├── auth/callback/route.ts# PKCE code exchange → session cookies
│   │   ├── onboarding/           # Create or join a workspace
│   │   ├── app/                  # Protected app shell + overview, files, recent,
│   │   │                         #   links, activity, analytics, members, settings
│   │   ├── s/[token]/route.ts    # Public share-link resolver
│   │   ├── health/route.ts       # GET /health
│   │   └── api/                  # REST API (tenants, files, share-links, me)
│   ├── components/               # UI primitives, app shell, files dialogs, landing, charts
│   ├── config/app-config.ts      # Single source of truth for fixed parameters
│   ├── lib/
│   │   ├── api/                  # errors, response envelope, auth guard
│   │   ├── client/               # browser fetch helper, upload (XHR), share cache, types
│   │   ├── db/pool.ts            # pg pool, withUser / withAnonymous (SET LOCAL ROLE + JWT claims)
│   │   ├── files/                # magic-byte signatures, filename/MIME validation
│   │   ├── services/             # tenants, files, share-links, analytics, activity, usage, rate limits
│   │   ├── storage.ts            # Supabase Storage REST (upload, sign, sign-upload, delete)
│   │   ├── supabase/             # browser/server clients, middleware session refresh
│   │   ├── crypto.ts, format.ts, redirect.ts, share-link-page.ts
│   │   └── middleware.ts / src/middleware.ts
│   └── ...
├── supabase/migrations/          # 0001 schema · 0002 helpers · 0003 RLS · 0004 workflows · 0005 bucket
├── scripts/                      # migrate.mjs, local-db.mjs, test runners, verify-persistence.mjs
├── tests/                        # unit/, db/, api/, ui/, support/ (fixtures + Supabase emulator)
├── public/                       # pdf.worker.min.mjs (PDF.js worker served with the preview)
├── docs/                         # architecture diagram, demo video, DEPLOYMENT.md, TESTING.md, screenshots
├── README.md · .env.example · next.config.ts · package.json
```

---

## 4. Proof of zero cost

CampusDrive uses **only free tiers** and never asks for a card.

| Service | Plan used | What we use | Why it stays free for this project |
| --- | --- | --- | --- |
| **Vercel** | Hobby (free) | Static + SSR hosting, serverless functions, Edge middleware, Git deploys | A hackathon project’s traffic and function invocations sit well inside Hobby’s included monthly allowances. We deliberately avoid Pro-only features; large uploads bypass the Hobby 4.5 MB function-body limit by uploading straight to Storage. |
| **Supabase** | Free | Auth (email/password), PostgreSQL, Storage (private bucket), pooler | 50,000 monthly active users far exceeds campus needs; 500 MB database, 1 GB storage and 5 GB egress are plenty for 15 MB workspaces (see the arithmetic below); email links use built-in SMTP (with provider rate limits), no paid SMTP needed. |
| **GitHub** | Free | Public repository + push-to-deploy webhook | Public repos are free; Vercel’s GitHub integration is included in Hobby. |
| **Domain / TLS** | Free | `*.vercel.app` + `*.supabase.co` subdomains | No custom domain or certificate is purchased. |
| **Local verification** | — | Local PostgreSQL 16 + Node.js emulator | Development and the automated test suite run entirely on the developer’s machine (no cloud spend). |

**Capacity arithmetic (no fabricated benchmarks — just the stated free-tier numbers):**
- 50 workspaces × 15 MB = **750 MB** worst-case workspace data → fits in Supabase Free’s **1 GB** storage (leaving room for metadata). 20 workspaces would use at most 300 MB.
- Database rows are tiny (UUIDs, hashes, names); even tens of thousands of files/versions/activity rows are a few megabytes of the 500 MB database allowance.
- Download traffic goes browser ↔ Supabase Storage directly; signed URLs keep the free egress budget for actual file bytes. A 15 MB workspace fully downloaded 300 times would reach 5 GB; for typical club documents (a few hundred KB) this is thousands of downloads per month.
- Only **one** Supabase project and **one** Vercel project are required.

**Live deployment:** the production instance at **https://campusdrive2.vercel.app** runs on **Vercel Hobby** (project `campusdrive2`, function region `dub1`), a **Supabase Free** project (region `eu-west-1`, PostgreSQL 17, Auth and a private Storage bucket) and a public **GitHub Free** repository. No paid plan, add-on or card is used.

**How to verify zero cost yourself:** create the Supabase project on the Free plan (no card required), import the repository in Vercel choosing the **Hobby** plan (no card required), and use the public GitHub repository. Every service’s dashboard shows the plan as Hobby/Free, and no billing profile is needed. Provider limits and quotas can change; check the current pricing pages before relying on a specific number.

---

## 5. Scaling to 800 users

**Assumptions for the estimate** (stated explicitly, not measured): 800 registered users organised into ~40–60 workspaces, roughly 15–25 % active on a busy day (~150 daily active users), peak bursts of 10–20 concurrent requests during club deadlines, files mostly under 2 MB, occasional 5–15 MB uploads. These are planning assumptions — no synthetic benchmark numbers are claimed.

### Expected bottlenecks and how the architecture handles them

| Bottleneck | Why it appears | Current design / mitigation | What to do if load grows beyond the estimate |
| --- | --- | --- | --- |
| **PostgreSQL connections** | Each serverless instance holds its own `pg.Pool`; Vercel scales instances horizontally on demand, and Supabase Free limits direct connections. | Every function uses Supabase’s **transaction pooler** (Supavisor, port 6543) so many short-lived clients multiplex onto few Postgres backends. `DATABASE_POOL_MAX` defaults to **3** per instance with 10 s idle release and `allowExitOnIdle`. Queries are simple and indexed; no long-held connections. | Lower `DATABASE_POOL_MAX` to 1–2, co-locate the Vercel region with the Supabase region (e.g. `iad1` ↔ `us-east-1`) to shorten transaction time, or move to a larger pooler compute tier if concurrency grows. |
| **Serverless execution limits** | Vercel Hobby functions have a 4.5 MB request-body cap and a default/max duration of 300 s; cold starts add latency. | Files > 3.5 MB never pass through a function body — the browser uses a **one-time signed upload URL** and the finalize call only downloads, validates and stores metadata (~1–2 s for 15 MB). All routes are stateless and independently scalable. Heavy upload work is bounded to one tenant at a time. | Fine for 800 users. If CPU-heavy validation grows, stream hashing/zip checks or move finalize to a background queue; Vercel Pro raises limits without code changes. |
| **Write contention per tenant** | Quota correctness requires serialising uploads/restores/deletes per workspace via an advisory lock. | Lock scope is **per tenant**: 40–60 workspaces proceed in parallel; inside a workspace uploads are short. The quota is only 15 MB, so each workspace can hold at most a handful of maximum-size uploads. | If many members of one large workspace upload simultaneously, lock waits grow linearly; watch lock wait time and, if needed, switch from “upload blob inside lock” to “upload to staging outside the lock, reserve/check/commit inside the lock” (the staging flow already exists). |
| **Database read load** (lists, activity, analytics) | Every dashboard page issues several API calls; analytics scans snapshots and activity rows. | All hot paths use indexes (`files(tenant_id, updated_at)`, `activity_logs(tenant_id, id desc)`, `file_versions(file_id, version_number)`, `usage_history(tenant_id, recorded_at)`); per-day snapshot lookup is an index-limited subquery; ranges are clamped to workspace creation; list pages are paginated (≤ 48 items). | Add daily rollup tables or materialised views for analytics when row counts reach millions; cache `/api/tenants` per request; move heavy reports to on-demand background jobs. |
| **Supabase Storage bandwidth** | Uploads/downloads/evictions move file bytes; free egress is limited. | Bytes bypass Vercel entirely (direct browser ↔ Storage via signed URLs and signed uploads), so Vercel’s bandwidth and function time stay small. Deduplication reduces stored bytes; evicting/pruning removes unshared objects; signed URLs expire in 60 s so links cannot be shared as a CDN. | Monitor Storage egress; if it approaches the free quota, add cache headers for previews or move to a paid Supabase tier or S3-compatible storage — the `src/lib/storage.ts` adapter isolates that change. |
| **Authentication round trips** | Middleware and API handlers each call Supabase Auth `getUser` (network hop). | Sessions are refreshed in Edge middleware close to the user; API calls are same-region to Supabase. For 800 users the request volume is small. | Verify JWTs locally with Supabase’s JWKS (`jose`) instead of a network call; cache JWKS; optionally skip the middleware check on `/api/*` and rely on the handler. |
| **Rate limiting** | Counters live in PostgreSQL to work across serverless instances. | Fixed-window updates are single-row upserts by primary key on **per-user/per-token keys**; only hot keys contend (e.g., a single share link opened 60 times/min is blocked at 61). Limits protect brute-force and abuse paths. | Swap the `app_rate_limit()` implementation for Upstash/Redis (an external service) if counter writes show up in DB metrics; the service interface stays the same. |
| **Cold starts & bundle size** | Serverless instances are created on demand; large bundles slow cold starts. | Small dependency set; charts only in client bundles; `pg` externalised; server routes use the Node runtime only where needed. | Keep an eye on p95 latency; Vercel Fluid compute/Pro or a warm-provisioned runtime helps if cold starts become visible. |
| **Vercel Hobby is non-commercial** | Hobby has usage allowances and prohibits commercial use. | CampusDrive is a non-commercial hackathon project, so Hobby fits. | If the college later runs this as a production service, move to an approved paid tier (still the same architecture). |
| **Free-tier ceilings overall** | 800 users is far below Supabase’s 50k MAU and modest for Vercel invocations, but a viral launch or huge file sharing could hit quotas. | Quotas are tiny by design (15 MB per workspace, 10-minute links, 3 versions); dedup saves space; most work is I/O-bound and short. | Track usage dashboards. The first limits likely reached would be Storage egress and database compute; both have straightforward, architecture-preserving upgrades. |

### What would be measured before scaling up (not invented here)

- p50/p95 latency for `GET /api/files` and `POST /api/files` (including lock wait time).
- Supavisor pooler wait time and active connections during peak.
- Storage upload/download throughput and egress per day.
- Function invocation count, cold-start rate and duration.
- Rate-limit rejections (429) per endpoint.

### Elasticity summary

Stateless functions scale horizontally; PostgreSQL’s pooler multiplexes connections; the per-tenant advisory lock keeps correctness without global serialisation; object storage scales independently and is reached directly from browsers. Nothing in the request path needs sticky sessions or a single server, so **800 users is comfortably within the intended range** on free tiers, with clear upgrade paths if the project outgrows them.

---

## 6. Setup and API

### 6.1 Quick start (local development against your Supabase project)

```bash
git clone https://github.com/xVanshx/campusdrive.git
cd campusdrive
npm install
cp .env.example .env.local        # fill in your Supabase keys (ROLL_NO is pre-filled: 2500320101290)
npm run db:migrate                # applies supabase/migrations/*.sql via DIRECT_URL / DATABASE_URL
npm run dev                       # http://localhost:3000
```

In **Supabase → Authentication → URL Configuration**, set:
- Site URL: `http://localhost:3000` (and later your Vercel URL)
- Redirect URLs: `http://localhost:3000/auth/callback`, `https://<your-app>.vercel.app/auth/callback`

Then sign up at `/register`; if “Confirm email” is enabled you will receive a verification link (built-in Supabase email is rate-limited, so for testing a few accounts you can temporarily disable email confirmation in **Authentication → Providers → Email** or configure custom SMTP).

**Offline development / tests without Supabase credentials:** the automated suites start a throwaway local PostgreSQL cluster and a test-only emulator ([details](docs/TESTING.md)) — no cloud accounts needed:

```bash
npm run test:unit                 # 30 unit tests (no database)
npm run test:db                   # 22 PostgreSQL / RLS tests (boots local Postgres automatically)
npm run test:api                  # 52 API + security tests against the production build
npm run test:ui                   # 8 Playwright browser tests
npm run verify:persistence        # restarts the server process and verifies data survives
```

Requirements: Node.js ≥ 20.9 (tested on Node 26), npm, and PostgreSQL 16 binaries for the local test cluster (on macOS: `brew install postgresql@16`; tests also accept `TEST_DATABASE_URL` pointing to a disposable local database).

### 6.2 Environment variables

| Variable | Required | Exposed to browser | Purpose |
| --- | :-: | :-: | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | ✅ | yes (inlined at build) | Supabase project URL (Auth + Storage) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | ✅ | yes | Public anon/publishable key used by `@supabase/ssr` |
| `SUPABASE_SERVICE_ROLE_KEY` | ✅ | **no — server only** | Storage upload/sign/delete (bypasses storage RLS) |
| `DATABASE_URL` | ✅ | no | Supabase Postgres **transaction pooler** URI (port 6543, `sslmode=require`) |
| `DIRECT_URL` | optional | no | Direct/session URI (port 5432) for `npm run db:migrate`; falls back to `DATABASE_URL` |
| `SUPABASE_STORAGE_BUCKET` | optional | no | Defaults to `campusdrive` |
| `ROLL_NO` | recommended | no | Roll number returned by `GET /health`; defaults to the configured `2500320101290` |
| `NEXT_PUBLIC_APP_URL` | optional | yes | Public origin used when building share URLs (falls back to request origin) |
| `DATABASE_POOL_MAX` | optional | no | pg pool size per function instance (default 3) |

`VERCEL_GIT_COMMIT_SHA` is injected automatically by Vercel and reported as `commit` by `/health`. `.env.local` is git-ignored; `.env.example` lists every variable with placeholders only.

`DATABASE_URL` should be the **transaction pooler** URI (port 6543) ending in `?sslmode=require`. Since `pg` 8.16 treats `sslmode=require` like `verify-full`, [`src/lib/db/connection-string.ts`](src/lib/db/connection-string.ts) (and [`scripts/migrate.mjs`](scripts/migrate.mjs)) add `uselibpqcompat=true` for `require`/`prefer`/`verify-ca` so Supabase's pooler certificate is accepted as documented; `disable` and `verify-full` are left untouched.

### 6.3 REST API reference

**Envelope:** success → `{ "data": … }`; error → `{ "error": { "code", "message", "details"? } }`.
**Auth:** all `/api/*` routes require a valid Supabase session cookie → otherwise `401 unauthorized`. Tenant-scoped routes return `404 not_found` when the caller is not a member (no existence leak) and `403 forbidden` when a member attempts an owner-only action.

| Method | Path | Access | Description |
| --- | --- | --- | --- |
| `GET` | `/health` | public | `{ roll_no, problem: 3, commit, status, dependencies: { database } }` |
| `GET` | `/s/{token}` | public | Validate share token (existence, expiry, revocation, file); record download; `302` → 60 s signed URL. Invalid → `404`, expired/revoked → `410` HTML, rate limited → `429` |
| `GET` | `/auth/callback?code&next` | public | Supabase PKCE email-link exchange (signup confirm / password recovery) → redirect |
| `GET` `PATCH` | `/api/me` | user | Read / update own profile (`full_name`, 2–80 chars) |
| `GET` | `/api/tenants` | user | List workspaces the user belongs to, with role, usage, counts |
| `POST` | `/api/tenants` | user | Create a workspace `{ name, type }` → caller becomes **owner** (rate limited 10/h) |
| `POST` | `/api/tenants/join` | user | Redeem invite code `{ code }` → join as member (rate limited 10/min) |
| `GET` `PATCH` | `/api/tenants/{id}` | member / owner | Get workspace details / update name & type (owner only) |
| `GET` | `/api/tenants/{id}/usage` | member | Live quota usage: used, quota, remaining, percentage, counts |
| `GET` | `/api/tenants/{id}/activity?filter=&limit=&cursor=` | member | Activity feed (`all, uploads, downloads, shares, restores, deletes, workspace`), cursor pagination |
| `GET` | `/api/tenants/{id}/analytics?range=7d\|30d\|all` | member | Real snapshot/activity series, summary, type distribution |
| `GET` | `/api/tenants/{id}/members` | member | Member list with roles, names, emails |
| `DELETE` | `/api/tenants/{id}/members/{userId}` | owner (or self for members) | Remove a member or leave the workspace; owners cannot be removed |
| `GET` `POST` | `/api/tenants/{id}/invites` | owner | List invite metadata / generate code `{ expiresInHours 1–168, maxUses 1–50 }` — plaintext code returned once |
| `DELETE` | `/api/tenants/{id}/invites/{inviteId}` | owner | Revoke an active invite code |
| `GET` | `/api/tenants/{id}/share-links?status=all\|active\|expired\|revoked&limit=` | member | Share-link list with statuses, access counts and `canRevoke` |
| `DELETE` | `/api/share-links/{id}` | creator or owner | Revoke a share link immediately |
| `GET` | `/api/files?tenantId=&search=&type=&sort=&order=&page=&limit=` | member | List/search/filter/sort/paginate files (`sort: date\|name\|size`, `type: pdf\|png\|jpg\|docx\|all`, `limit ≤ 48`) |
| `POST` | `/api/files` | member | **Multipart** `tenantId` + `file` (≤ 3.5 MB recommended) **or JSON** `{ tenantId, fileName, uploadId }` to finalize a direct upload. Validates, enforces quota, dedups, versions (max 3), logs upload → `201` |
| `POST` | `/api/files/upload-url` | member | `{ tenantId, fileName, sizeBytes, mimeType }` → `{ uploadId, bucket, path, uploadUrl, token }` one-time signed upload URL (staging path) |
| `GET` | `/api/files/{id}` | member | File metadata, full version list, caller role and permissions |
| `DELETE` | `/api/files/{id}` | owner | Delete file, versions & share links; free storage; log `delete` |
| `GET` | `/api/files/{id}/versions` | member | Version history (newest first) |
| `POST` | `/api/files/{id}/restore` | member | `{ versionNumber }` → clones that version into a new current version; prunes to 3; logs `restore` |
| `POST` | `/api/files/{id}/share` | member | Create share link → `{ share: { id, url: "{origin}/s/{token}", expiresAt, … } }` (token shown once; rate limited 30/min) |
| `GET` | `/api/files/{id}/download?version=` | member | Log `download` → `302` to a 60-second attachment signed URL (current or chosen version) |
| `GET` | `/api/files/{id}/preview?version=` | member | Inline signed URL + `kind` (`pdf \| image \| document`) for the preview modal (not logged as download) |

Status codes used: `200`, `201`, `302`, `400` (validation / invalid invite), `401`, `403`, `404`, `409` (already member / invite not active), `410` (expired/exhausted/revoked invite or share link), `413` (quota / payload), `415` (unsupported or mismatched file), `429` (rate limited, includes `Retry-After`), `500/502/503` (safe generic errors).

**Examples**

```bash
# Health (public)
curl -s https://YOUR-PROJECT.vercel.app/health
# → {"roll_no":"…","problem":3,"commit":"<git sha>","status":"ok", …}

# Public share link: 302 to a short-lived signed Storage URL, or 410 HTML if expired
curl -i https://YOUR-PROJECT.vercel.app/s/<43-char-token>

# Authenticated upload with the session cookies from Supabase Auth
curl -X POST https://YOUR-PROJECT.vercel.app/api/files \
  -H "Cookie: <supabase session cookies>" \
  -F "tenantId=<uuid>" -F "file=@report.pdf;type=application/pdf"
```

### 6.4 Tests and verification

See [`docs/TESTING.md`](docs/TESTING.md) for what every suite covers. Summary from the latest local run:

| Suite | Command | Result |
| --- | --- | --- |
| Unit (validation, magic bytes, crypto, formatting) | `npm run test:unit` | **30 / 30 passed** |
| Database & RLS (real PostgreSQL 16) | `npm run test:db` | **22 / 22 passed** |
| API & security end-to-end (production build + Postgres + Supabase protocol emulator) | `npm run test:api` | **52 / 52 passed** |
| Browser UI (Playwright, desktop + mobile) | `npm run test:ui` | **8 / 8 passed** |
| Restart persistence | `npm run verify:persistence` | **verified** (server process restarted; data intact) |
| TypeScript | `npx tsc --noEmit` | no errors |
| Production build | `npm run build` | succeeds |

The API and UI suites run the real production bundle against real PostgreSQL and a test-only emulator of Supabase Auth/Storage (no cloud accounts required). They are **not** a substitute for the final cloud deployment step in [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md).

### 6.5 Deployment

The live deployment is **https://campusdrive2.vercel.app** (`/health` → `status: "ok"`, `database: "ok"`). Every push to `main` on `xVanshx/campusdrive` deploys to production automatically; the Vercel project's function region (`dub1`) is co-located with the Supabase project (`eu-west-1`).

The complete step-by-step guide for deploying your own copy — Supabase project, migrations, storage bucket, auth URLs, Vercel import, environment variables, `ROLL_NO`, verification checklist and troubleshooting — is in **[`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md)**.

---

## 7. Important links

| Resource | Link |
| --- | --- |
| GitHub repository | https://github.com/xVanshx/campusdrive |
| **2-minute demo video** | [`docs/demo/campusdrive-demo.mp4`](docs/demo/campusdrive-demo.mp4) · [storyboard & transcript](docs/demo/README.md) · [poster](docs/demo/campusdrive-demo-poster.jpg) |
| Architecture diagram (PNG / SVG) | [`docs/architecture-diagram.png`](docs/architecture-diagram.png) · [`docs/architecture-diagram.svg`](docs/architecture-diagram.svg) |
| Deployment guide | [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) |
| Testing guide | [`docs/TESTING.md`](docs/TESTING.md) |
| Environment template | [`.env.example`](.env.example) |
| Product screenshots | [`docs/screenshots/`](docs/screenshots) |
| Application config (fixed parameters) | [`src/config/app-config.ts`](src/config/app-config.ts) |
| Database migrations | [`supabase/migrations/`](supabase/migrations) |
| **Live application** | **https://campusdrive2.vercel.app** |
| **Health endpoint** | **https://campusdrive2.vercel.app/health** — returns roll number `2500320101290`, problem `3`, the live Vercel commit SHA, `status: "ok"` and `database: "ok"` |
| Supabase dashboard | https://supabase.com/dashboard |
| Vercel dashboard | https://vercel.com/dashboard |

> Live deployment verified on 26 December 2026: `/health` reports `status: "ok"` and `database: "ok"`, and the live browser smoke test + cross-tenant isolation probes passed (see [docs/TESTING.md](docs/TESTING.md#6-live-deployment-verification)).

---

## 8. Declaration

I declare that this project was built for **ABES Engineering College, Cloud Hackathon 2026 — Problem Statement 3 (CampusDrive)**, and that:

1. **Originality:** the application design, database schema, RLS policies, API, interface and tests were created for this hackathon. Open-source libraries are used under their respective licences (Next.js, React, Supabase SDKs, Tailwind CSS, Recharts, Lucide, React Hook Form, Zod, Radix UI, Sonner, next-themes, pg, PDF.js (`pdfjs-dist`), Vitest, Playwright).
2. **Use of AI tools (required disclosure):** AI coding assistants were used to accelerate scaffolding, implementation review, test authoring and documentation. Every part of the implementation has been reviewed and is understood by the author, who can explain the architecture, tenant isolation model, quota/deduplication logic, share-link flow and security controls.
3. **No fabricated results:** there are no fake APIs, no mock data in the application, no invented benchmarks, and no claims of a successful cloud deployment in this repository. Test results quoted in this README come from the automated suites in this repository; the live deployment status is stated honestly in section 1 and must be completed by the student as described in `docs/DEPLOYMENT.md`.
4. **Secrets:** no service-role keys, database passwords, API tokens or other credentials are committed to this repository. Environment variables are supplied at runtime (`.env.example` contains placeholders only).
5. **Zero cost:** only free tiers are required (Vercel Hobby, Supabase Free, GitHub). No paid services are used and no payment details are requested.

**Author:** Vansh Saxena · **Roll number:** 2500320101290 · **Institution:** ABES Engineering College · **Event:** Cloud Hackathon 2026 · **Problem Statement:** 3
