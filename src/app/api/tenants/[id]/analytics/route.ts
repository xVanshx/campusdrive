import { requireUser } from '@/lib/api/auth';
import { handleRouteError, ok, parseId, parseQuery } from '@/lib/api/response';
import { analyticsQuerySchema, getTenantAnalytics } from '@/lib/services/analytics';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(request: Request, context: RouteContext) {
  try {
    const user = await requireUser();
    const { id } = await context.params;
    const tenantId = parseId(id, 'workspace');
    const query = parseQuery(request, analyticsQuerySchema);
    const analytics = await getTenantAnalytics(user.id, tenantId, query);
    return ok({ analytics });
  } catch (error) {
    return handleRouteError(error);
  }
}
