import { describe, expect, it } from 'vitest';
import { extensionOf, fileTypeFromMime, validateFileName } from '@/lib/files/validation';

describe('validateFileName', () => {
  it('accepts the four allowed extensions regardless of case', () => {
    for (const ext of ['pdf', 'png', 'jpg', 'docx']) {
      const result = validateFileName(`Project Report.${ext.toUpperCase()}`);
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.name).toBe(`Project Report.${ext.toUpperCase()}`);
        expect(result.normalized).toBe(`project report.${ext}`);
        expect(result.ext).toBe(ext);
      }
    }
  });

  it('trims surrounding whitespace and preserves the display name', () => {
    const result = validateFileName('  minutes.pdf  ');
    expect(result.ok && result.name).toBe('minutes.pdf');
  });

  it('rejects unsupported or missing extensions', () => {
    for (const name of ['notes.txt', 'archive.zip', 'script.exe', 'sheet.xlsx', 'photo.jpeg', 'noextension', 'trailing.', '.pdf']) {
      const result = validateFileName(name);
      expect(result.ok, name).toBe(false);
    }
  });

  it('rejects path separators, traversal and control characters', () => {
    for (const name of ['../evil.pdf', 'folder/evil.pdf', 'folder\\evil.pdf', 'bad\u0000.pdf', 'bad\nname.pdf', '..', '.']) {
      const result = validateFileName(name);
      expect(result.ok, name).toBe(false);
    }
  });

  it('rejects non-strings, empty names and over-long names', () => {
    expect(validateFileName(undefined).ok).toBe(false);
    expect(validateFileName('').ok).toBe(false);
    expect(validateFileName('   ').ok).toBe(false);
    expect(validateFileName(`${'a'.repeat(252)}.pdf`).ok).toBe(false);
    expect(validateFileName(`${'a'.repeat(251)}.pdf`).ok).toBe(true);
  });
});

describe('file type helpers', () => {
  it('maps MIME types to short type keys', () => {
    expect(fileTypeFromMime('application/pdf')).toBe('pdf');
    expect(fileTypeFromMime('image/png')).toBe('png');
    expect(fileTypeFromMime('image/jpeg')).toBe('jpg');
    expect(fileTypeFromMime('application/vnd.openxmlformats-officedocument.wordprocessingml.document')).toBe('docx');
    expect(fileTypeFromMime('text/plain')).toBeNull();
  });

  it('extracts extensions', () => {
    expect(extensionOf('Report.FINAL.PDF')).toBe('pdf');
    expect(extensionOf('no-dot')).toBe('');
    expect(extensionOf('.hidden')).toBe('');
    expect(extensionOf('trailing.')).toBe('');
  });
});
