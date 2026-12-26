import { requireUser } from '@/lib/api/auth';
import { handleRouteError, ok, parseId } from '@/lib/api/response';
import { createShareLink } from '@/lib/services/share-links';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string }> };

function appOrigin(request: Request): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.replace(/\/+$/, '');
  return configured || new URL(request.url).origin;
}

/**
 * POST /api/files/{id}/share — create a share link that expires in exactly
 * 10 minutes. The plaintext token is returned once; only its SHA-256 hash is
 * persisted and the public URL is {origin}/s/{token}.
 */
export async function POST(request: Request, context: RouteContext) {
  try {
    const user = await requireUser();
    const { id } = await context.params;
    const fileId = parseId(id, 'file');
    const link = await createShareLink(user.id, fileId);
    return ok(
      {
        share: {
          id: link.id,
          fileId: link.fileId,
          fileName: link.fileName,
          url: `${appOrigin(request)}${link.path}`,
          path: link.path,
          createdAt: link.createdAt,
          expiresAt: link.expiresAt,
          expiresInSeconds: 600,
        },
      },
      201,
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
