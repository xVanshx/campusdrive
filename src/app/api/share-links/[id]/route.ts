import { requireUser } from '@/lib/api/auth';
import { handleRouteError, ok, parseId } from '@/lib/api/response';
import { revokeShareLink } from '@/lib/services/share-links';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string }> };

/** Revoke a share link (creator or workspace owner only). */
export async function DELETE(_request: Request, context: RouteContext) {
  try {
    const user = await requireUser();
    const { id } = await context.params;
    const shareLinkId = parseId(id, 'share link');
    const result = await revokeShareLink(user.id, shareLinkId);
    return ok(result);
  } catch (error) {
    return handleRouteError(error);
  }
}
