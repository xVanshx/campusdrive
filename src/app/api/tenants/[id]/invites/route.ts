import { requireUser } from '@/lib/api/auth';
import { handleRouteError, ok, parseId, parseJson } from '@/lib/api/response';
import { createInvite, createInviteSchema, listInvites } from '@/lib/services/tenants';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string }> };

/** List invite codes (owners only). Codes are stored as hashes, so the
 * plaintext code is never available again after creation. */
export async function GET(_request: Request, context: RouteContext) {
  try {
    const user = await requireUser();
    const { id } = await context.params;
    const tenantId = parseId(id, 'workspace');
    const result = await listInvites(user.id, tenantId);
    return ok(result);
  } catch (error) {
    return handleRouteError(error);
  }
}

/** Generate a new invite code (owners only). Rate limited. */
export async function POST(request: Request, context: RouteContext) {
  try {
    const user = await requireUser();
    const { id } = await context.params;
    const tenantId = parseId(id, 'workspace');
    const body = await parseJson(request, createInviteSchema);
    const result = await createInvite(user.id, tenantId, body);
    return ok(result, 201);
  } catch (error) {
    return handleRouteError(error);
  }
}
