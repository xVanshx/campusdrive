import { requireUser } from '@/lib/api/auth';
import { handleRouteError, ok, parseJson } from '@/lib/api/response';
import { directUploadSchema, initiateDirectUpload } from '@/lib/services/files';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * POST /api/files/upload-url
 *
 * Issues a one-time signed upload URL for a server-generated staging path so
 * the browser can send files up to 15 MB straight to Supabase Storage, past
 * Vercel's request-body limit. Nothing is persisted until POST /api/files
 * (JSON mode) validates the bytes and quota.
 */
export async function POST(request: Request) {
  try {
    const user = await requireUser();
    const body = await parseJson(request, directUploadSchema);
    const result = await initiateDirectUpload(user.id, body);
    return ok(result, 201);
  } catch (error) {
    return handleRouteError(error);
  }
}
