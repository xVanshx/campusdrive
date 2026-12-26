/**
 * Deterministic file fixtures for tests. Every fixture is a structurally valid
 * file for its format (real PNG/JPG bytes, a real single-page PDF with a
 * correct xref table, and a real uncompressed ZIP container for DOCX).
 */

export type FixtureExt = 'pdf' | 'png' | 'jpg' | 'docx';

export const FIXTURE_MIME: Record<FixtureExt, string> = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};

const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

const JPG_1X1 = Buffer.from(
  '/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVN//2Q==',
  'base64',
);

function padAfter(bytes: Uint8Array, extraBytes: number): Uint8Array {
  if (extraBytes <= 0) return bytes;
  if (extraBytes === 1) return Buffer.concat([Buffer.from(bytes), Buffer.from('\n')]);
  // "\n%" + (extraBytes - 2) filler bytes = exactly extraBytes appended.
  return Buffer.concat([Buffer.from(bytes), Buffer.from('\n%'), Buffer.alloc(extraBytes - 2, 'p')]);
}

/** Build a valid PDF with one or more pages; extra size is appended as a PDF comment. */
export function makePdf(extraBytes = 0, text = 'CampusDrive test document', pageCount = 1): Uint8Array {
  const safeText = text.replace(/[()\\]/g, '');
  const count = Math.max(1, Math.floor(pageCount));
  const fontObjNum = 3 + count * 2; // catalog(1), pages(2), then (page, content) pairs, font last
  const objects: string[] = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${Array.from({ length: count }, (_, i) => `${3 + i * 2} 0 R`).join(' ')}] /Count ${count} >>`,
  ];
  for (let i = 0; i < count; i += 1) {
    const contentObjNum = 4 + i * 2;
    const content = `BT /F1 24 Tf 72 760 Td (${safeText}${count > 1 ? ` - page ${i + 1}` : ''}) Tj ET`;
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents ${contentObjNum} 0 R /Resources << /Font << /F1 ${fontObjNum} 0 R >> >> >>`,
    );
    objects.push(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
  }
  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');

  let pdf = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n';
  const offsets: number[] = [];
  objects.forEach((body, index) => {
    offsets.push(Buffer.byteLength(pdf, 'latin1'));
    pdf += `${index + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xrefOffset = Buffer.byteLength(pdf, 'latin1');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) {
    pdf += `${String(offset).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  return padAfter(Buffer.from(pdf, 'latin1'), extraBytes);
}

export function makePng(extraBytes = 0): Uint8Array {
  return padAfter(PNG_1X1, extraBytes);
}

export function makeJpg(extraBytes = 0): Uint8Array {
  return padAfter(JPG_1X1, extraBytes);
}

// ---------------------------------------------------------------------------
// Minimal store-only ZIP writer (for DOCX fixtures)
// ---------------------------------------------------------------------------
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function makeZip(entries: { name: string; data: Uint8Array | string }[]): Uint8Array {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = Buffer.from(entry.name, 'utf8');
    const data = typeof entry.data === 'string' ? Buffer.from(entry.data, 'utf8') : Buffer.from(entry.data);
    const crc = crc32(data);

    const local = Buffer.alloc(30 + nameBytes.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // version needed
    local.writeUInt16LE(0, 6); // flags
    local.writeUInt16LE(0, 8); // stored
    local.writeUInt16LE(0, 10); // mod time
    local.writeUInt16LE(0x21, 12); // mod date 1980-01-01
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    local.writeUInt16LE(0, 28);
    nameBytes.copy(local, 30);
    locals.push(local, data);

    const central = Buffer.alloc(46 + nameBytes.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4); // version made by
    central.writeUInt16LE(20, 6); // version needed
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0x21, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt16LE(0, 30); // extra
    central.writeUInt16LE(0, 32); // comment
    central.writeUInt16LE(0, 34); // disk
    central.writeUInt16LE(0, 36); // internal attrs
    central.writeUInt32LE(0, 38); // external attrs
    central.writeUInt32LE(offset, 42);
    nameBytes.copy(central, 46);
    centrals.push(central);

    offset += local.length + data.length;
  }

  const centralDirectory = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDirectory.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...locals, centralDirectory, eocd]);
}

/** Build a real DOCX container; extra size is appended after the ZIP EOCD. */
export function makeDocx(extraBytes = 0, text = 'CampusDrive test document'): Uint8Array {
  const zip = makeZip([
    {
      name: '[Content_Types].xml',
      data:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
        '</Types>',
    },
    {
      name: '_rels/.rels',
      data:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
        '</Relationships>',
    },
    {
      name: 'word/document.xml',
      data:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
        `<w:body><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:body></w:document>`,
    },
  ]);
  return padAfter(zip, extraBytes);
}

/** Create a valid file for the given extension with an approximate size. */
export function makeFile(ext: FixtureExt, sizeBytes?: number, seed = '', pages = 1): { bytes: Uint8Array; mime: string; defaultName: string } {
  const mime = FIXTURE_MIME[ext];
  const defaultName = `sample.${ext}`;
  if (sizeBytes === undefined) {
    const bytes = ext === 'pdf' ? makePdf(0, `CampusDrive ${seed}`.trim(), pages) : ext === 'png' ? makePng() : ext === 'jpg' ? makeJpg() : makeDocx(0, `CampusDrive ${seed}`.trim());
    return { bytes, mime, defaultName };
  }
  // Generate a minimal valid file, then pad it to the requested exact size.
  const base =
    ext === 'pdf'
      ? Buffer.from(makePdf(0, `CampusDrive ${seed}`.trim(), pages))
      : ext === 'png'
        ? Buffer.from(makePng())
        : ext === 'jpg'
          ? Buffer.from(makeJpg())
          : Buffer.from(makeDocx(0, `CampusDrive ${seed}`.trim()));
  if (sizeBytes < base.length) {
    throw new Error(`Requested size ${sizeBytes} is smaller than the minimal ${ext} fixture (${base.length} bytes)`);
  }
  return { bytes: padAfter(base, sizeBytes - base.length), mime, defaultName };
}
