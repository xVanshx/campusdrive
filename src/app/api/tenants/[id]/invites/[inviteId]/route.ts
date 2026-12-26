import { requireUser } from '@/lib/api/auth';
import { handleRouteError, ok, parseId } from '@/lib/api/response';
import { revokeInvite } from '@/lib/services/tenants';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string; inviteId: string }> };

/** Revoke an active invite code (owners only). */
export async function DELETE(_request: Request, context: RouteContext) {
  try {
    const user = await requireUser();
    const { id, inviteId } = await context.params;
    const tenantId = parseId(id, 'workspace');
    const parsedInviteId = parseId(inviteId, 'invite code');
    const result = await revokeInvite(user.id, tenantId, parsedInviteId);
    return ok(result);
  } catch (error) {
    return handleRouteError(error);
  }
}
