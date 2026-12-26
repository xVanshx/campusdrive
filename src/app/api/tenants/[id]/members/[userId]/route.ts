import { requireUser } from '@/lib/api/auth';
import { handleRouteError, ok, parseId } from '@/lib/api/response';
import { removeMember } from '@/lib/services/tenants';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string; userId: string }> };

/** Owner removes a member, or a member leaves the workspace themselves. */
export async function DELETE(_request: Request, context: RouteContext) {
  try {
    const user = await requireUser();
    const { id, userId } = await context.params;
    const tenantId = parseId(id, 'workspace');
    const targetUserId = parseId(userId, 'member');
    const result = await removeMember(user.id, tenantId, targetUserId);
    return ok(result);
  } catch (error) {
    return handleRouteError(error);
  }
}
