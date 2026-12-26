import { NextResponse } from 'next/server';
import { APP_CONFIG } from '@/config/app-config';
import { isPlausibleShareToken } from '@/lib/crypto';
import { isDatabaseUnavailableError } from '@/lib/api/errors';
import { renderShareErrorPage } from '@/lib/share-link-page';
import { resolvePublicShareToken } from '@/lib/services/share-links';
import { createSignedDownloadUrl } from '@/lib/storage';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ token: string }> };

/**
 * GET /s/{token} — public, unauthenticated share-link entry point.
 *
 * 1. Reject malformed tokens without touching the database.
 * 2. Resolve the SHA-256 hash of the token as the anonymous RLS role, which
 *    checks existence, revocation and expiry (10 minutes), and records the
 *    download in the tenant's activity log.
 * 3. Sign a very short-lived Storage download URL and redirect to it.
 *
 * Invalid tokens never reveal whether a file exists. Expired/revoked links
 * return 410 with a clear message.
 */
export async function GET(_request: Request, context: RouteContext) {
  const { token } = await context.params;

  if (!isPlausibleShareToken(token)) {
    return renderShareErrorPage(404, 'Link not found', "This share link isn't valid. Check that you copied the full link.");
  }

  let result;
  try {
    result = await resolvePublicShareToken(token);
  } catch (error) {
    console.error('[share] resolution failed:', error instanceof Error ? error.message : error);
    if (isDatabaseUnavailableError(error)) {
      return renderShareErrorPage(503, 'Temporarily unavailable', 'We could not check this link right now. Please try again in a moment.');
    }
    return renderShareErrorPage(500, 'Something went wrong', 'We could not process this link. Please try again in a moment.');
  }

  switch (result.status) {
    case 'rate_limited':
      return renderShareErrorPage(429, 'Too many requests', 'This link is being opened too frequently. Please wait a minute and try again.', {
        retryAfterSeconds: APP_CONFIG.rateLimits.shareResolve.windowSeconds,
      });
    case 'not_found':
      return renderShareErrorPage(404, 'Link not found', "This share link isn't valid. Check that you copied the full link.");
    case 'expired':
      return renderShareErrorPage(
        410,
        'This link has expired',
        'Share links are valid for 10 minutes after they are created. Ask the sender for a fresh link.',
      );
    case 'revoked':
      return renderShareErrorPage(
        410,
        'This link was revoked',
        'Whoever shared this file (or a workspace owner) turned off this link. Ask them for a new one.',
      );
    case 'file_missing':
      return renderShareErrorPage(404, 'Link not found', 'This share link is no longer active.');
    case 'ok': {
      try {
        const signedUrl = await createSignedDownloadUrl(
          result.bucket,
          result.objectPath,
          APP_CONFIG.signedUrlTtlSeconds,
          result.fileName,
        );
        return new NextResponse(null, {
          status: 302,
          headers: {
            Location: signedUrl,
            'Cache-Control': 'no-store',
            'Referrer-Policy': 'no-referrer',
            'X-Robots-Tag': 'noindex, nofollow',
          },
        });
      } catch (error) {
        console.error('[share] signing failed:', error instanceof Error ? error.message : error);
        return renderShareErrorPage(502, 'Download unavailable', 'The file could not be prepared right now. Please try again in a moment.');
      }
    }
    default:
      return renderShareErrorPage(404, 'Link not found', "This share link isn't valid.");
  }
}
