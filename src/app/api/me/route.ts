import { getProfile, updateProfile, updateProfileSchema } from '@/lib/services/profile';
import { requireUser } from '@/lib/api/auth';
import { handleRouteError, ok, parseJson } from '@/lib/api/response';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const user = await requireUser();
    const profile = await getProfile(user.id);
    return ok({ profile });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function PATCH(request: Request) {
  try {
    const user = await requireUser();
    const body = await parseJson(request, updateProfileSchema);
    const profile = await updateProfile(user.id, body);
    return ok({ profile });
  } catch (error) {
    return handleRouteError(error);
  }
}
