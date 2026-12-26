import { z } from 'zod';
import { APP_CONFIG } from '@/config/app-config';
import { requireUser } from '@/lib/api/auth';
import { handleRouteError, parseId, parseQuery } from '@/lib/api/response';
import { resolveFileForAccess, versionNumberSchema } from '@/lib/services/files';
import { createSignedDownloadUrl } from '@/lib/storage';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const querySchema = z.object({ version: versionNumberSchema.optional() });

type RouteContext = { params: Promise<{ id: string }> };

/**
 * GET /api/files/{id}/download[?version=N]
 * Verifies membership, records a `download` activity event and redirects to a
 * short-lived signed Storage URL for the current (or requested) version.
 */
export async function GET(request: Request, context: RouteContext) {
  try {
    const user = await requireUser();
    const { id } = await context.params;
    const fileId = parseId(id, 'file');
    const query = parseQuery(request, querySchema);

    const target = await resolveFileForAccess(user.id, fileId, {
      versionNumber: query.version,
      recordDownload: true,
    });
    const signedUrl = await createSignedDownloadUrl(
      target.bucket,
      target.objectPath,
      APP_CONFIG.signedUrlTtlSeconds,
      target.fileName,
    );

    return new Response(null, {
      status: 302,
      headers: {
        Location: signedUrl,
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer',
      },
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
