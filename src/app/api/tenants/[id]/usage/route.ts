import { requireUser } from '@/lib/api/auth';
import { handleRouteError, ok, parseId } from '@/lib/api/response';
import { getUsage, getMembership } from '@/lib/services/usage';
import { withUser } from '@/lib/db/pool';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string }> };

/** GET /api/tenants/{id}/usage — authoritative quota usage for a workspace. */
export async function GET(_request: Request, context: RouteContext) {
  try {
    const user = await requireUser();
    const { id } = await context.params;
    const tenantId = parseId(id, 'workspace');
    const usage = await withUser(user.id, async (tx) => {
      const membership = await getMembership(tx, tenantId, user.id);
      return getUsage(tx, tenantId, membership.quotaBytes);
    });
    return ok({ usage });
  } catch (error) {
    return handleRouteError(error);
  }
}
