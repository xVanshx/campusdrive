import { requireUser } from '@/lib/api/auth';
import { handleRouteError, ok, parseJson } from '@/lib/api/response';
import { createTenant, createTenantSchema, listTenants } from '@/lib/services/tenants';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const user = await requireUser();
    const tenants = await listTenants(user.id);
    return ok({ tenants });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireUser();
    const body = await parseJson(request, createTenantSchema);
    const tenant = await createTenant(user.id, body);
    return ok({ tenant }, 201);
  } catch (error) {
    return handleRouteError(error);
  }
}
