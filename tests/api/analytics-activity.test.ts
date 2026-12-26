import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import {
  ANON_KEY,
  api,
  createDbPool,
  createInvite,
  createWorkspace,
  directUpload,
  downloadFile,
  fakeObjects,
  joinWithInvite,
  makeFile,
  makePdf,
  registerUser,
  uploadFile,
  type Session,
} from '../support/api-helpers';

const MB = 1024 * 1024;
const db = createDbPool();
afterAll(async () => {
  await db.end();
});

async function freshWorkspace() {
  const owner = await registerUser('Activity Owner');
  const tenant = await createWorkspace(owner, { name: `Activity Club ${randomUUID().slice(0, 6)}` });
  return { owner, tenant };
}

describe('direct-to-storage uploads (files larger than the serverless body limit)', () => {
  it('issues a one-time signed upload URL and finalizes the upload with full validation', async () => {
    const { owner, tenant } = await freshWorkspace();
    const bytes = makeFile('pdf', 5 * MB, 'direct upload').bytes;

    const initiate = await api(owner, '/api/files/upload-url', {
      method: 'POST',
      body: { tenantId: tenant.id, fileName: 'large.pdf', sizeBytes: bytes.length, mimeType: 'application/pdf' },
    });
    expect(initiate.status, JSON.stringify(initiate.json)).toBe(201);
    const { uploadId, bucket, path: stagingPath, uploadUrl, token } = initiate.data;
    expect(uploadId).toMatch(/^[0-9a-f-]{36}$/);
    expect(bucket).toBe('campusdrive');
    expect(stagingPath).toBe(`tenants/${tenant.id}/staging/${uploadId}`);
    expect(uploadUrl).toMatch(new RegExp(`^${(process.env.FAKE_URL as string).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/storage/v1/object/upload/sign/`));
    expect(uploadUrl).toContain(`tenants/${tenant.id}/staging/${uploadId}`);
    expect(token).toBeTruthy();

    // Nothing is persisted or charged until finalize succeeds.
    expect((await api(owner, `/api/tenants/${tenant.id}/usage`)).data.usage.usedBytes).toBe(0);
    expect(await fakeObjects().then((o) => o.filter((x) => x.path.startsWith(`tenants/${tenant.id}/`)))).toHaveLength(0);

    // The browser uploads directly to the signed URL (no cookies, anon key only).
    const put = await fetch(uploadUrl, {
      method: 'PUT',
      headers: { apikey: ANON_KEY, Authorization: `Bearer ${ANON_KEY}`, 'Content-Type': 'application/pdf', 'x-upsert': 'false' },
      body: bytes as unknown as BodyInit,
    });
    expect(put.status).toBe(200);
    const staged = (await fakeObjects()).filter((o) => o.path === stagingPath);
    expect(staged).toHaveLength(1);
    expect(staged[0].sizeBytes).toBe(bytes.length);

    // Finalize: server downloads, validates bytes + quota, dedups, versions and logs.
    const finalize = await api(owner, '/api/files', {
      method: 'POST',
      body: { tenantId: tenant.id, fileName: 'large.pdf', uploadId },
    });
    expect(finalize.status, JSON.stringify(finalize.json)).toBe(201);
    expect(finalize.data.file).toMatchObject({ name: 'large.pdf', sizeBytes: bytes.length, type: 'pdf', tenantId: tenant.id, currentVersionNumber: 1 });
    expect(finalize.data.usage).toMatchObject({ usedBytes: bytes.length, fileCount: 1, objectCount: 1 });

    // Staging object was removed; only the final object remains.
    const objects = (await fakeObjects()).filter((o) => o.path.startsWith(`tenants/${tenant.id}/`));
    expect(objects).toHaveLength(1);
    expect(objects[0].path).toBe(`tenants/${tenant.id}/objects/${objects[0].path.split('/').pop()}`);
    expect(objects[0].sizeBytes).toBe(bytes.length);
    expect((await downloadFile(owner, finalize.data.file.id)).bytes?.equals(Buffer.from(bytes))).toBe(true);

    // The same upload cannot be finalized twice.
    const replay = await api(owner, '/api/files', { method: 'POST', body: { tenantId: tenant.id, fileName: 'large.pdf', uploadId } });
    expect(replay.status).toBe(400);
    expect(replay.error.code).toBe('upload_expired');

    // An unknown uploadId and a malformed body are rejected cleanly.
    const unknown = await api(owner, '/api/files', { method: 'POST', body: { tenantId: tenant.id, fileName: 'x.pdf', uploadId: randomUUID() } });
    expect(unknown.status).toBe(400);
    expect(unknown.error.code).toBe('upload_expired');
    const bad = await api(owner, '/api/files', { method: 'POST', body: { tenantId: tenant.id, fileName: 'x.pdf', uploadId: 'nope' } });
    expect(bad.status).toBe(400);
    expect(bad.error.code).toBe('validation_error');
  });

  it('validates upload-url requests: extension, MIME, size and membership', async () => {
    const { owner, tenant } = await freshWorkspace();
    const cases: [string, Record<string, unknown>, number, string][] = [
      ['executable name', { tenantId: tenant.id, fileName: 'tool.exe', sizeBytes: 1000, mimeType: 'application/octet-stream' }, 400, 'invalid_file_name'],
      ['mismatched declared MIME', { tenantId: tenant.id, fileName: 'poster.png', sizeBytes: 1000, mimeType: 'application/pdf' }, 415, 'unsupported_file_type'],
      ['file bigger than quota', { tenantId: tenant.id, fileName: 'huge.pdf', sizeBytes: 16 * MB, mimeType: 'application/pdf' }, 413, 'quota_exceeded'],
      ['non-positive size', { tenantId: tenant.id, fileName: 'a.pdf', sizeBytes: 0, mimeType: 'application/pdf' }, 400, 'validation_error'],
      ['path traversal name', { tenantId: tenant.id, fileName: '../a.pdf', sizeBytes: 1000, mimeType: 'application/pdf' }, 400, 'invalid_file_name'],
      ['bad tenant id', { tenantId: 'abc', fileName: 'a.pdf', sizeBytes: 1000, mimeType: 'application/pdf' }, 400, 'validation_error'],
    ];
    for (const [label, body, status, code] of cases) {
      const response = await api(owner, '/api/files/upload-url', { method: 'POST', body });
      expect(response.status, label).toBe(status);
      expect(response.error.code, label).toBe(code);
    }
    const tooBig = await api(owner, '/api/files/upload-url', {
      method: 'POST',
      body: { tenantId: tenant.id, fileName: 'huge.pdf', sizeBytes: 16 * MB, mimeType: 'application/pdf' },
    });
    expect(tooBig.error.message).toBe('Upload rejected. This file requires 16 MB, but only 15 MB is available.');

    const outsider = await registerUser('Direct Outsider');
    const denied = await api(outsider, '/api/files/upload-url', {
      method: 'POST',
      body: { tenantId: tenant.id, fileName: 'a.pdf', sizeBytes: 1000, mimeType: 'application/pdf' },
    });
    expect(denied.status).toBe(404);
    expect(denied.error.code).toBe('not_found');
  });

  it('rejects a finalized file with invalid bytes, cleans staging and enforces quota with exact numbers', async () => {
    const { owner, tenant } = await freshWorkspace();

    // 1. Invalid content uploaded directly to staging → rejected at finalize, staging removed.
    const bad = await api(owner, '/api/files/upload-url', {
      method: 'POST',
      body: { tenantId: tenant.id, fileName: 'not-really.pdf', sizeBytes: 500, mimeType: 'application/pdf' },
    });
    expect(bad.status).toBe(201);
    const textBytes = new TextEncoder().encode('this is definitely not a pdf file '.repeat(20));
    const putBad = await fetch(bad.data.uploadUrl, {
      method: 'PUT',
      headers: { apikey: ANON_KEY, Authorization: `Bearer ${ANON_KEY}`, 'Content-Type': 'application/pdf' },
      body: textBytes as unknown as BodyInit,
    });
    expect(putBad.status).toBe(200);
    const badFinalize = await api(owner, '/api/files', {
      method: 'POST',
      body: { tenantId: tenant.id, fileName: 'not-really.pdf', uploadId: bad.data.uploadId },
    });
    expect(badFinalize.status).toBe(415);
    expect(badFinalize.error.code).toBe('unsupported_file_type');
    expect((await fakeObjects()).filter((o) => o.path.startsWith(`tenants/${tenant.id}/`))).toHaveLength(0);
    expect((await api(owner, `/api/tenants/${tenant.id}/usage`)).data.usage.usedBytes).toBe(0);

    // 2. Quota check happens at finalize for direct uploads too.
    const tenMb = makeFile('pdf', 10 * MB, 'direct quota base').bytes;
    expect((await uploadFile(owner, tenant.id, 'base.pdf', tenMb, 'application/pdf')).status).toBe(201);

    // Issuing a signed URL is allowed (6 MB <= 15 MB quota); only 5 MB is actually left.
    const sixMb = makeFile('pdf', 6 * MB, 'direct quota overflow').bytes;
    const initiate = await api(owner, '/api/files/upload-url', {
      method: 'POST',
      body: { tenantId: tenant.id, fileName: 'overflow.pdf', sizeBytes: sixMb.length, mimeType: 'application/pdf' },
    });
    expect(initiate.status).toBe(201);
    const put = await fetch(initiate.data.uploadUrl, {
      method: 'PUT',
      headers: { apikey: ANON_KEY, Authorization: `Bearer ${ANON_KEY}`, 'Content-Type': 'application/pdf' },
      body: sixMb as unknown as BodyInit,
    });
    expect(put.status).toBe(200);

    const rejected = await api(owner, '/api/files', {
      method: 'POST',
      body: { tenantId: tenant.id, fileName: 'overflow.pdf', uploadId: initiate.data.uploadId },
    });
    expect(rejected.status).toBe(413);
    expect(rejected.error.code).toBe('quota_exceeded');
    expect(rejected.error.message).toBe('Upload rejected. This file requires 6 MB, but only 5 MB is available.');
    expect(rejected.error.details).toMatchObject({ requiredBytes: 6 * MB, availableBytes: 5 * MB, usedBytes: 10 * MB });

    // Staging cleaned, no new file, usage unchanged.
    const objects = (await fakeObjects()).filter((o) => o.path.startsWith(`tenants/${tenant.id}/`));
    expect(objects.filter((o) => o.path.includes('/staging/'))).toHaveLength(0);
    expect((await api(owner, `/api/tenants/${tenant.id}/usage`)).data.usage).toMatchObject({ usedBytes: 10 * MB, fileCount: 1, objectCount: 1 });

    // The signed upload URL is single-use.
    const replayPut = await fetch(initiate.data.uploadUrl, {
      method: 'PUT',
      headers: { apikey: ANON_KEY, Authorization: `Bearer ${ANON_KEY}`, 'Content-Type': 'application/pdf' },
      body: sixMb as unknown as BodyInit,
    });
    expect(replayPut.status).toBe(400);
  });
});

describe('activity log', () => {
  it('records upload, download, share, restore and delete events and never alters history', async () => {
    const { owner, tenant } = await freshWorkspace();
    const fileBytesV1 = makeFile('pdf', 1000, 'activity v1').bytes;
    const fileBytesV2 = makeFile('pdf', 1100, 'activity v2').bytes;

    const first = await uploadFile(owner, tenant.id, 'agenda.pdf', fileBytesV1, 'application/pdf');
    const fileId = first.data.file.id;
    await downloadFile(owner, fileId);
    const share = await api(owner, `/api/files/${fileId}/share`, { method: 'POST' });
    expect(share.status).toBe(201);
    expect((await uploadFile(owner, tenant.id, 'agenda.pdf', fileBytesV2, 'application/pdf')).status).toBe(201);
    const restored = await api(owner, `/api/files/${fileId}/restore`, { method: 'POST', body: { versionNumber: 1 } });
    expect(restored.status).toBe(201);

    // Rename the profile; later events use the new name.
    expect((await api(owner, '/api/me', { method: 'PATCH', body: { fullName: 'Activity Owner Renamed' } })).status).toBe(200);
    const other = await uploadFile(owner, tenant.id, 'minutes.pdf', makeFile('pdf', 900, 'minutes').bytes, 'application/pdf');
    expect(other.status).toBe(201);

    const deleted = await api(owner, `/api/files/${fileId}`, { method: 'DELETE' });
    expect(deleted.status).toBe(200);

    const feed = await api(owner, `/api/tenants/${tenant.id}/activity`);
    expect(feed.status).toBe(200);
    const items = feed.data.items as any[];
    expect(items.map((item) => item.action)).toEqual([
      'delete',
      'upload',
      'restore',
      'upload',
      'share',
      'download',
      'upload',
      'workspace_created',
    ]);

    // Every event carries an id, actor (current profile name), timestamp and relevant metadata.
    for (const item of items) {
      expect(item.id).toMatch(/^\d+$/);
      expect(Date.parse(item.createdAt)).not.toBeNaN();
      expect(item.actor).toEqual({ fullName: 'Activity Owner Renamed', email: owner.email });
    }
    const [deleteEvent, minutesUpload, , v2Upload, shareEvent, downloadEvent, v1Upload, createdEvent] = items;
    expect(deleteEvent).toMatchObject({ action: 'delete', fileName: 'agenda.pdf', fileId: null });
    expect(deleteEvent.metadata).toMatchObject({ fileId, fileName: 'agenda.pdf', versionsRemoved: 3, shareLinksInvalidated: true });
    expect(minutesUpload).toMatchObject({ action: 'upload', fileName: 'minutes.pdf' });
    expect(v2Upload.metadata).toMatchObject({ fileName: 'agenda.pdf', versionNumber: 2, newVersion: true });
    expect(shareEvent.metadata).toMatchObject({ fileName: 'agenda.pdf', shareLinkId: share.data.share.id });
    expect(downloadEvent.metadata).toMatchObject({ fileName: 'agenda.pdf', versionNumber: 1 });
    expect(v1Upload.metadata).toMatchObject({ versionNumber: 1, newVersion: false });
    expect(createdEvent).toMatchObject({ action: 'workspace_created', fileName: null });

    // Filters return only matching action categories.
    const expectations: Record<string, string[]> = {
      uploads: ['upload', 'upload', 'upload'],
      downloads: ['download'],
      shares: ['share'],
      restores: ['restore'],
      deletes: ['delete'],
      workspace: ['workspace_created'],
    };
    for (const [filter, actions] of Object.entries(expectations)) {
      const filtered = await api(owner, `/api/tenants/${tenant.id}/activity?filter=${filter}`);
      expect(filtered.status, filter).toBe(200);
      expect(filtered.data.items.map((item: any) => item.action), filter).toEqual(actions);
    }
    expect((await api(owner, `/api/tenants/${tenant.id}/activity?filter=bogus`)).status).toBe(400);

    // Cursor pagination walks the whole feed without duplicates.
    const seen: string[] = [];
    let cursor: string | null = null;
    for (let page = 0; page < 6; page += 1) {
      const query = `/api/tenants/${tenant.id}/activity?limit=2${cursor ? `&cursor=${cursor}` : ''}`;
      const response = await api(owner, query);
      expect(response.status).toBe(200);
      seen.push(...response.data.items.map((item: any) => item.id));
      cursor = response.data.nextCursor;
      if (!cursor) break;
    }
    expect(seen).toEqual(items.map((item) => item.id));
    expect(new Set(seen).size).toBe(items.length);
    expect((await api(owner, `/api/tenants/${tenant.id}/activity?cursor=abc`)).status).toBe(400);
    expect((await api(owner, `/api/tenants/${tenant.id}/activity?limit=1000`)).status).toBe(400);

    // Activity is read-only through the API.
    const patch = await api(owner, `/api/tenants/${tenant.id}/activity`, { method: 'PATCH', body: { action: 'upload' } });
    expect([404, 405]).toContain(patch.status);
    const remove = await api(owner, `/api/tenants/${tenant.id}/activity`, { method: 'DELETE' });
    expect([404, 405]).toContain(remove.status);

    // Members can read the feed; outsiders cannot.
    const invite = await createInvite(owner, tenant.id);
    const member = await registerUser('Activity Member');
    await joinWithInvite(member, invite.data.code);
    const memberFeed = await api(member, `/api/tenants/${tenant.id}/activity`);
    expect(memberFeed.status).toBe(200);
    expect(memberFeed.data.items.map((item: any) => item.action)).toContain('member_joined');
    const outsider = await registerUser('Activity Outsider');
    expect((await api(outsider, `/api/tenants/${tenant.id}/activity`)).status).toBe(404);

    // Activities of tenant A never appear in tenant B's feed.
    const { owner: ownerB, tenant: tenantB } = await freshWorkspace();
    const feedB = await api(ownerB, `/api/tenants/${tenantB.id}/activity`);
    expect(feedB.data.items.map((item: any) => item.action)).toEqual(['workspace_created']);
    expect(feedB.text).not.toContain('agenda.pdf');
  });
});

describe('storage analytics (Bonus)', () => {
  it('returns real, zeroed analytics for a new workspace and validates the range', async () => {
    const { owner, tenant } = await freshWorkspace();
    for (const range of ['7d', '30d', 'all']) {
      const response = await api(owner, `/api/tenants/${tenant.id}/analytics?range=${range}`);
      expect(response.status, range).toBe(200);
      const analytics = response.data.analytics;
      expect(analytics.range).toBe(range);
      // A workspace created today has exactly one real data point (no invented history).
      expect(analytics.series).toHaveLength(1);
      expect(analytics.series[0]).toMatchObject({
        date: analytics.rangeEnd,
        usedBytes: 0,
        fileCount: 0,
        versionCount: 0,
        uploads: 0,
        downloads: 0,
        restores: 0,
        deletes: 0,
        shares: 0,
      });
      expect(analytics.summary).toMatchObject({
        usedBytes: 0,
        quotaBytes: 15 * MB,
        remainingBytes: 15 * MB,
        usagePercent: 0,
        fileCount: 0,
        versionCount: 0,
        objectCount: 0,
        activeShareLinks: 0,
        activity: { uploads: 0, downloads: 0, restores: 0, deletes: 0, shares: 0 },
      });
      expect(analytics.distribution).toEqual([
        { type: 'pdf', fileCount: 0, currentBytes: 0, storedBytes: 0, objectCount: 0 },
        { type: 'png', fileCount: 0, currentBytes: 0, storedBytes: 0, objectCount: 0 },
        { type: 'jpg', fileCount: 0, currentBytes: 0, storedBytes: 0, objectCount: 0 },
        { type: 'docx', fileCount: 0, currentBytes: 0, storedBytes: 0, objectCount: 0 },
      ]);
    }
    expect((await api(owner, `/api/tenants/${tenant.id}/analytics?range=1y`)).status).toBe(400);
    expect((await api(owner, `/api/tenants/${tenant.id}/analytics`)).status).toBe(200); // defaults to 7d

    const outsider = await registerUser('Analytics Outsider');
    expect((await api(outsider, `/api/tenants/${tenant.id}/analytics`)).status).toBe(404);
  });

  it('reflects real uploads, downloads, share links, versions and type distribution', async () => {
    const { owner, tenant } = await freshWorkspace();
    const pdfV1 = makeFile('pdf', 1000, 'analytics v1').bytes;
    const pdfV2 = makeFile('pdf', 1500, 'analytics v2').bytes;
    const png = makeFile('png', 2000, 'analytics png').bytes;

    const pdf = await uploadFile(owner, tenant.id, 'report.pdf', pdfV1, 'application/pdf');
    const fileId = pdf.data.file.id;
    expect((await uploadFile(owner, tenant.id, 'report.pdf', pdfV2, 'application/pdf')).status).toBe(201);
    expect((await uploadFile(owner, tenant.id, 'poster.png', png, 'image/png')).status).toBe(201);
    await downloadFile(owner, fileId);
    expect((await api(owner, `/api/files/${fileId}/share`, { method: 'POST' })).status).toBe(201);
    expect((await api(owner, `/api/files/${fileId}/restore`, { method: 'POST', body: { versionNumber: 1 } })).status).toBe(201);

    const response = await api(owner, `/api/tenants/${tenant.id}/analytics?range=7d`);
    expect(response.status).toBe(200);
    const analytics = response.data.analytics;
    expect(analytics.rangeStart).toBe(analytics.rangeEnd);
    expect(analytics.series).toHaveLength(1);
    const today = analytics.series[0];
    expect(today).toMatchObject({
      usedBytes: 4500,
      fileCount: 2,
      versionCount: 4, // report v1,v2,v3 + poster v1
      uploads: 3,
      downloads: 1,
      restores: 1,
      deletes: 0,
      shares: 1,
    });
    expect(analytics.summary).toMatchObject({
      usedBytes: 4500,
      remainingBytes: 15 * MB - 4500,
      fileCount: 2,
      versionCount: 4,
      objectCount: 3, // pdf v1 content (shared by v1 & v3), pdf v2 content, png
      activeShareLinks: 1,
      activity: { uploads: 3, downloads: 1, restores: 1, deletes: 0, shares: 1 },
    });
    const byType = Object.fromEntries(analytics.distribution.map((d: any) => [d.type, d]));
    expect(byType.pdf).toEqual({ type: 'pdf', fileCount: 1, currentBytes: 1000, storedBytes: 2500, objectCount: 2 });
    expect(byType.png).toEqual({ type: 'png', fileCount: 1, currentBytes: 2000, storedBytes: 2000, objectCount: 1 });
    expect(byType.jpg).toEqual({ type: 'jpg', fileCount: 0, currentBytes: 0, storedBytes: 0, objectCount: 0 });
    expect(byType.docx).toEqual({ type: 'docx', fileCount: 0, currentBytes: 0, storedBytes: 0, objectCount: 0 });

    // Deleting the PDF file updates usage, counts and distribution immediately.
    expect((await api(owner, `/api/files/${fileId}`, { method: 'DELETE' })).status).toBe(200);
    const after = (await api(owner, `/api/tenants/${tenant.id}/analytics?range=7d`)).data.analytics;
    expect(after.summary).toMatchObject({ usedBytes: 2000, fileCount: 1, versionCount: 1, objectCount: 1, activeShareLinks: 0 });
    expect(after.summary.activity).toMatchObject({ deletes: 1, uploads: 3, downloads: 1, shares: 1 });
    expect(after.series[0]).toMatchObject({ usedBytes: 2000, deletes: 1, fileCount: 1 });
    expect(after.distribution.find((d: any) => d.type === 'pdf').storedBytes).toBe(0);

    // Members can view analytics.
    const invite = await createInvite(owner, tenant.id);
    const member = await registerUser('Analytics Member');
    await joinWithInvite(member, invite.data.code);
    expect((await api(member, `/api/tenants/${tenant.id}/analytics?range=30d`)).status).toBe(200);
  });

  it('builds historical series from real snapshots and activity, carrying usage forward between changes', async () => {
    const { owner, tenant } = await freshWorkspace();
    const oneMb = makeFile('pdf', 1 * MB, 'history one').bytes;
    expect((await uploadFile(owner, tenant.id, 'day-one.pdf', oneMb, 'application/pdf')).status).toBe(201);

    // Rewrite timestamps so the workspace and its first upload appear 10 days old.
    // (created_at is otherwise immutable through tenants_protect_columns.)
    await db.query('alter table public.tenants disable trigger tenants_protect_columns');
    try {
      await db.query(`update public.tenants set created_at = now() - interval '10 days' where id = $1`, [tenant.id]);
    } finally {
      await db.query('alter table public.tenants enable trigger tenants_protect_columns');
    }
    await db.query(`update public.storage_usage_history set recorded_at = recorded_at - interval '10 days' where tenant_id = $1`, [tenant.id]);
    await db.query(`update public.activity_logs set created_at = created_at - interval '10 days' where tenant_id = $1`, [tenant.id]);

    // Today's upload creates a second real snapshot.
    const twoMb = makeFile('pdf', 2 * MB, 'history two').bytes;
    expect((await uploadFile(owner, tenant.id, 'day-ten.pdf', twoMb, 'application/pdf')).status).toBe(201);

    const week = (await api(owner, `/api/tenants/${tenant.id}/analytics?range=7d`)).data.analytics;
    expect(week.series).toHaveLength(7);
    expect(week.rangeEnd).toBe(new Date().toISOString().slice(0, 10));
    // Days 1..6 of the window carry the earlier 1 MB state forward (a real step function).
    expect(
      week.series.slice(0, 6).every((p: any) => p.usedBytes === 1 * MB && p.fileCount === 1 && p.versionCount === 1 && p.uploads === 0),
    ).toBe(true);
    expect(week.series[6]).toMatchObject({
      date: week.rangeEnd,
      usedBytes: 3 * MB,
      fileCount: 2,
      versionCount: 2,
      uploads: 1,
    });
    expect(week.series.reduce((sum: number, p: any) => sum + p.uploads, 0)).toBe(1);
    expect(week.summary.usedBytes).toBe(3 * MB);

    // Even for a wider range, the series starts at the workspace's creation date (10 days ago):
    // 11 real days, not 30 with invented data before the workspace existed.
    const month = (await api(owner, `/api/tenants/${tenant.id}/analytics?range=30d`)).data.analytics;
    expect(month.series).toHaveLength(11);
    expect(month.series[0].date).toBe(month.rangeStart);
    expect(month.series[0]).toMatchObject({ usedBytes: 1 * MB, uploads: 1, fileCount: 1 }); // created & first upload 10 days ago
    expect(month.series.slice(1, 10).every((p: any) => p.usedBytes === 1 * MB && p.uploads === 0)).toBe(true);
    expect(month.series[10]).toMatchObject({ date: month.rangeEnd, usedBytes: 3 * MB, uploads: 1 });
    expect(month.series.reduce((sum: number, p: any) => sum + p.uploads, 0)).toBe(2);

    const all = (await api(owner, `/api/tenants/${tenant.id}/analytics?range=all`)).data.analytics;
    expect(all.series).toHaveLength(11); // 10 days ago through today inclusive
    expect(all.series[0]).toMatchObject({ usedBytes: 1 * MB, uploads: 1 });
    expect(all.series[10]).toMatchObject({ usedBytes: 3 * MB, uploads: 1 });
    expect(all.series.reduce((sum: number, p: any) => sum + p.uploads, 0)).toBe(2);
  });
});

describe('profile via /api/me', () => {
  it('returns and updates the authenticated profile only', async () => {
    const user = await registerUser('Profile Person');
    const other = await registerUser('Other Profile');
    const me = await api(user, '/api/me');
    expect(me.status).toBe(200);
    expect(me.data.profile).toMatchObject({ id: user.userId, email: user.email, fullName: 'Profile Person' });

    const updated = await api(user, '/api/me', { method: 'PATCH', body: { fullName: 'Updated Person' } });
    expect(updated.status).toBe(200);
    expect(updated.data.profile.fullName).toBe('Updated Person');
    expect((await api(other, '/api/me')).data.profile.fullName).toBe('Other Profile');
    expect((await api(user, '/api/me', { method: 'PATCH', body: { fullName: '' } })).status).toBe(400);
  });
});
