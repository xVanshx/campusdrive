import { requireUser } from '@/lib/api/auth';
import { handleRouteError, ok, parseId, parseJson } from '@/lib/api/response';
import { getTenant, updateTenant, updateTenantSchema } from '@/lib/services/tenants';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: Request, context: RouteContext) {
  try {
    const user = await requireUser();
    const { id } = await context.params;
    const tenantId = parseId(id, 'workspace');
    const result = await getTenant(user.id, tenantId);
    return ok(result);
  } catch (error) {
    return handleRouteError(error);
  }
}

/** Update workspace name/type. Owners only; members receive 403. */
export async function PATCH(request: Request, context: RouteContext) {
  try {
    const user = await requireUser();
    const { id } = await context.params;
    const tenantId = parseId(id, 'workspace');
    const body = await parseJson(request, updateTenantSchema);
    const tenant = await updateTenant(user.id, tenantId, body);
    return ok({ tenant });
  } catch (error) {
    return handleRouteError(error);
  }
}
