import { requireUser } from '@/lib/api/auth';
import { handleRouteError, ok, parseId } from '@/lib/api/response';
import { getFileDetail } from '@/lib/services/files';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string }> };

/** Version history (newest first) with uploader, size, date and restore info. */
export async function GET(_request: Request, context: RouteContext) {
  try {
    const user = await requireUser();
    const { id } = await context.params;
    const fileId = parseId(id, 'file');
    const detail = await getFileDetail(user.id, fileId);
    return ok({ file: detail.file, versions: detail.versions, permissions: detail.permissions, role: detail.role });
  } catch (error) {
    return handleRouteError(error);
  }
}
