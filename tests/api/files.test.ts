import { describe, expect, it } from 'vitest';
import { sha256Hex } from '@/lib/crypto';
import {
  api,
  createInvite,
  createWorkspace,
  downloadFile,
  fakeObjects,
  joinWithInvite,
  listAllFiles,
  listFiles,
  makeDocx,
  makeFile,
  makeJpg,
  makePdf,
  makePng,
  registerUser,
  uploadFile,
  type Session,
} from '../support/api-helpers';
import { makeZip } from '../support/fixtures';

async function freshWorkspace() {
  const owner = await registerUser('Owner User');
  const tenant = await createWorkspace(owner, { name: 'File Test Club' });
  return { owner, tenant };
}

async function workspaceWithMember() {
  const { owner, tenant } = await freshWorkspace();
  const invite = await createInvite(owner, tenant.id);
  const member = await registerUser('Member User');
  expect((await joinWithInvite(member, invite.data.code)).status).toBe(200);
  return { owner, member, tenant };
}

function tenantObjects<T extends { path: string }>(objects: T[], tenantId: string): T[] {
  return objects.filter((object) => object.path.startsWith(`tenants/${tenantId}/`));
}

describe('file uploads', () => {
  it('accepts PDF, PNG, JPG and DOCX, stores objects in cloud storage and records metadata', async () => {
    const { owner, tenant } = await freshWorkspace();
    const fixtures = [
      { ext: 'pdf' as const, name: 'report.pdf', size: 1000 },
      { ext: 'png' as const, name: 'poster.png', size: 600 },
      { ext: 'jpg' as const, name: 'photo.jpg', size: 700 },
      { ext: 'docx' as const, name: 'minutes.docx', size: 1500 },
    ];
    let expectedUsed = 0;
    for (const fixture of fixtures) {
      const { bytes, mime } = makeFile(fixture.ext, fixture.size, fixture.name);
      const response = await uploadFile(owner, tenant.id, fixture.name, bytes, mime);
      expect(response.status, JSON.stringify(response.json)).toBe(201);
      const { file, version, usage, deduplicated, newVersion } = response.data;
      expect(file).toMatchObject({
        tenantId: tenant.id,
        name: fixture.name,
        mimeType: mime,
        type: fixture.ext,
        sizeBytes: fixture.size,
        currentVersionNumber: 1,
        versionCount: 1,
        uploadedBy: { id: owner.userId, fullName: 'Owner User', email: owner.email },
      });
      expect(file.sha256).toBe(sha256Hex(bytes));
      expect(version).toMatchObject({ versionNumber: 1, sizeBytes: fixture.size, isCurrent: true, restoredFromVersion: null });
      expect(deduplicated).toBe(false);
      expect(newVersion).toBe(false);
      expectedUsed += fixture.size;
      expect(usage.usedBytes).toBe(expectedUsed);
      expect(usage.quotaBytes).toBe(15 * 1024 * 1024);
    }

    const usage = await api(owner, `/api/tenants/${tenant.id}/usage`);
    expect(usage.status).toBe(200);
    expect(usage.data.usage).toMatchObject({ usedBytes: expectedUsed, fileCount: 4, versionCount: 4, objectCount: 4 });

    const objects = tenantObjects(await fakeObjects(), tenant.id);
    expect(objects).toHaveLength(4);
    expect(objects.every((o: any) => o.bucket === 'campusdrive' && o.path.startsWith(`tenants/${tenant.id}/objects/`))).toBe(true);
    expect(new Set(objects.map((o: any) => o.sha256))).toEqual(new Set(fixtures.map((f) => sha256Hex(makeFile(f.ext, f.size, f.name).bytes))));
  });

  it('rejects spoofed, fake, mismatched and unsafe uploads without touching storage or quota', async () => {
    const { owner, tenant } = await freshWorkspace();
    const png = makePng();
    const pdf = makePdf(0, 'Genuine PDF');

    // 1. plain text pretending to be a PDF
    const text = await uploadFile(owner, tenant.id, 'notes.pdf', new TextEncoder().encode('just some text'), 'application/pdf');
    expect(text.status).toBe(415);
    expect(text.error.code).toBe('unsupported_file_type');

    // 2. PNG bytes named .pdf with a PDF mime type (declared type mismatch)
    const pngAsPdf = await uploadFile(owner, tenant.id, 'fake.pdf', png, 'application/pdf');
    expect(pngAsPdf.status).toBe(415);
    expect(pngAsPdf.error.message).toMatch(/does not match/i);

    // 3. PNG bytes named .pdf with a generic mime type (magic bytes catch it)
    const genericPng = await uploadFile(owner, tenant.id, 'fake.pdf', png, 'application/octet-stream');
    expect(genericPng.status).toBe(415);

    // 4. a generic ZIP renamed to .docx is not a Word document
    const zip = makeZip([{ name: 'hello.txt', data: 'not a word document' }]);
    const fakeDocx = await uploadFile(owner, tenant.id, 'notes.docx', zip, 'application/octet-stream');
    expect(fakeDocx.status).toBe(415);

    // 5. unsupported extension / executable
    const exe = await uploadFile(owner, tenant.id, 'setup.exe', new Uint8Array([0x4d, 0x5a, 0x90, 0x00]), 'application/octet-stream');
    expect(exe.status).toBe(400);
    expect(exe.error.code).toBe('invalid_file_name');
    expect(exe.error.message).toMatch(/Unsupported file type/i);

    const txt = await uploadFile(owner, tenant.id, 'readme.txt', new TextEncoder().encode('hello'), 'text/plain');
    expect(txt.status).toBe(400);

    // 6. declared type conflicts with a real extension
    const wrongMime = await uploadFile(owner, tenant.id, 'real.pdf', pdf, 'image/png');
    expect(wrongMime.status).toBe(415);
    expect(wrongMime.error.message).toMatch(/declared type/i);

    // 7. empty file
    const empty = await uploadFile(owner, tenant.id, 'empty.pdf', new Uint8Array(), 'application/pdf');
    expect(empty.status).toBe(400);
    expect(empty.error.code).toBe('empty_file');

    // 8. path traversal attempts
    for (const name of ['../evil.pdf', 'folder/evil.pdf', 'folder\\evil.pdf']) {
      const traversal = await uploadFile(owner, tenant.id, name, pdf, 'application/pdf');
      expect(traversal.status, name).toBe(400);
      expect(traversal.error.code).toBe('invalid_file_name');
    }

    // 9. missing file for a valid tenant → distinct error
    const form = new FormData();
    form.set('tenantId', tenant.id);
    const missing = await api(owner, '/api/files', { method: 'POST', form });
    expect(missing.status).toBe(400);
    expect(missing.error.code).toBe('missing_file');

    // 10. bad / missing / unauthorized tenant ids
    const badTenant = await uploadFile(owner, 'not-a-uuid', 'a.pdf', pdf);
    expect(badTenant.status).toBe(400);
    expect(badTenant.error.code).toBe('validation_error');
    const noTenant = new FormData();
    noTenant.set('file', new File([pdf as unknown as BlobPart], 'a.pdf', { type: 'application/pdf' }));
    expect((await api(owner, '/api/files', { method: 'POST', form: noTenant })).status).toBe(400);

    const other = await registerUser('Other Tenant Owner');
    const otherTenant = await createWorkspace(other, { name: 'Other Club' });
    const crossed = await uploadFile(owner, otherTenant.id, 'a.pdf', pdf);
    expect(crossed.status).toBe(404);

    // Nothing was persisted by any failed attempt.
    expect(await listAllFiles(owner, tenant.id)).toHaveLength(0);
    expect(await listAllFiles(other, otherTenant.id)).toHaveLength(0);
    expect(tenantObjects(await fakeObjects(), tenant.id)).toHaveLength(0);
    const usage = await api(owner, `/api/tenants/${tenant.id}/usage`);
    expect(usage.data.usage).toMatchObject({ usedBytes: 0, fileCount: 0, objectCount: 0 });
  });
});

describe('listing, search, filtering, sorting and pagination', () => {
  it('returns only the caller’s tenant files with accurate sorting and filters', async () => {
    const { owner, tenant } = await freshWorkspace();
    const uploads: [string, Uint8Array, string, number][] = [
      ['alpha-report.pdf', makeFile('pdf', 1000, 'alpha').bytes, 'application/pdf', 1000],
      ['beta-notes.pdf', makeFile('pdf', 3000, 'beta').bytes, 'application/pdf', 3000],
      ['campus-logo.png', makeFile('png', 500, 'logo').bytes, 'image/png', 500],
      ['group-photo.jpg', makeFile('jpg', 700, 'photo').bytes, 'image/jpeg', 700],
      ['handbook.docx', makeFile('docx', 2000, 'handbook').bytes, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 2000],
    ];
    for (const [name, bytes, mime] of uploads) {
      expect((await uploadFile(owner, tenant.id, name, bytes, mime)).status).toBe(201);
    }

    const all = await listFiles(owner, tenant.id);
    expect(all.status).toBe(200);
    expect(all.data.pagination).toEqual({ page: 1, limit: 12, total: 5, totalPages: 1 });
    expect(all.data.role).toBe('owner');
    expect(all.data.items.map((f: any) => f.name)).toEqual([
      'handbook.docx',
      'group-photo.jpg',
      'campus-logo.png',
      'beta-notes.pdf',
      'alpha-report.pdf',
    ]);
    const sample = all.data.items[0];
    expect(sample).toMatchObject({ tenantId: tenant.id, sizeBytes: 2000, versionCount: 1, currentVersionNumber: 1, type: 'docx' });

    // Search is case-insensitive, partial and escapes LIKE wildcards.
    expect((await listFiles(owner, tenant.id, { search: 'REPORT' })).data.items.map((f: any) => f.name)).toEqual(['alpha-report.pdf']);
    expect((await listFiles(owner, tenant.id, { search: 'report' })).data.pagination.total).toBe(1);
    expect((await listFiles(owner, tenant.id, { search: '%' })).data.pagination.total).toBe(0);
    expect((await listFiles(owner, tenant.id, { search: '_' })).data.pagination.total).toBe(0);

    // Type filters.
    expect((await listFiles(owner, tenant.id, { type: 'pdf' })).data.pagination.total).toBe(2);
    expect((await listFiles(owner, tenant.id, { type: 'png' })).data.items.map((f: any) => f.name)).toEqual(['campus-logo.png']);
    expect((await listFiles(owner, tenant.id, { type: 'jpg' })).data.pagination.total).toBe(1);
    expect((await listFiles(owner, tenant.id, { type: 'docx' })).data.pagination.total).toBe(1);
    expect((await listFiles(owner, tenant.id, { type: 'all' })).data.pagination.total).toBe(5);
    expect((await listFiles(owner, tenant.id, { type: 'exe' })).status).toBe(400);

    // Sorting.
    expect((await listFiles(owner, tenant.id, { sort: 'name', order: 'asc' })).data.items.map((f: any) => f.name)).toEqual([
      'alpha-report.pdf',
      'beta-notes.pdf',
      'campus-logo.png',
      'group-photo.jpg',
      'handbook.docx',
    ]);
    expect((await listFiles(owner, tenant.id, { sort: 'name', order: 'desc' })).data.items.map((f: any) => f.name)[0]).toBe('handbook.docx');
    expect((await listFiles(owner, tenant.id, { sort: 'size', order: 'desc' })).data.items.map((f: any) => f.sizeBytes)).toEqual([3000, 2000, 1000, 700, 500]);
    expect((await listFiles(owner, tenant.id, { sort: 'size', order: 'asc' })).data.items.map((f: any) => f.sizeBytes)).toEqual([500, 700, 1000, 2000, 3000]);
    expect((await listFiles(owner, tenant.id, { sort: 'date', order: 'asc' })).data.items.map((f: any) => f.name)[0]).toBe('alpha-report.pdf');
    expect((await listFiles(owner, tenant.id, { sort: 'bogus' })).status).toBe(400);

    // Pagination.
    const page1 = await listFiles(owner, tenant.id, { limit: 2, page: 1 });
    expect(page1.data.pagination).toEqual({ page: 1, limit: 2, total: 5, totalPages: 3 });
    expect(page1.data.items.map((f: any) => f.name)).toEqual(['handbook.docx', 'group-photo.jpg']);
    const page2 = await listFiles(owner, tenant.id, { limit: 2, page: 2 });
    expect(page2.data.items.map((f: any) => f.name)).toEqual(['campus-logo.png', 'beta-notes.pdf']);
    const page3 = await listFiles(owner, tenant.id, { limit: 2, page: 3 });
    expect(page3.data.items.map((f: any) => f.name)).toEqual(['alpha-report.pdf']);
    expect((await listFiles(owner, tenant.id, { limit: 2, page: 9 })).data.items).toEqual([]);
    expect((await listFiles(owner, tenant.id, { limit: 100 })).status).toBe(400);
    expect((await listFiles(owner, tenant.id, { limit: 0 })).status).toBe(400);
    expect((await listFiles(owner, tenant.id, { page: 0 })).status).toBe(400);

    // A member of the same tenant sees the same list; outsiders get 404.
    const invite = await createInvite(owner, tenant.id);
    const member = await registerUser('Listing Member');
    await joinWithInvite(member, invite.data.code);
    const memberList = await listFiles(member, tenant.id);
    expect(memberList.status).toBe(200);
    expect(memberList.data.role).toBe('member');
    expect(memberList.data.pagination.total).toBe(5);

    const outsider = await registerUser('Listing Outsider');
    expect((await listFiles(outsider, tenant.id)).status).toBe(404);
    expect((await api(owner, '/api/files')).status).toBe(400);
  });
});

describe('file detail, previews and downloads', () => {
  it('returns metadata, versions and role-aware permissions', async () => {
    const { owner, member, tenant } = await workspaceWithMember();
    const uploaded = await uploadFile(owner, tenant.id, 'brief.pdf', makePdf(0, 'Brief'), 'application/pdf');
    const fileId = uploaded.data.file.id;

    const ownerDetail = await api(owner, `/api/files/${fileId}`);
    expect(ownerDetail.status).toBe(200);
    expect(ownerDetail.data.role).toBe('owner');
    expect(ownerDetail.data.permissions).toEqual({ canDownload: true, canPreview: true, canShare: true, canRestore: true, canDelete: true });
    expect(ownerDetail.data.versions).toHaveLength(1);

    const memberDetail = await api(member, `/api/files/${fileId}`);
    expect(memberDetail.status).toBe(200);
    expect(memberDetail.data.role).toBe('member');
    expect(memberDetail.data.permissions.canDelete).toBe(false);
    expect(memberDetail.data.permissions.canRestore).toBe(true);
    expect(memberDetail.data.permissions.canDownload).toBe(true);

    const versions = await api(member, `/api/files/${fileId}/versions`);
    expect(versions.status).toBe(200);
    expect(versions.data.versions[0]).toMatchObject({ versionNumber: 1, isCurrent: true });

    const outsider = await registerUser('Detail Outsider');
    expect((await api(outsider, `/api/files/${fileId}`)).status).toBe(404);
    expect((await api(outsider, `/api/files/${fileId}/versions`)).status).toBe(404);
    expect((await api(owner, '/api/files/00000000-0000-4000-8000-000000000000')).status).toBe(404);
    expect((await api(owner, '/api/files/not-a-uuid')).status).toBe(404);
  });

  it('serves short-lived inline previews and attachment downloads for the right version', async () => {
    const { owner, member, tenant } = await workspaceWithMember();
    const v1 = makeFile('pdf', 1500, 'version one').bytes;
    const v2 = makeFile('pdf', 1800, 'version two').bytes;
    const first = await uploadFile(owner, tenant.id, 'report.pdf', v1, 'application/pdf');
    const fileId = first.data.file.id;
    expect((await uploadFile(owner, tenant.id, 'report.pdf', v2, 'application/pdf')).status).toBe(201);

    // Preview (current version) returns an inline signed URL.
    const preview = await api(member, `/api/files/${fileId}/preview`);
    expect(preview.status).toBe(200);
    expect(preview.data).toMatchObject({ kind: 'pdf', fileName: 'report.pdf', mimeType: 'application/pdf', type: 'pdf', versionNumber: 2, sizeBytes: 1800 });
    expect(preview.data.url).toContain('/storage/v1/object/sign/');
    expect(preview.data.url).not.toContain('download=');
    const inline = await fetch(preview.data.url);
    expect(inline.status).toBe(200);
    expect(Buffer.from(await inline.arrayBuffer()).equals(Buffer.from(v2))).toBe(true);
    expect(inline.headers.get('content-disposition')).toBe('inline');

    // Preview a specific older version.
    const previewV1 = await api(owner, `/api/files/${fileId}/preview?version=1`);
    expect(previewV1.status).toBe(200);
    expect(previewV1.data.versionNumber).toBe(1);
    expect(Buffer.from(await (await fetch(previewV1.data.url)).arrayBuffer()).equals(Buffer.from(v1))).toBe(true);

    // Download redirects to an attachment signed URL.
    const download = await downloadFile(member, fileId);
    expect(download.redirect.status).toBe(302);
    expect(download.redirect.headers.get('cache-control')).toContain('no-store');
    expect(download.location).toContain('/storage/v1/object/sign/');
    expect(download.location).toContain('download=report.pdf');
    expect(download.finalStatus).toBe(200);
    expect(download.contentDisposition).toMatch(/^attachment/);
    expect(download.bytes?.equals(Buffer.from(v2))).toBe(true);

    const downloadV1 = await downloadFile(owner, fileId, 1);
    expect(downloadV1.bytes?.equals(Buffer.from(v1))).toBe(true);

    // Bad version parameters.
    expect((await downloadFile(owner, fileId, 99)).redirect.status).toBe(404);
    const badVersion = await api(owner, `/api/files/${fileId}/preview?version=abc`);
    expect(badVersion.status).toBe(400);
    expect(badVersion.error.code).toBe('validation_error');

    // Only the download endpoint logs download events (preview does not).
    const activity = await api(owner, `/api/tenants/${tenant.id}/activity?filter=downloads`);
    expect(activity.data.items).toHaveLength(2);
    expect(activity.data.items[0].metadata).toMatchObject({ versionNumber: 1, via: 'api' });

    // Type-specific preview kinds.
    const pngFile = await uploadFile(owner, tenant.id, 'poster.png', makePng(), 'image/png');
    const jpgFile = await uploadFile(owner, tenant.id, 'photo.jpg', makeJpg(), 'image/jpeg');
    const docxFile = await uploadFile(owner, tenant.id, 'doc.docx', makeDocx(), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    expect((await api(owner, `/api/files/${pngFile.data.file.id}/preview`)).data.kind).toBe('image');
    expect((await api(owner, `/api/files/${jpgFile.data.file.id}/preview`)).data.kind).toBe('image');
    expect((await api(owner, `/api/files/${docxFile.data.file.id}/preview`)).data.kind).toBe('document');

    // Outsiders cannot preview or download.
    const outsider = await registerUser('Preview Outsider');
    expect((await api(outsider, `/api/files/${fileId}/preview`)).status).toBe(404);
    expect((await api(outsider, `/api/files/${fileId}/download`)).status).toBe(404);
  });
});

describe('file versioning', () => {
  it('creates a new version per upload of the same name and retains only three', async () => {
    const { owner, tenant } = await freshWorkspace();
    const contents = [1, 2, 3, 4].map((n) => makeFile('pdf', 1000, `revision ${n}`).bytes);
    const names = ['project-report.pdf', 'Project-Report.PDF', 'project-report.pdf', 'project-report.pdf'];
    let fileId = '';

    for (let i = 0; i < 4; i += 1) {
      const response = await uploadFile(owner, tenant.id, names[i], contents[i], 'application/pdf');
      expect(response.status, JSON.stringify(response.json)).toBe(201);
      fileId = response.data.file.id;
      expect(response.data.file.name).toBe('project-report.pdf');
      expect(response.data.file.currentVersionNumber).toBe(i + 1);
      expect(response.data.version.versionNumber).toBe(i + 1);
      expect(response.data.newVersion).toBe(i > 0);
      expect(response.data.previousVersionNumber).toBe(i === 0 ? null : i);
      expect(response.data.evictedVersionNumber).toBe(i === 3 ? 1 : null);
    }

    const detail = await api(owner, `/api/files/${fileId}`);
    expect(detail.status).toBe(200);
    expect(detail.data.file).toMatchObject({ currentVersionNumber: 4, versionCount: 3, sizeBytes: 1000 });
    expect(detail.data.versions.map((v: any) => v.versionNumber)).toEqual([4, 3, 2]);
    expect(detail.data.versions.map((v: any) => v.isCurrent)).toEqual([true, false, false]);
    expect(detail.data.versions[0]).toMatchObject({ sizeBytes: 1000, uploadedBy: { fullName: 'Owner User' } });
    expect(detail.data.versions[0].sha256).toBe(sha256Hex(contents[3]));
    expect(detail.data.versions[2].sha256).toBe(sha256Hex(contents[1]));

    const usage = await api(owner, `/api/tenants/${tenant.id}/usage`);
    expect(usage.data.usage).toMatchObject({ usedBytes: 3000, objectCount: 3, fileCount: 1, versionCount: 3 });

    const objects = tenantObjects(await fakeObjects(), tenant.id);
    expect(objects).toHaveLength(3);
    const storedShas = new Set(objects.map((o: any) => o.sha256));
    expect(storedShas.has(sha256Hex(contents[0]))).toBe(false);
    expect(storedShas.has(sha256Hex(contents[1]))).toBe(true);
    expect(storedShas.has(sha256Hex(contents[2]))).toBe(true);
    expect(storedShas.has(sha256Hex(contents[3]))).toBe(true);

    // Current and retained versions are downloadable; the evicted one is gone.
    expect((await downloadFile(owner, fileId)).bytes?.equals(Buffer.from(contents[3]))).toBe(true);
    expect((await downloadFile(owner, fileId, 2)).bytes?.equals(Buffer.from(contents[1]))).toBe(true);
    expect((await downloadFile(owner, fileId, 1)).redirect.status).toBe(404);

    const uploads = await api(owner, `/api/tenants/${tenant.id}/activity?filter=uploads`);
    expect(uploads.data.items.map((item: any) => item.metadata.versionNumber)).toEqual([4, 3, 2, 1]);
    expect(uploads.data.items.map((item: any) => item.metadata.evictedVersionNumber)).toEqual([1, null, null, null]);
  });

  it('restores an older version by cloning it into a new version without losing history', async () => {
    const { owner, member, tenant } = await workspaceWithMember();
    const contents = [1, 2, 3, 4, 5].map((n) => makeFile('pdf', 1000, `restore test ${n}`).bytes);
    let fileId = '';
    for (let i = 0; i < 4; i += 1) {
      const response = await uploadFile(owner, tenant.id, 'handbook.pdf', contents[i], 'application/pdf');
      fileId = response.data.file.id;
    }
    // Versions are currently [4, 3, 2].

    // Member restores version 2 → new version 5 with v2's content; v2 is evicted.
    const restored = await api(member, `/api/files/${fileId}/restore`, { method: 'POST', body: { versionNumber: 2 } });
    expect(restored.status, JSON.stringify(restored.json)).toBe(201);
    expect(restored.data).toMatchObject({ restoredFromVersion: 2, evictedVersionNumber: 2 });
    expect(restored.data.version).toMatchObject({ versionNumber: 5, isCurrent: true, restoredFromVersion: 2, sizeBytes: 1000 });
    expect(restored.data.version.uploadedBy.fullName).toBe('Member User');
    expect(restored.data.file).toMatchObject({ currentVersionNumber: 5, versionCount: 3 });
    expect(restored.data.usage).toMatchObject({ usedBytes: 3000, objectCount: 3, versionCount: 3, fileCount: 1 });

    const detail = await api(owner, `/api/files/${fileId}`);
    expect(detail.data.versions.map((v: any) => [v.versionNumber, v.restoredFromVersion, v.isCurrent])).toEqual([
      [5, 2, true],
      [4, null, false],
      [3, null, false],
    ]);

    // The current content is now exactly version 2's content.
    const downloaded = await downloadFile(owner, fileId);
    expect(downloaded.bytes?.equals(Buffer.from(contents[1]))).toBe(true);

    // Restoring the already-current version or an evicted/unknown version fails cleanly.
    const alreadyCurrent = await api(owner, `/api/files/${fileId}/restore`, { method: 'POST', body: { versionNumber: 5 } });
    expect(alreadyCurrent.status).toBe(400);
    expect(alreadyCurrent.error.code).toBe('already_current');
    expect((await api(owner, `/api/files/${fileId}/restore`, { method: 'POST', body: { versionNumber: 2 } })).status).toBe(404);
    expect((await api(owner, `/api/files/${fileId}/restore`, { method: 'POST', body: { versionNumber: 99 } })).status).toBe(404);
    expect((await api(owner, `/api/files/${fileId}/restore`, { method: 'POST', body: { versionNumber: 0 } })).status).toBe(400);
    expect((await api(owner, `/api/files/${fileId}/restore`, { method: 'POST', body: {} })).status).toBe(400);

    // Restoring version 3 (oldest retained) evicts v3? No: next is 6, evicts <= 3 → v3 itself is cloned first, then evicted.
    const restoreOldest = await api(owner, `/api/files/${fileId}/restore`, { method: 'POST', body: { versionNumber: 4 } });
    expect(restoreOldest.status).toBe(201);
    expect(restoreOldest.data.version.versionNumber).toBe(6);
    expect(restoreOldest.data.restoredFromVersion).toBe(4);
    expect(restoreOldest.data.evictedVersionNumber).toBe(3);
    const after = await api(owner, `/api/files/${fileId}`);
    expect(after.data.versions.map((v: any) => v.versionNumber)).toEqual([6, 5, 4]);
    expect((await downloadFile(owner, fileId)).bytes?.equals(Buffer.from(contents[3]))).toBe(true);

    // Usage stays accurate: v3 (content 2) was evicted; v4 and v6 share content 4.
    const usage = await api(owner, `/api/tenants/${tenant.id}/usage`);
    expect(usage.data.usage).toMatchObject({ usedBytes: 2000, objectCount: 2, fileCount: 1, versionCount: 3 });

    const activity = await api(owner, `/api/tenants/${tenant.id}/activity?filter=restores`);
    expect(activity.data.items).toHaveLength(2);
    expect(activity.data.items.map((item: any) => item.metadata)).toEqual([
      expect.objectContaining({ versionNumber: 6, restoredFromVersion: 4, evictedVersionNumber: 3 }),
      expect.objectContaining({ versionNumber: 5, restoredFromVersion: 2, evictedVersionNumber: 2 }),
    ]);

    // Outsiders cannot restore.
    const outsider = await registerUser('Restore Outsider');
    expect((await api(outsider, `/api/files/${fileId}/restore`, { method: 'POST', body: { versionNumber: 6 } })).status).toBe(404);
  });
});

describe('deleting files', () => {
  it('allows only owners to delete and removes versions, blobs and share links', async () => {
    const { owner, member, tenant } = await workspaceWithMember();
    const bytes1 = makeFile('pdf', 1000, 'delete one').bytes;
    const bytes2 = makeFile('pdf', 1000, 'delete two').bytes;
    const otherBytes = makeFile('pdf', 800, 'keep me').bytes;
    const first = await uploadFile(owner, tenant.id, 'to-delete.pdf', bytes1, 'application/pdf');
    const second = await uploadFile(owner, tenant.id, 'to-delete.pdf', bytes2, 'application/pdf');
    const kept = await uploadFile(owner, tenant.id, 'keep.pdf', otherBytes, 'application/pdf');
    const fileId = first.data.file.id;
    expect(second.data.file.id).toBe(fileId);

    const share = await api(owner, `/api/files/${fileId}/share`, { method: 'POST' });
    expect(share.status).toBe(201);

    // A member may not delete.
    const forbidden = await api(member, `/api/files/${fileId}`, { method: 'DELETE' });
    expect(forbidden.status).toBe(403);
    expect(forbidden.error.code).toBe('forbidden');
    expect((await api(owner, `/api/files/${fileId}`)).status).toBe(200);

    // An outsider sees 404 and cannot delete.
    const outsider = await registerUser('Delete Outsider');
    expect((await api(outsider, `/api/files/${fileId}`, { method: 'DELETE' })).status).toBe(404);

    // The owner deletes the file.
    const deleted = await api(owner, `/api/files/${fileId}`, { method: 'DELETE' });
    expect(deleted.status, JSON.stringify(deleted.json)).toBe(200);
    expect(deleted.data).toMatchObject({ deleted: true, fileName: 'to-delete.pdf', freedBytes: 2000 });
    expect(deleted.data.usage).toMatchObject({ usedBytes: 800, objectCount: 1, fileCount: 1, versionCount: 1 });

    expect((await api(owner, `/api/files/${fileId}`)).status).toBe(404);
    expect((await api(owner, `/api/files/${fileId}/versions`)).status).toBe(404);
    expect((await downloadFile(owner, fileId)).redirect.status).toBe(404);
    expect((await api(owner, `/api/files/${fileId}`, { method: 'DELETE' })).status).toBe(404);

    // Its share link was invalidated with it.
    const publicLink = await fetch(share.data.share.url, { redirect: 'manual' });
    expect(publicLink.status).toBe(404);

    const remaining = await listAllFiles(owner, tenant.id);
    expect(remaining.map((f: any) => f.name)).toEqual(['keep.pdf']);

    // Only the surviving object remains in storage.
    const objects = tenantObjects(await fakeObjects(), tenant.id);
    expect(objects).toHaveLength(1);
    expect(objects[0].sha256).toBe(sha256Hex(otherBytes));

    const activity = await api(owner, `/api/tenants/${tenant.id}/activity?filter=deletes`);
    expect(activity.data.items).toHaveLength(1);
    expect(activity.data.items[0]).toMatchObject({ action: 'delete', fileName: 'to-delete.pdf', actor: { fullName: 'Owner User' } });
    expect(activity.data.items[0].metadata).toMatchObject({ fileId, versionsRemoved: 2, freedBytes: 2000, shareLinksInvalidated: true });

    // Deleting the last file frees all storage.
    const last = await api(owner, `/api/files/${kept.data.file.id}`, { method: 'DELETE' });
    expect(last.status).toBe(200);
    expect(last.data.usage).toMatchObject({ usedBytes: 0, fileCount: 0, versionCount: 0, objectCount: 0 });
    expect(tenantObjects(await fakeObjects(), tenant.id)).toHaveLength(0);

    // The owner of another tenant gets 404 for this tenant's file too.
    const otherOwner = await registerUser('Other Delete Owner');
    const otherTenant = await createWorkspace(otherOwner);
    const otherFile = await uploadFile(otherOwner, otherTenant.id, 'theirs.pdf', makePdf(), 'application/pdf');
    expect((await api(otherOwner, `/api/files/${fileId}`, { method: 'DELETE' })).status).toBe(404);
    expect((await api(otherOwner, `/api/files/${otherFile.data.file.id}`, { method: 'DELETE' })).status).toBe(200);
  });
});
