import { NextResponse } from 'next/server';

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Self-contained HTML page for share-link outcomes that cannot redirect
 * (expired, revoked, invalid, temporarily unavailable). It never includes any
 * file metadata — only the generic status text passed by the route.
 */
export function renderShareErrorPage(
  status: number,
  title: string,
  message: string,
  options: { retryAfterSeconds?: number } = {},
): NextResponse {
  const safeTitle = escapeHtml(title);
  const safeMessage = escapeHtml(message);
  const statusLabel = status === 429 ? 'Too many requests' : status >= 500 ? 'Temporarily unavailable' : `Error ${status}`;

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="robots" content="noindex, nofollow" />
<meta name="referrer" content="no-referrer" />
<title>${safeTitle} · CampusDrive</title>
<style>
  :root { color-scheme: light dark; --bg:#fafafa; --card:#ffffff; --text:#18181b; --muted:#71717a; --border:#e4e4e7; --accent:#4338ca; --accent-text:#ffffff; --tile:#eef2ff; --tile-icon:#4338ca; }
  @media (prefers-color-scheme: dark) {
    :root { --bg:#09090b; --card:#111114; --text:#fafafa; --muted:#a1a1aa; --border:#27272a; --accent:#6366f1; --tile:#1e1b4b; --tile-icon:#a5b4fc; }
  }
  * { box-sizing: border-box; }
  body { margin:0; min-height:100vh; display:flex; align-items:center; justify-content:center; padding:24px;
         background:var(--bg); color:var(--text); font-family:ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,Inter,sans-serif; }
  .card { width:100%; max-width:440px; background:var(--card); border:1px solid var(--border); border-radius:16px;
          padding:36px 32px 30px; box-shadow:0 1px 2px rgba(0,0,0,.04),0 12px 32px -12px rgba(24,24,27,.12); }
  .brand { display:flex; align-items:center; gap:9px; font-weight:650; font-size:15px; letter-spacing:-.01em; margin-bottom:28px; }
  .mark { width:28px; height:28px; border-radius:8px; background:#4338ca; display:flex; align-items:center; justify-content:center; flex:none; }
  .icon-tile { width:48px; height:48px; border-radius:12px; background:var(--tile); display:flex; align-items:center; justify-content:center; margin-bottom:20px; }
  .eyebrow { font-size:12px; font-weight:600; letter-spacing:.06em; text-transform:uppercase; color:var(--muted); margin:0 0 8px; }
  h1 { font-size:22px; line-height:1.25; letter-spacing:-.02em; margin:0 0 10px; font-weight:650; }
  p { margin:0; color:var(--muted); font-size:14.5px; line-height:1.6; }
  .actions { margin-top:28px; display:flex; }
  a.button { display:inline-flex; align-items:center; justify-content:center; height:40px; padding:0 18px; border-radius:9px;
             background:var(--accent); color:var(--accent-text); text-decoration:none; font-size:14px; font-weight:550; }
  .foot { margin-top:22px; padding-top:18px; border-top:1px solid var(--border); font-size:12.5px; color:var(--muted); }
</style>
</head>
<body>
  <main class="card">
    <div class="brand">
      <span class="mark" aria-hidden="true">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"/></svg>
      </span>
      CampusDrive
    </div>
    <div class="icon-tile" aria-hidden="true">
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="var(--tile-icon)" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
    </div>
    <p class="eyebrow">${escapeHtml(statusLabel)}</p>
    <h1>${safeTitle}</h1>
    <p>${safeMessage}</p>
    <div class="actions"><a class="button" href="/">Go to CampusDrive</a></div>
    <p class="foot">Share links on CampusDrive are temporary and expire 10 minutes after they are created.</p>
  </main>
</body>
</html>`;

  const headers: Record<string, string> = {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
    'X-Robots-Tag': 'noindex, nofollow',
    'X-Content-Type-Options': 'nosniff',
  };
  if (options.retryAfterSeconds) {
    headers['Retry-After'] = String(options.retryAfterSeconds);
  }
  return new NextResponse(html, { status, headers });
}
