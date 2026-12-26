import { APP_CONFIG, EXTENSION_MIME, type AllowedExtension } from '@/config/app-config';

export type FileNameValidation =
  | { ok: true; name: string; normalized: string; ext: AllowedExtension; mime: string }
  | { ok: false; message: string };

const ALLOWED_LIST = APP_CONFIG.allowedExtensions.join(', ').toUpperCase();

/**
 * Validate and normalise an uploaded file name. The name is used for display
 * and to detect versions (case-insensitive match within a tenant). Storage
 * object paths never contain user-provided names.
 */
export function validateFileName(rawName: unknown): FileNameValidation {
  if (typeof rawName !== 'string') {
    return { ok: false, message: 'A file name is required.' };
  }
  const name = rawName.normalize('NFC').trim();
  if (name.length === 0) {
    return { ok: false, message: 'A file name is required.' };
  }
  if (name.length > APP_CONFIG.files.maxNameLength) {
    return { ok: false, message: `File names can be at most ${APP_CONFIG.files.maxNameLength} characters long.` };
  }
  // eslint-disable-next-line no-control-regex
  if (/[\/\\\u0000-\u001f\u007f]/.test(name)) {
    return { ok: false, message: 'File names cannot contain slashes or control characters.' };
  }
  if (name === '.' || name === '..') {
    return { ok: false, message: 'That file name is not allowed.' };
  }
  const dot = name.lastIndexOf('.');
  if (dot <= 0 || dot === name.length - 1) {
    return { ok: false, message: `Files must have one of these extensions: ${ALLOWED_LIST}.` };
  }
  const ext = name.slice(dot + 1).toLowerCase();
  if (!(APP_CONFIG.allowedExtensions as readonly string[]).includes(ext)) {
    return { ok: false, message: `Unsupported file type ".${ext}". Allowed formats: ${ALLOWED_LIST}.` };
  }
  const allowedExt = ext as AllowedExtension;
  return {
    ok: true,
    name,
    normalized: name.toLowerCase(),
    ext: allowedExt,
    mime: EXTENSION_MIME[allowedExt],
  };
}

const MIME_TO_EXT: Record<string, AllowedExtension> = {
  'application/pdf': 'pdf',
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
};

/** Map a MIME type to its short type key (pdf/png/jpg/docx) or null. */
export function fileTypeFromMime(mime: string): AllowedExtension | null {
  return MIME_TO_EXT[mime] ?? null;
}

/** Extract a lower-case extension from a display name, if present. */
export function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.');
  if (dot <= 0 || dot === name.length - 1) return '';
  return name.slice(dot + 1).toLowerCase();
}
