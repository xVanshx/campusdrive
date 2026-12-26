import { z } from 'zod';
import { APP_CONFIG } from '@/config/app-config';
import { requireUser } from '@/lib/api/auth';
import { handleRouteError, ok, parseId, parseQuery } from '@/lib/api/response';
import { resolveFileForAccess, versionNumberSchema } from '@/lib/services/files';
import { createSignedDownloadUrl } from '@/lib/storage';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const querySchema = z.object({ version: versionNumberSchema.optional() });

type RouteContext = { params: Promise<{ id: string }> };

/**
 * GET /api/files/{id}/preview[?version=N]
 * Returns a short-lived inline signed URL for the PDF/image preview modal.
 * Previewing does not count as a download in the activity log.
 */
export async function GET(request: Request, context: RouteContext) {
  try {
    const user = await requireUser();
    const { id } = await context.params;
    const fileId = parseId(id, 'file');
    const query = parseQuery(request, querySchema);

    const target = await resolveFileForAccess(user.id, fileId, {
      versionNumber: query.version,
      recordDownload: false,
    });
    const url = await createSignedDownloadUrl(target.bucket, target.objectPath, APP_CONFIG.signedUrlTtlSeconds);

    const kind = target.type === 'pdf' ? 'pdf' : target.type === 'png' || target.type === 'jpg' ? 'image' : 'document';

    return ok({
      url,
      kind,
      fileName: target.fileName,
      mimeType: target.mimeType,
      type: target.type,
      versionNumber: target.versionNumber,
      sizeBytes: target.sizeBytes,
      expiresInSeconds: APP_CONFIG.signedUrlTtlSeconds,
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
