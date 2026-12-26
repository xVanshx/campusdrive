# CampusDrive — 2-minute demo video

[![CampusDrive demo video poster](campusdrive-demo-poster.jpg)](campusdrive-demo.mp4)

**Watch:** [`campusdrive-demo.mp4`](campusdrive-demo.mp4) · 2 min 03 s · 1920×1080 · 30 fps · H.264 (High) + AAC stereo · ~10.8 MB

A narrated screen recording of the real CampusDrive production build walking through a complete club workflow: sign-up, workspace creation, uploads, previews, versioning, expiring share links, the activity log, analytics, invites, a second member joining, role-based permissions and the dark theme.

---

## How the video was recorded

- **Application under test:** the real `next build` production bundle started with `next start`, backed by **local PostgreSQL 16** and the repository's test-only Supabase Auth/Storage protocol emulator — the same stack used by `npm run test:ui`. No cloud deployment was available in the recording environment, so all accounts, workspaces and files shown are demo data.
- **Capture:** Playwright Chromium at 1920×1080 with `recordVideo`, a visible injected cursor ring so clicks are easy to follow, and a new browser session that performs every action through the UI (or the public `/s/` link) exactly as a user would.
- **Narration:** macOS `say -v Samantha -r 216` generating one narration clip per scene; clips are padded to the exact recorded scene duration and concatenated so the voice tracks the screen.
- **Editing:** `ffmpeg` (static 6.0 build with libx264/AAC/drawtext): 30 fps upscale to 1080p, per-scene chapter labels in the bottom-left, 0.45 s fade-in, 0.7 s fade-out, H.264 CRF 19 + AAC 160 kb/s with `+faststart`, and a poster frame extracted from the title card.
- **Scenes (16):** intro title card, landing page, register, create workspace, upload 4 files, search/filter/views, PDF + image + DOCX previews, upload v2 + restore v1, share link + revoke + 410 page, activity log, analytics, invite code, member sign-up + join, role-restricted member view, dark theme, closing card.

Timings below are from the recording timeline (chapter label appears 0.15 s after each scene starts).

| # | Time | Chapter label | Narration |
| -: | --- | --- | --- |
| 1 | 0:00 | — (title card) | CampusDrive. One cloud, every club, private spaces. A two-minute tour of the multi-tenant file vault built for ABES. |
| 2 | 0:08 | Landing page | Every club, department and society gets its own isolated workspace, with private storage, version history, and share links that expire. |
| 3 | 0:16 | Create account with Supabase Auth | Sign up with Supabase Auth. Onboarding then lets you create a workspace, or join one with an invite code. |
| 4 | 0:22 | Create a workspace — 15 MB quota | Naming the workspace makes you its owner. Every workspace gets a fixed fifteen megabyte quota, enforced by Postgres. |
| 5 | 0:29 | Upload files — magic-byte validation | Uploads are validated by magic bytes, not just extensions. PDF, PNG, JPG and DOCX files upload with real progress, deduplication, and automatic versioning. |
| 6 | 0:40 | Search, filter and switch views | Search, filter, sort, and switch between grid and list views. |
| 7 | 0:45 | In-browser previews | Preview files in the browser. PDFs have a built-in viewer with page navigation, images zoom, and Word documents show their details. |
| 8 | 0:55 | Versioning & restore | Uploading the same name creates a new version. Three are kept, and restoring an old one adds a new version without losing history. |
| 9 | 1:04 | 10-minute share links | Share links expire after exactly ten minutes. Only a hash is stored, and revoking one stops it instantly. |
| 10 | 1:15 | Append-only activity log | Every action is appended to an audit trail nobody can edit. |
| 11 | 1:19 | Real storage analytics | Analytics come from real storage snapshots: usage over time, upload activity, and storage by file type. |
| 12 | 1:26 | Owner generates an invite code | Owners generate invite codes with an expiry and a usage limit. |
| 13 | 1:34 | Member signs up and joins | A new member signs up, then joins with that code from onboarding. |
| 14 | 1:43 | Owner vs member permissions | Members can upload, preview and restore, but never see delete, invite management, or workspace settings. |
| 15 | 1:50 | Dark theme | Light or dark, desktop or phone, CampusDrive stays fast and secure. |
| 16 | 1:54 | — (closing card) | CampusDrive: Next.js, Supabase and Vercel, with one hundred and twelve automated tests passing and strict tenant isolation. Explore the code on GitHub. |

---

## What is shown, scene by scene

1. **Title card** — CampusDrive, ABES Cloud Hackathon 2026 Problem Statement 3, stack facts (Next.js 15 · TypeScript, Supabase Auth · PostgreSQL RLS · Storage, Vercel Hobby · zero cost, 112 automated tests), author Vansh Saxena, roll number 2500320101290.
2. **Landing page** — hero, feature grid and security section of the public site.
3. **Register** — a new owner account (`vansh.saxena.<timestamp>@example.com`) is created through the real sign-up form and lands on onboarding.
4. **Create workspace** — "Robotics Club" is created as a club workspace; the overview confirms the fixed 15 MB quota.
5. **Upload** — four files are dropped into the upload dialog and validated server-side: `report.pdf` (3-page club report), `poster.png`, `team-photo.jpg` and `handbook.docx`. Each reaches "Uploaded to private cloud storage".
6. **Search & views** — typing `report` filters the grid to one file, clearing restores all four, then list view and back to grid view.
7. **Previews** — `report.pdf` opens in the built-in PDF.js viewer: the three pages are flipped with the Next button (page 1 → 2 → 3 of 3). The poster image opens in the zoomable image viewer (zoom in twice). The DOCX opens the safe document-information view.
8. **Versions & restore** — uploading `report.pdf` again (a revised edition) creates `v2 · 2 versions`. From the file menu → Version history, version 1 is restored via the confirmation dialog and CampusDrive reports “Version 1 restored as version 3”.
9. **Share links** — a share link is created for `report.pdf` with a live countdown (10:00). On Shared Links the link is revoked through the confirmation dialog; opening the old public `/s/…` URL then shows the branded **410 “This link was revoked”** page with no file information.
10. **Activity** — the append-only audit trail lists the uploads, restore, share creation, download and revoke events.
11. **Analytics** — real numbers and charts: storage consumption over time, upload/download activity, and storage by file type.
12. **Invite** — the owner opens Members → Invite, sets the usage limit to 3, generates a code (`XXXX-XXXX-XXXX-XXXX`), copies it once, and signs out.
13. **Member joins** — a second user (`meera.member.<timestamp>@example.com`) registers, switches to “Join with a code” on onboarding, pastes the invite code and lands in the Robotics Club workspace as a **member**.
14. **Role restrictions** — on the same files, the member's file menu shows Preview, Download, Version history and Share link but **no Delete**; the Members page hides invite generation/revocation, member removal and workspace settings.
15. **Dark theme** — the owner's overview in dark mode.
16. **Closing card** — security and feature summary, repository link `github.com/xVanshx/campusdrive`, author and roll number.

---

## Files in this folder

| File | Description |
| --- | --- |
| `campusdrive-demo.mp4` | Final narrated demo (2:03, 1080p30, H.264/AAC, fast-start) |
| `campusdrive-demo-poster.jpg` | Poster frame from the title card |
| `README.md` | This storyboard, transcript and recording notes |

> The recorder and assembly scripts live outside the repository in a git-ignored `.tmp/` workspace because they depend on macOS `say`, a static ffmpeg build and the local test stack. The application itself, the in-app PDF.js viewer and all automated tests are in the repository and can be run with `npm run test:ui`.
