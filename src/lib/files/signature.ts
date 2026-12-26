/**
 * Server-side file signature (magic byte) validation.
 *
 * Extensions and browser-supplied MIME types are never trusted on their own:
 * a file's real type is derived from its bytes and compared with both the
 * declared MIME type and the filename extension.
 */
import { EXTENSION_MIME, type AllowedExtension } from '@/config/app-config';

export type DetectedFileType = {
  ext: AllowedExtension;
  mime: string;
};

export type ContentValidation =
  | { ok: true; detected: DetectedFileType }
  | { ok: false; code: 'empty_file' | 'unsupported_file_type'; message: string };

const PDF_SIGNATURE = [0x25, 0x50, 0x44, 0x46, 0x2d]; // %PDF-
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPG_SIGNATURE = [0xff, 0xd8, 0xff];
const ZIP_SIGNATURE = [0x50, 0x4b, 0x03, 0x04]; // local file header

function startsWithBytes(bytes: Uint8Array, signature: readonly number[]): boolean {
  if (bytes.length < signature.length) return false;
  for (let i = 0; i < signature.length; i += 1) {
    if (bytes[i] !== signature[i]) return false;
  }
  return true;
}

/**
 * Naive ASCII sub-string search over raw bytes. Used to confirm that a ZIP
 * container is specifically a WordprocessingML document (DOCX): it must carry
 * `[Content_Types].xml`, `word/document.xml` and the wordprocessingml content
 * type. ZIP stores entry names uncompressed in the central directory.
 */
export function containsAscii(bytes: Uint8Array, needle: string): boolean {
  const first = needle.charCodeAt(0);
  const needleLength = needle.length;
  const lastStart = bytes.length - needleLength;
  outer: for (let i = 0; i <= lastStart; i += 1) {
    if (bytes[i] !== first) continue;
    for (let j = 1; j < needleLength; j += 1) {
      if (bytes[i + j] !== needle.charCodeAt(j)) continue outer;
    }
    return true;
  }
  return false;
}

/**
 * Detect the real file type from its content. Returns null when the bytes are
 * not a supported format.
 */
export function detectFileType(bytes: Uint8Array): DetectedFileType | null {
  if (startsWithBytes(bytes, PDF_SIGNATURE)) {
    return { ext: 'pdf', mime: EXTENSION_MIME.pdf };
  }
  if (startsWithBytes(bytes, PNG_SIGNATURE)) {
    return { ext: 'png', mime: EXTENSION_MIME.png };
  }
  if (startsWithBytes(bytes, JPG_SIGNATURE)) {
    return { ext: 'jpg', mime: EXTENSION_MIME.jpg };
  }
  if (
    startsWithBytes(bytes, ZIP_SIGNATURE) &&
    containsAscii(bytes, '[Content_Types].xml') &&
    containsAscii(bytes, 'word/document.xml') &&
    containsAscii(bytes, 'wordprocessingml')
  ) {
    return { ext: 'docx', mime: EXTENSION_MIME.docx };
  }
  return null;
}

/** Normalise a MIME type header: lowercase, without parameters. */
export function normalizeMime(mime: string | null | undefined): string {
  return (mime ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
}

const GENERIC_MIMES = new Set(['', 'application/octet-stream', 'binary/octet-stream']);

/**
 * Validate file content against the declared MIME type.
 * A generic/empty declared type is tolerated when the signature is valid
 * (some browsers and API clients send application/octet-stream), but a
 * conflicting declared type is rejected.
 */
export function validateContent(bytes: Uint8Array, declaredMime?: string | null): ContentValidation {
  if (bytes.length === 0) {
    return { ok: false, code: 'empty_file', message: 'The file is empty. Choose a non-empty PDF, PNG, JPG or DOCX file.' };
  }
  const detected = detectFileType(bytes);
  if (!detected) {
    return {
      ok: false,
      code: 'unsupported_file_type',
      message: 'Unsupported or corrupted file. Only genuine PDF, PNG, JPG and DOCX files are accepted.',
    };
  }
  const declared = normalizeMime(declaredMime);
  if (!GENERIC_MIMES.has(declared) && declared !== detected.mime) {
    return {
      ok: false,
      code: 'unsupported_file_type',
      message: `The file's declared type (${declared}) does not match its actual content (${detected.mime}).`,
    };
  }
  return { ok: true, detected };
}
