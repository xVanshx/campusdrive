import { requireUser } from '@/lib/api/auth';
import { handleRouteError, ok, parseId, parseQuery } from '@/lib/api/response';
import { listActivity, listActivityQuerySchema } from '@/lib/services/activity';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(request: Request, context: RouteContext) {
  try {
    const user = await requireUser();
    const { id } = await context.params;
    const tenantId = parseId(id, 'workspace');
    const query = parseQuery(request, listActivityQuerySchema);
    const result = await listActivity(user.id, tenantId, query);
    return ok(result);
  } catch (error) {
    return handleRouteError(error);
  }
}
