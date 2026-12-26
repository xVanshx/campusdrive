import { requireUser } from '@/lib/api/auth';
import { handleRouteError, ok, parseId } from '@/lib/api/response';
import { deleteFile, getFileDetail } from '@/lib/services/files';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string }> };

/** File metadata, version history and the caller's permissions. */
export async function GET(_request: Request, context: RouteContext) {
  try {
    const user = await requireUser();
    const { id } = await context.params;
    const fileId = parseId(id, 'file');
    const detail = await getFileDetail(user.id, fileId);
    return ok(detail);
  } catch (error) {
    return handleRouteError(error);
  }
}

/** Delete a file (owners only). Members receive 403; non-members 404. */
export async function DELETE(_request: Request, context: RouteContext) {
  try {
    const user = await requireUser();
    const { id } = await context.params;
    const fileId = parseId(id, 'file');
    const result = await deleteFile(user.id, fileId);
    return ok(result);
  } catch (error) {
    return handleRouteError(error);
  }
}
