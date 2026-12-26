import { describe, expect, it } from 'vitest';
import { APP_CONFIG } from '@/config/app-config';
import { detectFileType, normalizeMime, validateContent } from '@/lib/files/signature';
import { makeDocx, makeJpg, makePdf, makePng, makeZip } from '../support/fixtures';

const bytes = (values: number[]) => new Uint8Array(values);
const ascii = (text: string) => new TextEncoder().encode(text);

describe('file signature detection', () => {
  it('detects a real PDF, PNG, JPG and DOCX', () => {
    expect(detectFileType(makePdf())).toEqual({ ext: 'pdf', mime: 'application/pdf' });
    expect(detectFileType(makePng())).toEqual({ ext: 'png', mime: 'image/png' });
    expect(detectFileType(makeJpg())).toEqual({ ext: 'jpg', mime: 'image/jpeg' });
    expect(detectFileType(makeDocx())).toEqual({
      ext: 'docx',
      mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    });
  });

  it('recognises each format from its documented magic bytes', () => {
    expect(detectFileType(bytes([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31]))?.ext).toBe('pdf');
    expect(detectFileType(bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]))?.ext).toBe('png');
    expect(detectFileType(bytes([0xff, 0xd8, 0xff, 0xe0, 0x00]))?.ext).toBe('jpg');
  });

  it('pins the allowed extensions and quota constants in the central config', () => {
    expect(APP_CONFIG.allowedExtensions).toEqual(['pdf', 'png', 'jpg', 'docx']);
    expect(APP_CONFIG.tenantQuotaBytes).toBe(15 * 1024 * 1024);
    expect(APP_CONFIG.shareLinkTtlSeconds).toBe(600);
    expect(APP_CONFIG.maxRetainedVersions).toBe(3);
    expect(APP_CONFIG.problemStatement).toBe(3);
    expect(APP_CONFIG.rollNumber).toBe('2500320101290');
  });

  it('rejects plain text, executables, HTML and empty buffers', () => {
    expect(detectFileType(ascii('hello world'))).toBeNull();
    expect(detectFileType(bytes([0x7f, 0x45, 0x4c, 0x46]))).toBeNull(); // ELF
    expect(detectFileType(bytes([0x4d, 0x5a, 0x90, 0x00]))).toBeNull(); // MZ (Windows PE)
    expect(detectFileType(ascii('<html><script>alert(1)</script></html>'))).toBeNull();
    expect(detectFileType(new Uint8Array())).toBeNull();
  });

  it('rejects truncated signatures', () => {
    expect(detectFileType(bytes([0x25, 0x50, 0x44, 0x46]))).toBeNull(); // missing '-'
    expect(detectFileType(bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a]))).toBeNull();
    expect(detectFileType(bytes([0xff, 0xd8]))).toBeNull();
  });

  it('rejects a generic ZIP/Office container that is not a Word document', () => {
    const genericZip = makeZip([
      { name: '[Content_Types].xml', data: '<Types/>' },
      { name: 'xl/workbook.xml', data: '<workbook/>' },
    ]);
    expect(detectFileType(genericZip)).toBeNull();

    const missingDocument = makeZip([{ name: '[Content_Types].xml', data: '<Types/>wordprocessingml' }]);
    expect(detectFileType(missingDocument)).toBeNull();

    const truncatedZip = makeDocx().slice(0, 40);
    expect(detectFileType(truncatedZip)).toBeNull();
  });
});

describe('validateContent (declared MIME vs actual content)', () => {
  it('accepts matching declared types', () => {
    expect(validateContent(makePdf(), 'application/pdf').ok).toBe(true);
    expect(validateContent(makePng(), 'image/png').ok).toBe(true);
    expect(validateContent(makeJpg(), 'image/jpeg').ok).toBe(true);
    expect(validateContent(makeDocx(), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document').ok).toBe(true);
  });

  it('tolerates a missing or generic declared type when the signature is valid', () => {
    expect(validateContent(makePdf(), '').ok).toBe(true);
    expect(validateContent(makePdf(), null).ok).toBe(true);
    expect(validateContent(makePng(), 'application/octet-stream').ok).toBe(true);
  });

  it('rejects a declared MIME that conflicts with the actual bytes', () => {
    const result = validateContent(makePng(), 'application/pdf');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe('unsupported_file_type');
      expect(result.message).toMatch(/declared type/);
    }
    expect(validateContent(ascii('not a pdf'), 'application/pdf').ok).toBe(false);
  });

  it('flags empty files separately', () => {
    const result = validateContent(new Uint8Array(), 'application/pdf');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe('empty_file');
  });

  it('normalises MIME headers', () => {
    expect(normalizeMime(' Application/PDF; charset=binary ')).toBe('application/pdf');
    expect(normalizeMime(undefined)).toBe('');
  });
});
