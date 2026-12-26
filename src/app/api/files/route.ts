import { APP_CONFIG } from '@/config/app-config';
import { requireUser } from '@/lib/api/auth';
import { apiErrors } from '@/lib/api/errors';
import { handleRouteError, ok, parseJson, parseQuery } from '@/lib/api/response';
import { assertTenantMembership } from '@/lib/services/usage';
import {
  finalizeUpload,
  finalizeUploadSchema,
  uploadFieldsSchema,
  listFiles,
  listFilesQuerySchema,
} from '@/lib/services/files';
import {
  deleteObjectsBestEffort,
  downloadObject,
  getStorageBucket,
  StorageError,
} from '@/lib/storage';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

/** GET /api/files — list, search, filter, sort and paginate tenant files. */
export async function GET(request: Request) {
  try {
    const user = await requireUser();
    const query = parseQuery(request, listFilesQuerySchema);
    const result = await listFiles(user.id, query);
    return ok(result);
  } catch (error) {
    return handleRouteError(error);
  }
}

/**
 * POST /api/files — upload a file or finalize a direct-to-storage upload.
 *
 * Mode A: multipart/form-data with `tenantId` + `file` (files up to the
 *         serverless request-body limit, ~4.5 MB on Vercel Hobby).
 * Mode B: application/json `{ tenantId, fileName, uploadId }` after the browser
 *         uploaded a larger file (up to 15 MB) directly to Supabase Storage
 *         using the signed upload URL from POST /api/files/upload-url.
 *
 * Both modes share the same validation, quota, deduplication, versioning and
 * activity logging pipeline in finalizeUpload().
 */
export async function POST(request: Request) {
  try {
    const user = await requireUser();
    const contentType = (request.headers.get('content-type') ?? '').toLowerCase();

    if (contentType.includes('multipart/form-data')) {
      // Guard against absurd payloads before buffering the multipart body.
      const contentLength = Number(request.headers.get('content-length') ?? 0);
      if (Number.isFinite(contentLength) && contentLength > APP_CONFIG.tenantQuotaBytes + 2 * 1024 * 1024) {
        throw apiErrors.payloadTooLarge(
          `Upload rejected. A workspace has ${APP_CONFIG.tenantQuotaBytes / (1024 * 1024)} MB of storage in total, so a single file cannot exceed that size.`,
        );
      }

      let form: FormData;
      try {
        form = await request.formData();
      } catch {
        throw apiErrors.badRequest('The upload could not be read. Please try again.', 'invalid_form');
      }

      const { tenantId } = uploadFieldsSchema.parse({ tenantId: form.get('tenantId') });
      const file = form.get('file');
      if (!(file instanceof File)) {
        throw apiErrors.badRequest('Attach a file in the "file" field.', 'missing_file');
      }
      if (file.size === 0) {
        throw apiErrors.badRequest('The file is empty. Choose a non-empty PDF, PNG, JPG or DOCX file.', 'empty_file');
      }

      const bytes = new Uint8Array(await file.arrayBuffer());
      const result = await finalizeUpload({
        userId: user.id,
        tenantId,
        fileName: file.name,
        declaredMime: file.type || null,
        bytes,
      });
      return ok(result, 201);
    }

    // Mode B — finalize an upload that went directly to Supabase Storage.
    const body = await parseJson(request, finalizeUploadSchema);
    await assertTenantMembership(user.id, body.tenantId);

    const bucket = getStorageBucket();
    // Paths are deterministic and namespaced by the verified tenant id, so a
    // caller can never point finalize at another tenant's object.
    const stagingPath = `tenants/${body.tenantId}/staging/${body.uploadId}`;

    let bytes: Uint8Array;
    try {
      bytes = await downloadObject(bucket, stagingPath);
    } catch (error) {
      if (error instanceof StorageError && (error.status === 400 || error.status === 404)) {
        throw apiErrors.badRequest('The upload could not be found or has expired. Please upload the file again.', 'upload_expired');
      }
      throw error;
    }

    try {
      const result = await finalizeUpload({
        userId: user.id,
        tenantId: body.tenantId,
        fileName: body.fileName,
        declaredMime: null,
        bytes,
      });
      return ok(result, 201);
    } finally {
      // The staging object is no longer needed whether or not finalize succeeded.
      await deleteObjectsBestEffort([{ bucket, path: stagingPath }]);
    }
  } catch (error) {
    return handleRouteError(error);
  }
}
