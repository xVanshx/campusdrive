import { NextResponse, type NextRequest } from 'next/server';
import { safeNextPath } from '@/lib/redirect';
import { createClient } from '@/lib/supabase/server';

/**
 * Supabase Auth email-link callback (PKCE code exchange).
 * Used for signup confirmation and password recovery links.
 *
 * Redirects are built from the incoming (forwarded) Host header rather than
 * request.nextUrl.origin, so the redirect always stays on the same origin that
 * holds the freshly written session cookies (custom domains, preview URLs,
 * 127.0.0.1 vs localhost in tests).
 */
export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get('code');
  const next = safeNextPath(request.nextUrl.searchParams.get('next'), '/app');

  const forwardedHost = request.headers.get('x-forwarded-host')?.split(',')[0]?.trim();
  const host = forwardedHost || request.headers.get('host');
  const forwardedProto = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim();
  const protocol = forwardedProto || request.nextUrl.protocol.replace(':', '') || 'https';
  const origin = host ? `${protocol}://${host}` : request.nextUrl.origin;

  const redirectTo = (path: string) => NextResponse.redirect(new URL(path, origin));

  if (code) {
    try {
      const supabase = await createClient();
      const { error } = await supabase.auth.exchangeCodeForSession(code);
      if (!error) {
        return redirectTo(next);
      }
      console.error('[auth/callback] code exchange failed:', error.message);
    } catch (error) {
      console.error('[auth/callback] unexpected error:', error instanceof Error ? error.message : error);
    }
  }

  return redirectTo('/login?error=auth_callback');
}
