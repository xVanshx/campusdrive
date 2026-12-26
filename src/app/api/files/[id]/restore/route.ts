import { requireUser } from '@/lib/api/auth';
import { handleRouteError, ok, parseId, parseJson } from '@/lib/api/response';
import { restoreVersion, restoreVersionSchema } from '@/lib/services/files';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string }> };

/**
 * Restore an older version by cloning its content into a new version.
 * Members and owners may both restore; history is never rewritten.
 */
export async function POST(request: Request, context: RouteContext) {
  try {
    const user = await requireUser();
    const { id } = await context.params;
    const fileId = parseId(id, 'file');
    const body = await parseJson(request, restoreVersionSchema);
    const result = await restoreVersion(user.id, fileId, body.versionNumber);
    return ok(result, 201);
  } catch (error) {
    return handleRouteError(error);
  }
}
