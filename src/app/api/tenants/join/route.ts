import { requireUser } from '@/lib/api/auth';
import { handleRouteError, ok, parseJson } from '@/lib/api/response';
import { joinTenant, joinTenantSchema } from '@/lib/services/tenants';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Redeem an invite code and join the workspace as a member. */
export async function POST(request: Request) {
  try {
    const user = await requireUser();
    const body = await parseJson(request, joinTenantSchema);
    const tenant = await joinTenant(user.id, body);
    return ok({ tenant }, 200);
  } catch (error) {
    return handleRouteError(error);
  }
}
