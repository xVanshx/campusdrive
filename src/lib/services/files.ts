import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { APP_CONFIG, type AllowedExtension } from '@/config/app-config';
import { apiErrors } from '@/lib/api/errors';
import { sha256Hex } from '@/lib/crypto';
import { withUser, type Tx } from '@/lib/db/pool';
import { normalizeMime, validateContent } from '@/lib/files/signature';
import { extensionOf, fileTypeFromMime, validateFileName } from '@/lib/files/validation';
import { escapeLike, formatBytes } from '@/lib/format';
import {
  createSignedUploadUrl,
  deleteObjectsBestEffort,
  getStorageBucket,
  uploadObject,
  type StoredObjectRef,
} from '@/lib/storage';
import { logActivity } from './activity';
import { consumeRateLimit, RATE_LIMITS } from './rate-limit';
import { getMembership, getUsage, recordUsageSnapshot, type UsageSummary, type WorkspaceRole } from './usage';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------
export type FileSummary = {
  id: string;
  tenantId: string;
  name: string;
  mimeType: string;
  type: AllowedExtension;
  sizeBytes: number;
  sha256: string;
  currentVersionNumber: number;
  versionCount: number;
  createdAt: string;
  updatedAt: string;
  uploadedBy: { id: string; fullName: string; email: string };
  currentUploaderName: string;
};

export type FileVersion = {
  id: string;
  versionNumber: number;
  sizeBytes: number;
  mimeType: string;
  sha256: string;
  createdAt: string;
  restoredFromVersion: number | null;
  isCurrent: boolean;
  uploadedBy: { id: string; fullName: string; email: string };
};

export type FilePermissions = {
  canDownload: boolean;
  canPreview: boolean;
  canShare: boolean;
  canRestore: boolean;
  canDelete: boolean;
};

export type FileDetail = {
  file: FileSummary;
  versions: FileVersion[];
  role: WorkspaceRole;
  permissions: FilePermissions;
};

export type FileDownloadTarget = {
  bucket: string;
  objectPath: string;
  fileName: string;
  mimeType: string;
  type: AllowedExtension;
  versionNumber: number;
  sizeBytes: number;
};

export type FinalizeUploadInput = {
  userId: string;
  tenantId: string;
  fileName: string;
  declaredMime: string | null;
  bytes: Uint8Array;
};

export type FinalizeUploadResult = {
  file: FileSummary;
  version: FileVersion;
  deduplicated: boolean;
  newVersion: boolean;
  previousVersionNumber: number | null;
  evictedVersionNumber: number | null;
  usage: UsageSummary;
};

// ---------------------------------------------------------------------------
// Validation schemas
// ---------------------------------------------------------------------------
export const listFilesQuerySchema = z.object({
  tenantId: z.string().uuid('A valid tenantId is required.'),
  search: z.string().trim().max(100, 'Search is limited to 100 characters.').optional().default(''),
  type: z.enum([...APP_CONFIG.allowedExtensions, 'all']).optional().default('all'),
  sort: z.enum(['date', 'name', 'size']).optional().default('date'),
  order: z.enum(['asc', 'desc']).optional(),
  page: z.coerce.number().int().min(1).max(100000).optional().default(1),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(APP_CONFIG.pagination.filesMax, `limit can be at most ${APP_CONFIG.pagination.filesMax}.`)
    .optional()
    .default(APP_CONFIG.pagination.filesDefault),
});

export const directUploadSchema = z.object({
  tenantId: z.string().uuid('A valid tenantId is required.'),
  fileName: z.string().min(1, 'A file name is required.').max(300, 'That file name is too long.'),
  sizeBytes: z.coerce
    .number()
    .int('File size must be a whole number.')
    .positive('File size must be positive.')
    .max(APP_CONFIG.tenantQuotaBytes * 4, 'That file is too large.'),
  mimeType: z.string().max(200).optional().default(''),
});

/** Multipart `tenantId` arrives as a plain string; validate it as a UUID. */
export const uploadFieldsSchema = z.object({
  tenantId: z.string().uuid('A valid tenantId is required.'),
});

export const finalizeUploadSchema = z.object({
  tenantId: z.string().uuid('A valid tenantId is required.'),
  fileName: z.string().min(1, 'A file name is required.').max(300, 'That file name is too long.'),
  uploadId: z.string().uuid('A valid uploadId is required.'),
});

export const versionNumberSchema = z.coerce.number().int().min(1, 'Version number must be at least 1.').max(1_000_000);

export const restoreVersionSchema = z.object({
  versionNumber: versionNumberSchema,
});

// ---------------------------------------------------------------------------
// Row mapping helpers
// ---------------------------------------------------------------------------
type FileRow = {
  id: string;
  tenant_id: string;
  name: string;
  name_normalized?: string;
  mime_type: string;
  size_bytes: string;
  sha256: string;
  current_version_number: number;
  uploaded_by: string;
  created_at: string;
  updated_at: string;
  version_count?: number;
  creator_name?: string | null;
  creator_email?: string | null;
  current_uploader_name?: string | null;
};

type VersionRow = {
  id: string;
  version_number: number;
  size_bytes: string;
  mime_type: string;
  sha256: string;
  created_at: string;
  restored_from_version: number | null;
  uploaded_by: string;
  uploader_name: string | null;
  uploader_email: string | null;
};

const FILE_SELECT = `
  select f.id, f.tenant_id, f.name, f.mime_type, f.size_bytes::text as size_bytes, f.sha256,
         f.current_version_number, f.uploaded_by, f.created_at, f.updated_at,
         (select count(*)::int from public.file_versions fv where fv.file_id = f.id) as version_count,
         coalesce(creator.full_name, '') as creator_name,
         coalesce(creator.email, '') as creator_email,
         coalesce(updater.full_name, '') as current_uploader_name
    from public.files f
    left join public.profiles creator on creator.id = f.uploaded_by
    left join public.file_versions cv on cv.file_id = f.id and cv.version_number = f.current_version_number
    left join public.profiles updater on updater.id = cv.uploaded_by
`;

function resolveType(mimeType: string, name: string): AllowedExtension {
  const fromMime = fileTypeFromMime(mimeType);
  if (fromMime) return fromMime;
  const ext = extensionOf(name);
  return (APP_CONFIG.allowedExtensions as readonly string[]).includes(ext) ? (ext as AllowedExtension) : 'pdf';
}

function mapFileRow(row: FileRow): FileSummary {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    name: row.name,
    mimeType: row.mime_type,
    type: resolveType(row.mime_type, row.name),
    sizeBytes: Number(row.size_bytes),
    sha256: row.sha256,
    currentVersionNumber: row.current_version_number,
    versionCount: row.version_count ?? 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    uploadedBy: {
      id: row.uploaded_by,
      fullName: row.creator_name ?? '',
      email: row.creator_email ?? '',
    },
    currentUploaderName: row.current_uploader_name ?? '',
  };
}

function mapVersionRow(row: VersionRow, currentVersionNumber: number): FileVersion {
  return {
    id: row.id,
    versionNumber: row.version_number,
    sizeBytes: Number(row.size_bytes),
    mimeType: row.mime_type,
    sha256: row.sha256,
    createdAt: row.created_at,
    restoredFromVersion: row.restored_from_version,
    isCurrent: row.version_number === currentVersionNumber,
    uploadedBy: {
      id: row.uploaded_by,
      fullName: row.uploader_name ?? '',
      email: row.uploader_email ?? '',
    },
  };
}

async function fetchVersions(tx: Tx, fileId: string, currentVersionNumber: number): Promise<FileVersion[]> {
  const result = await tx.query<VersionRow>(
    `select fv.id, fv.version_number, fv.size_bytes::text as size_bytes, fv.mime_type, fv.sha256,
            fv.created_at, fv.restored_from_version, fv.uploaded_by,
            coalesce(p.full_name, '') as uploader_name, coalesce(p.email, '') as uploader_email
       from public.file_versions fv
       left join public.profiles p on p.id = fv.uploaded_by
      where fv.file_id = $1
      order by fv.version_number desc`,
    [fileId],
  );
  return result.rows.map((row) => mapVersionRow(row, currentVersionNumber));
}

async function fetchFileSummary(tx: Tx, fileId: string): Promise<FileSummary> {
  const result = await tx.query<FileRow>(`${FILE_SELECT} where f.id = $1`, [fileId]);
  const row = result.rows[0];
  if (!row) {
    throw apiErrors.notFound('File not found.');
  }
  return mapFileRow(row);
}

async function getRole(tx: Tx, tenantId: string, userId: string): Promise<WorkspaceRole> {
  const result = await tx.query<{ role: WorkspaceRole }>(
    `select role from public.tenant_members where tenant_id = $1 and user_id = $2`,
    [tenantId, userId],
  );
  const row = result.rows[0];
  if (!row) {
    // Should be unreachable: RLS only exposes files of tenants the user belongs to.
    throw apiErrors.notFound('File not found.');
  }
  return row.role;
}

// ---------------------------------------------------------------------------
// List / search / paginate
// ---------------------------------------------------------------------------
export async function listFiles(
  userId: string,
  query: z.infer<typeof listFilesQuerySchema>,
): Promise<{
  items: FileSummary[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
  role: WorkspaceRole;
}> {
  return withUser(userId, async (tx) => {
    const membership = await getMembership(tx, query.tenantId, userId);

    const params: unknown[] = [query.tenantId];
    const conditions: string[] = ['f.tenant_id = $1'];

    if (query.search) {
      params.push(`%${escapeLike(query.search)}%`);
      conditions.push(`f.name ilike $${params.length} escape '\\'`);
    }
    if (query.type !== 'all') {
      params.push(`%.${query.type}`);
      conditions.push(`f.name_normalized like $${params.length}`);
    }
    const where = conditions.join(' and ');

    const totalResult = await tx.query<{ count: number }>(
      `select count(*)::int as count from public.files f where ${where}`,
      params,
    );
    const total = totalResult.rows[0]?.count ?? 0;

    // Whitelisted sort columns only — never interpolate user input.
    const order = query.order ?? (query.sort === 'name' ? 'asc' : 'desc');
    const direction = order === 'asc' ? 'asc' : 'desc';
    const sortColumn =
      query.sort === 'name' ? 'f.name_normalized' : query.sort === 'size' ? 'f.size_bytes' : 'f.updated_at';

    const offset = (query.page - 1) * query.limit;
    const rows = await tx.query<FileRow>(
      `${FILE_SELECT}
        where ${where}
        order by ${sortColumn} ${direction}, f.id ${direction}
        limit $${params.length + 1} offset $${params.length + 2}`,
      [...params, query.limit, offset],
    );

    return {
      items: rows.rows.map(mapFileRow),
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.limit)),
      },
      role: membership.role,
    };
  });
}

// ---------------------------------------------------------------------------
// Detail + versions
// ---------------------------------------------------------------------------
export async function getFileDetail(userId: string, fileId: string): Promise<FileDetail> {
  return withUser(userId, async (tx) => {
    const fileResult = await tx.query<FileRow>(`${FILE_SELECT} where f.id = $1`, [fileId]);
    const row = fileResult.rows[0];
    if (!row) {
      throw apiErrors.notFound('File not found.');
    }
    const file = mapFileRow(row);
    const role = await getRole(tx, file.tenantId, userId);
    const versions = await fetchVersions(tx, file.id, file.currentVersionNumber);
    return {
      file,
      versions,
      role,
      permissions: {
        canDownload: true,
        canPreview: true,
        canShare: true,
        canRestore: true, // documented policy: members may restore (clones into a new version)
        canDelete: role === 'owner', // deleting a file is an owner-only operation
      },
    };
  });
}

// ---------------------------------------------------------------------------
// Upload finalization (shared by multipart uploads and direct-to-storage uploads)
// ---------------------------------------------------------------------------
export async function finalizeUpload(input: FinalizeUploadInput): Promise<FinalizeUploadResult> {
  const nameCheck = validateFileName(input.fileName);
  if (!nameCheck.ok) {
    throw apiErrors.badRequest(nameCheck.message, 'invalid_file_name');
  }
  const { name, normalized: nameNormalized, ext, mime: extensionMime } = nameCheck;

  // 1. The declared MIME type must be compatible with the extension.
  const declared = normalizeMime(input.declaredMime);
  const declaredIsGeneric = declared === '' || declared === 'application/octet-stream' || declared === 'binary/octet-stream';
  if (!declaredIsGeneric && declared !== extensionMime) {
    throw apiErrors.unsupportedFile(
      `The file's declared type (${declared}) does not match the ".${ext}" extension.`,
    );
  }

  // 2. Inspect the actual bytes: magic numbers / container structure.
  const content = validateContent(input.bytes, input.declaredMime);
  if (!content.ok) {
    if (content.code === 'empty_file') {
      throw apiErrors.badRequest(content.message, 'empty_file');
    }
    throw apiErrors.unsupportedFile(content.message);
  }
  if (content.detected.ext !== ext) {
    throw apiErrors.unsupportedFile(
      `The file contents are ${content.detected.mime}, which does not match the ".${ext}" extension.`,
    );
  }

  const sizeBytes = input.bytes.byteLength;
  const sha256 = sha256Hex(input.bytes);
  const mime = content.detected.mime;
  const newObjectId = randomUUID();

  await consumeRateLimit({
    userId: input.userId,
    key: `upload:${input.userId}`,
    rule: RATE_LIMITS.upload,
    message: 'You are uploading too quickly. Please wait a moment and try again.',
  });

  const outcome = await withUser(input.userId, async (tx) => {
    const membership = await getMembership(tx, input.tenantId, input.userId);

    // Serialize every storage-changing operation for this tenant. This is the
    // atomic reservation that makes the 15 MB quota safe under concurrency.
    await tx.query(`select pg_advisory_xact_lock(hashtextextended($1, 0))`, [input.tenantId]);

    const quotaBytes = membership.quotaBytes;

    const existingFileResult = await tx.query<FileRow>(
      `select * from public.files where tenant_id = $1 and name_normalized = $2 for update`,
      [input.tenantId, nameNormalized],
    );
    const existingFile = existingFileResult.rows[0] ?? null;

    // Determine which version (if any) falls out of the 3-version window.
    let nextVersionNumber = 1;
    let evictedVersion: {
      id: string;
      storage_object_id: string;
      object_size_bytes: string;
      object_ref_count: number;
    } | null = null;
    if (existingFile) {
      nextVersionNumber = existingFile.current_version_number + 1;
      const evictNumber = nextVersionNumber - APP_CONFIG.maxRetainedVersions;
      if (evictNumber >= 1) {
        const evictResult = await tx.query<{
          id: string;
          storage_object_id: string;
          object_size_bytes: string;
          object_ref_count: number;
        }>(
          `select fv.id, fv.storage_object_id,
                  so.size_bytes::text as object_size_bytes, so.ref_count as object_ref_count
             from public.file_versions fv
             join public.storage_objects so on so.id = fv.storage_object_id
            where fv.file_id = $1 and fv.version_number = $2`,
          [existingFile.id, evictNumber],
        );
        evictedVersion = evictResult.rows[0] ?? null;
      }
    }

    // Deduplication: one physical object per (tenant, sha256).
    const existingObjectResult = await tx.query<{
      id: string;
      ref_count: number;
      size_bytes: string;
    }>(
      `select id, ref_count, size_bytes::text as size_bytes
         from public.storage_objects
        where tenant_id = $1 and sha256 = $2
        for update`,
      [input.tenantId, sha256],
    );
    const existingObject = existingObjectResult.rows[0] ?? null;
    const needsNewObject = !existingObject;

    const usageResult = await tx.query<{ used: string }>(
      `select coalesce(sum(size_bytes), 0)::text as used
         from public.storage_objects
        where tenant_id = $1 and ref_count > 0`,
      [input.tenantId],
    );
    const currentUsed = Number(usageResult.rows[0]?.used ?? 0);

    // Space that the eviction will free, if the evicted version holds the last
    // reference to a different storage object.
    let freedBytes = 0;
    if (
      evictedVersion &&
      evictedVersion.storage_object_id !== existingObject?.id &&
      evictedVersion.object_ref_count <= 1
    ) {
      freedBytes = Number(evictedVersion.object_size_bytes);
    }
    const availableBytes = Math.max(0, quotaBytes - (currentUsed - freedBytes));

    if (needsNewObject && sizeBytes > availableBytes) {
      throw apiErrors.quotaExceeded(
        `Upload rejected. This file requires ${formatBytes(sizeBytes)}, but only ${formatBytes(availableBytes)} is available.`,
        {
          requiredBytes: sizeBytes,
          availableBytes,
          quotaBytes,
          usedBytes: currentUsed,
          freedByVersionEvictionBytes: freedBytes,
        },
      );
    }

    // Upload the physical blob while holding the tenant lock. If anything later
    // fails, the transaction rolls back and the blob is removed again.
    let uploadedObject: StoredObjectRef | null = null;
    let storageObjectId: string;
    if (needsNewObject) {
      const bucket = getStorageBucket();
      const objectPath = `tenants/${input.tenantId}/objects/${newObjectId}`;
      try {
        await uploadObject(bucket, objectPath, input.bytes, mime);
      } catch (error) {
        console.error('[files] storage upload failed:', error instanceof Error ? error.message : error);
        throw apiErrors.storage();
      }
      uploadedObject = { bucket, path: objectPath };
      storageObjectId = newObjectId;
    } else {
      storageObjectId = (existingObject as { id: string }).id;
    }

    try {
      if (needsNewObject && uploadedObject) {
        await tx.query(
          `insert into public.storage_objects (id, tenant_id, sha256, size_bytes, mime_type, bucket, object_path)
           values ($1, $2, $3, $4, $5, $6, $7)`,
          [newObjectId, input.tenantId, sha256, sizeBytes, mime, uploadedObject.bucket, uploadedObject.path],
        );
      }

      let fileId: string;
      if (existingFile) {
        fileId = existingFile.id;
        await tx.query(
          `update public.files
              set mime_type = $2, size_bytes = $3, sha256 = $4, current_version_number = $5, updated_at = now()
            where id = $1`,
          [fileId, mime, sizeBytes, sha256, nextVersionNumber],
        );
      } else {
        const insertedFile = await tx.query<{ id: string }>(
          `insert into public.files
             (tenant_id, name, name_normalized, mime_type, size_bytes, sha256, current_version_number, uploaded_by)
           values ($1, $2, $3, $4, $5, $6, 1, $7)
           returning id`,
          [input.tenantId, name, nameNormalized, mime, sizeBytes, sha256, input.userId],
        );
        fileId = insertedFile.rows[0].id;
      }

      // The AFTER INSERT trigger increments storage_objects.ref_count.
      await tx.query(
        `insert into public.file_versions
           (file_id, tenant_id, version_number, storage_object_id, size_bytes, mime_type, sha256, uploaded_by)
         values ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [fileId, input.tenantId, nextVersionNumber, storageObjectId, sizeBytes, mime, sha256, input.userId],
      );

      // Keep at most three versions: evict the oldest one and drop objects that
      // no longer have any referencing version.
      let evictedVersionNumber: number | null = null;
      if (evictedVersion) {
        await tx.query(`delete from public.file_versions where id = $1`, [evictedVersion.id]);
        evictedVersionNumber = nextVersionNumber - APP_CONFIG.maxRetainedVersions;
      }

      const freedObjects = await tx.query<{ bucket: string; object_path: string }>(
        `delete from public.storage_objects
          where tenant_id = $1 and ref_count = 0
          returning bucket, object_path`,
        [input.tenantId],
      );

      const usage = await recordUsageSnapshot(
        tx,
        input.tenantId,
        quotaBytes,
        existingFile ? 'upload_new_version' : 'upload',
      );

      await logActivity(tx, {
        tenantId: input.tenantId,
        userId: input.userId,
        action: 'upload',
        fileId,
        metadata: {
          fileName: existingFile ? existingFile.name : name,
          versionNumber: nextVersionNumber,
          sizeBytes,
          sha256,
          newVersion: Boolean(existingFile),
          deduplicated: !needsNewObject,
          evictedVersionNumber,
        },
      });

      const file = await fetchFileSummary(tx, fileId);
      const versions = await fetchVersions(tx, fileId, nextVersionNumber);
      const version = versions.find((item) => item.versionNumber === nextVersionNumber);
      if (!version) {
        throw new Error('Newly inserted file version could not be read back.');
      }

      return {
        file,
        version,
        deduplicated: !needsNewObject,
        newVersion: Boolean(existingFile),
        previousVersionNumber: existingFile ? existingFile.current_version_number : null,
        evictedVersionNumber,
        usage,
        objectsToDelete: freedObjects.rows.map((row) => ({ bucket: row.bucket, path: row.object_path })),
      };
    } catch (error) {
      // Compensate for the physical upload if the transaction fails.
      if (uploadedObject) {
        await deleteObjectsBestEffort([uploadedObject]);
      }
      throw error;
    }
  });

  const { objectsToDelete, ...result } = outcome;
  // Blob deletion happens only after the database commit succeeded.
  await deleteObjectsBestEffort(objectsToDelete);
  return result;
}

// ---------------------------------------------------------------------------
// Direct-to-storage upload (for files larger than the serverless body limit)
// ---------------------------------------------------------------------------
export async function initiateDirectUpload(
  userId: string,
  input: z.infer<typeof directUploadSchema>,
): Promise<{ uploadId: string; bucket: string; path: string; uploadUrl: string; token: string | null }> {
  const nameCheck = validateFileName(input.fileName);
  if (!nameCheck.ok) {
    throw apiErrors.badRequest(nameCheck.message, 'invalid_file_name');
  }

  const declared = normalizeMime(input.mimeType);
  const declaredIsGeneric = declared === '' || declared === 'application/octet-stream' || declared === 'binary/octet-stream';
  if (!declaredIsGeneric && declared !== nameCheck.mime) {
    throw apiErrors.unsupportedFile(`The file's declared type (${declared}) does not match the ".${nameCheck.ext}" extension.`);
  }

  await consumeRateLimit({
    userId,
    key: `upload:${userId}`,
    rule: RATE_LIMITS.upload,
    message: 'You are uploading too quickly. Please wait a moment and try again.',
  });

  await withUser(userId, async (tx) => {
    const membership = await getMembership(tx, input.tenantId, userId);

    // A single file can never exceed the total quota — reject before issuing a
    // signed upload URL. The exact remaining-space check happens at finalize.
    if (input.sizeBytes > membership.quotaBytes) {
      throw apiErrors.quotaExceeded(
        `Upload rejected. This file requires ${formatBytes(input.sizeBytes)}, but only ${formatBytes(membership.quotaBytes)} is available.`,
        {
          requiredBytes: input.sizeBytes,
          availableBytes: membership.quotaBytes,
          quotaBytes: membership.quotaBytes,
        },
      );
    }
  });

  const uploadId = randomUUID();
  const bucket = getStorageBucket();
  const path = `tenants/${input.tenantId}/staging/${uploadId}`;
  let signed: { uploadUrl: string; token: string | null };
  try {
    signed = await createSignedUploadUrl(bucket, path);
  } catch (error) {
    console.error('[files] signed upload URL failed:', error instanceof Error ? error.message : error);
    throw apiErrors.storage('Cloud storage is temporarily unavailable. Please try again.');
  }
  return { uploadId, bucket, path, uploadUrl: signed.uploadUrl, token: signed.token };
}

// ---------------------------------------------------------------------------
// Download / preview target (also enforces membership through RLS)
// ---------------------------------------------------------------------------
export async function resolveFileForAccess(
  userId: string,
  fileId: string,
  options: { versionNumber?: number; recordDownload?: boolean } = {},
): Promise<FileDownloadTarget> {
  return withUser(userId, async (tx) => {
    const fileResult = await tx.query<{
      id: string;
      tenant_id: string;
      name: string;
      current_version_number: number;
    }>(`select id, tenant_id, name, current_version_number from public.files where id = $1`, [fileId]);
    const file = fileResult.rows[0];
    if (!file) {
      throw apiErrors.notFound('File not found.');
    }

    const targetVersion = options.versionNumber ?? file.current_version_number;
    const versionResult = await tx.query<{
      version_number: number;
      size_bytes: string;
      mime_type: string;
      bucket: string;
      object_path: string;
    }>(
      `select fv.version_number, fv.size_bytes::text as size_bytes, fv.mime_type, so.bucket, so.object_path
         from public.file_versions fv
         join public.storage_objects so on so.id = fv.storage_object_id and so.tenant_id = fv.tenant_id
        where fv.file_id = $1 and fv.tenant_id = $2 and fv.version_number = $3`,
      [file.id, file.tenant_id, targetVersion],
    );
    const version = versionResult.rows[0];
    if (!version) {
      throw apiErrors.notFound(
        options.versionNumber !== undefined ? 'The requested file version was not found.' : 'File not found.',
      );
    }

    if (options.recordDownload) {
      await logActivity(tx, {
        tenantId: file.tenant_id,
        userId,
        action: 'download',
        fileId: file.id,
        metadata: {
          fileName: file.name,
          versionNumber: version.version_number,
          sizeBytes: Number(version.size_bytes),
          via: 'api',
        },
      });
    }

    return {
      bucket: version.bucket,
      objectPath: version.object_path,
      fileName: file.name,
      mimeType: version.mime_type,
      type: resolveType(version.mime_type, file.name),
      versionNumber: version.version_number,
      sizeBytes: Number(version.size_bytes),
    };
  });
}

// ---------------------------------------------------------------------------
// Delete (owner only; share links cascade; unreferenced blobs are removed)
// ---------------------------------------------------------------------------
export async function deleteFile(
  userId: string,
  fileId: string,
): Promise<{ deleted: true; fileName: string; freedBytes: number; usage: UsageSummary }> {
  const outcome = await withUser(userId, async (tx) => {
    const fileResult = await tx.query<{
      id: string;
      tenant_id: string;
      name: string;
      size_bytes: string;
      current_version_number: number;
    }>(`select id, tenant_id, name, size_bytes::text as size_bytes, current_version_number from public.files where id = $1`, [
      fileId,
    ]);
    const fileRow = fileResult.rows[0];
    if (!fileRow) {
      throw apiErrors.notFound('File not found.');
    }

    const membership = await getMembership(tx, fileRow.tenant_id, userId);
    if (membership.role !== 'owner') {
      throw apiErrors.forbidden('Only workspace owners can delete files.');
    }

    await tx.query(`select pg_advisory_xact_lock(hashtextextended($1, 0))`, [fileRow.tenant_id]);

    const before = await getUsage(tx, fileRow.tenant_id, membership.quotaBytes);
    const versionCountResult = await tx.query<{ count: number }>(
      `select count(*)::int as count from public.file_versions where file_id = $1`,
      [fileId],
    );

    // Cascades: file_versions (ref_count triggers), share_links (links become invalid).
    await tx.query(`delete from public.files where id = $1 and tenant_id = $2`, [fileId, fileRow.tenant_id]);

    const freedObjects = await tx.query<{ bucket: string; object_path: string }>(
      `delete from public.storage_objects
        where tenant_id = $1 and ref_count = 0
        returning bucket, object_path`,
      [fileRow.tenant_id],
    );

    const usage = await recordUsageSnapshot(tx, fileRow.tenant_id, membership.quotaBytes, 'file_deleted');
    const freedBytes = Math.max(0, before.usedBytes - usage.usedBytes);

    await logActivity(tx, {
      tenantId: fileRow.tenant_id,
      userId,
      action: 'delete',
      fileId: null,
      metadata: {
        fileId: fileRow.id,
        fileName: fileRow.name,
        sizeBytes: Number(fileRow.size_bytes),
        currentVersionNumber: fileRow.current_version_number,
        versionsRemoved: versionCountResult.rows[0]?.count ?? 0,
        freedBytes,
        shareLinksInvalidated: true,
      },
    });

    return {
      fileName: fileRow.name,
      freedBytes,
      usage,
      objectsToDelete: freedObjects.rows.map((row) => ({ bucket: row.bucket, path: row.object_path })),
    };
  });

  const { objectsToDelete, ...result } = outcome;
  await deleteObjectsBestEffort(objectsToDelete);
  return { deleted: true, ...result };
}

// ---------------------------------------------------------------------------
// Restore an older version (clones its content into a new version)
// ---------------------------------------------------------------------------
export async function restoreVersion(
  userId: string,
  fileId: string,
  versionNumber: number,
): Promise<{
  file: FileSummary;
  version: FileVersion;
  restoredFromVersion: number;
  evictedVersionNumber: number | null;
  usage: UsageSummary;
}> {
  const outcome = await withUser(userId, async (tx) => {
    const fileResult = await tx.query<{ id: string; tenant_id: string; name: string }>(
      `select id, tenant_id, name from public.files where id = $1`,
      [fileId],
    );
    const fileRow = fileResult.rows[0];
    if (!fileRow) {
      throw apiErrors.notFound('File not found.');
    }

    const membership = await getMembership(tx, fileRow.tenant_id, userId);
    await tx.query(`select pg_advisory_xact_lock(hashtextextended($1, 0))`, [fileRow.tenant_id]);

    const lockedResult = await tx.query<{
      id: string;
      tenant_id: string;
      name: string;
      current_version_number: number;
    }>(
      `select id, tenant_id, name, current_version_number
         from public.files
        where id = $1 and tenant_id = $2
        for update`,
      [fileId, fileRow.tenant_id],
    );
    const locked = lockedResult.rows[0];
    if (!locked) {
      throw apiErrors.notFound('File not found.');
    }
    if (locked.current_version_number === versionNumber) {
      throw apiErrors.badRequest('That version is already the current version.', 'already_current');
    }

    const targetResult = await tx.query<{
      version_number: number;
      storage_object_id: string;
      size_bytes: string;
      mime_type: string;
      sha256: string;
    }>(
      `select version_number, storage_object_id, size_bytes::text as size_bytes, mime_type, sha256
         from public.file_versions
        where file_id = $1 and tenant_id = $2 and version_number = $3`,
      [locked.id, locked.tenant_id, versionNumber],
    );
    const target = targetResult.rows[0];
    if (!target) {
      throw apiErrors.notFound('The requested file version was not found.');
    }

    const nextVersionNumber = locked.current_version_number + 1;
    const evictNumber = nextVersionNumber - APP_CONFIG.maxRetainedVersions;

    // Restoring never rewrites history: it appends a new version whose content
    // points at the same storage object (ref_count is incremented by trigger).
    await tx.query(
      `insert into public.file_versions
         (file_id, tenant_id, version_number, storage_object_id, size_bytes, mime_type, sha256, uploaded_by, restored_from_version)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        locked.id,
        locked.tenant_id,
        nextVersionNumber,
        target.storage_object_id,
        target.size_bytes,
        target.mime_type,
        target.sha256,
        userId,
        target.version_number,
      ],
    );
    await tx.query(
      `update public.files
          set current_version_number = $2, mime_type = $3, size_bytes = $4, sha256 = $5, updated_at = now()
        where id = $1`,
      [locked.id, nextVersionNumber, target.mime_type, target.size_bytes, target.sha256],
    );

    let evictedVersionNumber: number | null = null;
    if (evictNumber >= 1) {
      const deleted = await tx.query<{ version_number: number }>(
        `delete from public.file_versions
          where file_id = $1 and version_number <= $2
          returning version_number`,
        [locked.id, evictNumber],
      );
      if (deleted.rows.length > 0) {
        evictedVersionNumber = Math.max(...deleted.rows.map((row) => row.version_number));
      }
    }

    const freedObjects = await tx.query<{ bucket: string; object_path: string }>(
      `delete from public.storage_objects
        where tenant_id = $1 and ref_count = 0
        returning bucket, object_path`,
      [locked.tenant_id],
    );

    const usage = await recordUsageSnapshot(tx, locked.tenant_id, membership.quotaBytes, 'version_restored');

    await logActivity(tx, {
      tenantId: locked.tenant_id,
      userId,
      action: 'restore',
      fileId: locked.id,
      metadata: {
        fileName: locked.name,
        versionNumber: nextVersionNumber,
        restoredFromVersion: target.version_number,
        evictedVersionNumber,
      },
    });

    const file = await fetchFileSummary(tx, locked.id);
    const versions = await fetchVersions(tx, locked.id, nextVersionNumber);
    const version = versions.find((item) => item.versionNumber === nextVersionNumber);
    if (!version) {
      throw new Error('Restored file version could not be read back.');
    }

    return {
      file,
      version,
      restoredFromVersion: target.version_number,
      evictedVersionNumber,
      usage,
      objectsToDelete: freedObjects.rows.map((row) => ({ bucket: row.bucket, path: row.object_path })),
    };
  });

  const { objectsToDelete, ...result } = outcome;
  await deleteObjectsBestEffort(objectsToDelete);
  return result;
}
