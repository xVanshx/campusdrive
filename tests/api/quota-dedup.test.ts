import { afterAll, describe, expect, it } from 'vitest';
import {
  api,
  createWorkspace,
  createDbPool,
  downloadFile,
  fakeObjects,
  getUsage,
  listAllFiles,
  makeFile,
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
  const owner = await registerUser('Quota Owner');
  const tenant = await createWorkspace(owner, { name: 'Quota Club' });
  return { owner, tenant };
}

function tenantObjects<T extends { path: string }>(objects: T[], tenantId: string): T[] {
  return objects.filter((object) => object.path.startsWith(`tenants/${tenantId}/`));
}

describe('15 MB storage quota', () => {
  it('accepts uploads up to 15 MB and rejects the next one with exact numbers', async () => {
    const { owner, tenant } = await freshWorkspace();

    const ten = await uploadFile(owner, tenant.id, 'ten.pdf', makeFile('pdf', 10 * MB, 'ten').bytes, 'application/pdf');
    expect(ten.status, JSON.stringify(ten.json)).toBe(201);
    let usage = await getUsage(owner, tenant.id);
    expect(usage).toMatchObject({
      usedBytes: 10 * MB,
      quotaBytes: 15 * MB,
      remainingBytes: 5 * MB,
      fileCount: 1,
      versionCount: 1,
      objectCount: 1,
    });
    expect(usage.usagePercent).toBeCloseTo(66.67, 2);

    // 6 MB > 5 MB available → rejected with the exact numbers.
    const six = await uploadFile(owner, tenant.id, 'six.pdf', makeFile('pdf', 6 * MB, 'six').bytes, 'application/pdf');
    expect(six.status).toBe(413);
    expect(six.error.code).toBe('quota_exceeded');
    expect(six.error.message).toBe('Upload rejected. This file requires 6 MB, but only 5 MB is available.');
    expect(six.error.details).toMatchObject({
      requiredBytes: 6 * MB,
      availableBytes: 5 * MB,
      quotaBytes: 15 * MB,
      usedBytes: 10 * MB,
    });

    // Nothing was stored, logged or charged for the rejected upload.
    usage = await getUsage(owner, tenant.id);
    expect(usage.usedBytes).toBe(10 * MB);
    expect((await listAllFiles(owner, tenant.id)).map((f: any) => f.name)).toEqual(['ten.pdf']);
    expect(tenantObjects(await fakeObjects(), tenant.id)).toHaveLength(1);

    // Filling the remaining 5 MB works exactly.
    const five = await uploadFile(owner, tenant.id, 'five.pdf', makeFile('pdf', 5 * MB, 'five').bytes, 'application/pdf');
    expect(five.status, JSON.stringify(five.json)).toBe(201);
    usage = await getUsage(owner, tenant.id);
    expect(usage).toMatchObject({ usedBytes: 15 * MB, remainingBytes: 0, usagePercent: 100, fileCount: 2 });

    // Even a tiny extra file is rejected with the exact remaining space.
    const tinyBytes = makeFile('pdf', 700, 'tiny').bytes;
    const tiny = await uploadFile(owner, tenant.id, 'tiny.pdf', tinyBytes, 'application/pdf');
    expect(tiny.status).toBe(413);
    expect(tiny.error.code).toBe('quota_exceeded');
    expect(tiny.error.message).toBe(`Upload rejected. This file requires ${tinyBytes.length} B, but only 0 B is available.`);
    expect(tiny.error.details).toMatchObject({ requiredBytes: tinyBytes.length, availableBytes: 0, usedBytes: 15 * MB });

    // A single file larger than the whole workspace quota is also rejected.
    const { owner: owner2, tenant: tenant2 } = await freshWorkspace();
    const tooBig = await uploadFile(owner2, tenant2.id, 'huge.pdf', makeFile('pdf', 16 * MB, 'huge').bytes, 'application/pdf');
    expect(tooBig.status).toBe(413);
    expect(tooBig.error.message).toBe('Upload rejected. This file requires 16 MB, but only 15 MB is available.');
    expect(tooBig.error.details).toMatchObject({ requiredBytes: 16 * MB, availableBytes: 15 * MB, quotaBytes: 15 * MB });
    expect((await getUsage(owner2, tenant2.id)).usedBytes).toBe(0);
  });

  it('frees quota immediately when a file is deleted (owners only)', async () => {
    const { owner, tenant } = await freshWorkspace();
    const ten = await uploadFile(owner, tenant.id, 'big.pdf', makeFile('pdf', 10 * MB, 'big').bytes, 'application/pdf');
    expect(ten.status).toBe(201);
    const six = await uploadFile(owner, tenant.id, 'six.pdf', makeFile('pdf', 6 * MB, 'six').bytes, 'application/pdf');
    expect(six.status).toBe(413);

    // A member cannot delete (403) and therefore cannot free quota either.
    const invite = await api(owner, `/api/tenants/${tenant.id}/invites`, { method: 'POST', body: { maxUses: 1 } });
    const member = await registerUser('Quota Member');
    expect((await api(member, '/api/tenants/join', { method: 'POST', body: { code: invite.data.code } })).status).toBe(200);
    expect((await api(member, `/api/files/${ten.data.file.id}`, { method: 'DELETE' })).status).toBe(403);
    expect((await getUsage(owner, tenant.id)).usedBytes).toBe(10 * MB);

    const deleted = await api(owner, `/api/files/${ten.data.file.id}`, { method: 'DELETE' });
    expect(deleted.status).toBe(200);
    expect(deleted.data.freedBytes).toBe(10 * MB);
    expect(deleted.data.usage).toMatchObject({ usedBytes: 0, remainingBytes: 15 * MB, usagePercent: 0 });

    const retry = await uploadFile(owner, tenant.id, 'six.pdf', makeFile('pdf', 6 * MB, 'six').bytes, 'application/pdf');
    expect(retry.status, JSON.stringify(retry.json)).toBe(201);
    expect((await getUsage(owner, tenant.id)).usedBytes).toBe(6 * MB);
  });

  it('never exceeds the quota when uploads race concurrently', async () => {
    const { owner, tenant } = await freshWorkspace();
    const attempts = await Promise.all(
      [1, 2, 3, 4, 5].map((n) =>
        uploadFile(owner, tenant.id, `race-${n}.pdf`, makeFile('pdf', 4 * MB, `race ${n}`).bytes, 'application/pdf'),
      ),
    );
    const created = attempts.filter((r) => r.status === 201);
    const rejected = attempts.filter((r) => r.status === 413);
    expect(created).toHaveLength(3);
    expect(rejected).toHaveLength(2);
    for (const r of rejected) {
      expect(r.error.code).toBe('quota_exceeded');
      expect(r.error.message).toMatch(/^Upload rejected\. This file requires 4 MB, but only \d+(\.\d+)? (MB|KB|B) is available\.$/);
    }
    const usage = await getUsage(owner, tenant.id);
    expect(usage.usedBytes).toBe(12 * MB);
    expect(usage.usedBytes).toBeLessThanOrEqual(usage.quotaBytes);
    expect(usage.fileCount).toBe(3);
    expect(usage.objectCount).toBe(3);
    expect(tenantObjects(await fakeObjects(), tenant.id)).toHaveLength(3);
    expect(await listAllFiles(owner, tenant.id)).toHaveLength(3);
  });

  it('serialises concurrent uploads of the same filename into consecutive versions', async () => {
    const { owner, tenant } = await freshWorkspace();
    const payloads = [1, 2, 3].map((n) => makeFile('pdf', 1 * MB, `same-name ${n}`).bytes);
    const attempts = await Promise.all(
      payloads.map((bytes) => uploadFile(owner, tenant.id, 'race.pdf', bytes, 'application/pdf')),
    );
    expect(attempts.map((r) => r.status)).toEqual([201, 201, 201]);
    const fileIds = new Set(attempts.map((r) => r.data.file.id));
    expect(fileIds.size).toBe(1);
    const fileId = [...fileIds][0] as string;

    const detail = await api(owner, `/api/files/${fileId}`);
    expect(detail.status).toBe(200);
    expect(detail.data.versions.map((v: any) => v.versionNumber)).toEqual([3, 2, 1]);
    expect(detail.data.file).toMatchObject({ currentVersionNumber: 3, versionCount: 3 });
    expect((await getUsage(owner, tenant.id)).usedBytes).toBe(3 * MB);

    const current = await downloadFile(owner, fileId);
    expect(payloads.some((p) => Buffer.from(p).equals(current.bytes as Buffer))).toBe(true);
  });

  it('accounts for evicted versions when deciding whether a new version fits', async () => {
    const { owner, tenant } = await freshWorkspace();
    for (let n = 1; n <= 3; n += 1) {
      const response = await uploadFile(owner, tenant.id, 'deck.pdf', makeFile('pdf', 5 * MB, `deck v${n}`).bytes, 'application/pdf');
      expect(response.status).toBe(201);
    }
    expect((await getUsage(owner, tenant.id)).usedBytes).toBe(15 * MB);

    // v4 fits because v1 (5 MB) is evicted in the same transaction.
    const v4 = await uploadFile(owner, tenant.id, 'deck.pdf', makeFile('pdf', 5 * MB, 'deck v4').bytes, 'application/pdf');
    expect(v4.status, JSON.stringify(v4.json)).toBe(201);
    expect(v4.data).toMatchObject({ newVersion: true, evictedVersionNumber: 1 });
    expect(v4.data.usage).toMatchObject({ usedBytes: 15 * MB, versionCount: 3, objectCount: 3 });
    expect(tenantObjects(await fakeObjects(), tenant.id)).toHaveLength(3);

    // A brand-new 1 MB file does not fit (0 B free).
    const fresh = await uploadFile(owner, tenant.id, 'new.pdf', makeFile('pdf', 1 * MB, 'new file').bytes, 'application/pdf');
    expect(fresh.status).toBe(413);
    expect(fresh.error.message).toBe('Upload rejected. This file requires 1 MB, but only 0 B is available.');

    // A 6 MB v5 would evict v2 (5 MB) → 5 MB available, 6 MB required.
    const v5tooBig = await uploadFile(owner, tenant.id, 'deck.pdf', makeFile('pdf', 6 * MB, 'deck v5').bytes, 'application/pdf');
    expect(v5tooBig.status).toBe(413);
    expect(v5tooBig.error.message).toBe('Upload rejected. This file requires 6 MB, but only 5 MB is available.');
    expect(v5tooBig.error.details).toMatchObject({ availableBytes: 5 * MB, freedByVersionEvictionBytes: 5 * MB, usedBytes: 15 * MB });
    expect((await getUsage(owner, tenant.id)).usedBytes).toBe(15 * MB);

    // A 5 MB v5 fits exactly.
    const v5 = await uploadFile(owner, tenant.id, 'deck.pdf', makeFile('pdf', 5 * MB, 'deck v5').bytes, 'application/pdf');
    expect(v5.status, JSON.stringify(v5.json)).toBe(201);
    expect(v5.data.evictedVersionNumber).toBe(2);
    expect(v5.data.usage).toMatchObject({ usedBytes: 15 * MB, versionCount: 3 });

    // v6 repeats v5's content: dedup (no new object) + eviction of v3 → usage drops to 10 MB.
    const v5bytes = makeFile('pdf', 5 * MB, 'deck v5').bytes;
    const v6 = await uploadFile(owner, tenant.id, 'deck.pdf', v5bytes, 'application/pdf');
    expect(v6.status, JSON.stringify(v6.json)).toBe(201);
    expect(v6.data).toMatchObject({ deduplicated: true, newVersion: true, evictedVersionNumber: 3 });
    expect(v6.data.usage).toMatchObject({ usedBytes: 10 * MB, remainingBytes: 5 * MB, objectCount: 2, versionCount: 3 });
    expect(tenantObjects(await fakeObjects(), tenant.id)).toHaveLength(2);

    const versions = await api(owner, `/api/files/${v6.data.file.id}/versions`);
    expect(versions.data.versions.map((v: any) => v.versionNumber)).toEqual([6, 5, 4]);

    // And now a fresh 5 MB file fits again.
    const fits = await uploadFile(owner, tenant.id, 'final.pdf', makeFile('pdf', 5 * MB, 'final file').bytes, 'application/pdf');
    expect(fits.status, JSON.stringify(fits.json)).toBe(201);
    expect((await getUsage(owner, tenant.id)).usedBytes).toBe(15 * MB);
  });
});

describe('content deduplication (Bonus)', () => {
  it('stores identical content once per tenant and counts it once toward the quota', async () => {
    const { owner, tenant } = await freshWorkspace();
    const contentA = makeFile('pdf', 8 * MB, 'dedup content A').bytes;

    const first = await uploadFile(owner, tenant.id, 'first.pdf', contentA, 'application/pdf');
    const second = await uploadFile(owner, tenant.id, 'second.pdf', contentA, 'application/pdf');
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(first.data.deduplicated).toBe(false);
    expect(second.data.deduplicated).toBe(true);
    expect(second.data.file.sha256).toBe(first.data.file.sha256);

    let usage = await getUsage(owner, tenant.id);
    expect(usage).toMatchObject({ usedBytes: 8 * MB, objectCount: 1, fileCount: 2, versionCount: 2 });
    expect(tenantObjects(await fakeObjects(), tenant.id)).toHaveLength(1);
    expect(tenantObjects(await fakeObjects(), tenant.id)[0].sha256).toBe(first.data.file.sha256);

    // A different 6 MB file fits (8 + 6 = 14 MB), proving dedup was real.
    const contentB = makeFile('pdf', 6 * MB, 'different content B').bytes;
    const third = await uploadFile(owner, tenant.id, 'third.pdf', contentB, 'application/pdf');
    expect(third.status).toBe(201);
    expect(third.data.deduplicated).toBe(false);
    usage = await getUsage(owner, tenant.id);
    expect(usage).toMatchObject({ usedBytes: 14 * MB, objectCount: 2, fileCount: 3 });

    // Only 1 MB remains: a 2 MB file with new content is rejected...
    const tooBig = await uploadFile(owner, tenant.id, 'fourth.pdf', makeFile('pdf', 2 * MB, 'new content C').bytes, 'application/pdf');
    expect(tooBig.status).toBe(413);
    expect(tooBig.error.message).toBe('Upload rejected. This file requires 2 MB, but only 1 MB is available.');

    // ...but another copy of the identical 8 MB content still succeeds at zero cost.
    const fourth = await uploadFile(owner, tenant.id, 'fourth.pdf', contentA, 'application/pdf');
    expect(fourth.status, JSON.stringify(fourth.json)).toBe(201);
    expect(fourth.data.deduplicated).toBe(true);
    usage = await getUsage(owner, tenant.id);
    expect(usage).toMatchObject({ usedBytes: 14 * MB, objectCount: 2, fileCount: 4, versionCount: 4 });

    // Database reference count for the shared object is 3 (first, second, fourth).
    const countRows = await db.query(
      `select so.ref_count, so.size_bytes::text as size_bytes
         from public.storage_objects so
        where so.tenant_id = $1 and so.sha256 = $2`,
      [tenant.id, first.data.file.sha256],
    );
    expect(countRows.rows[0]).toEqual({ ref_count: 3, size_bytes: String(8 * MB) });

    // Deleting one reference keeps the object and the other files downloadable.
    expect((await api(owner, `/api/files/${first.data.file.id}`, { method: 'DELETE' })).status).toBe(200);
    expect((await getUsage(owner, tenant.id)).usedBytes).toBe(14 * MB);
    const stillThere = await downloadFile(owner, second.data.file.id);
    expect(stillThere.bytes?.equals(Buffer.from(contentA))).toBe(true);
    expect(tenantObjects(await fakeObjects(), tenant.id)).toHaveLength(2);

    // Deleting the remaining references to content A eventually removes the object.
    expect((await api(owner, `/api/files/${second.data.file.id}`, { method: 'DELETE' })).status).toBe(200);
    expect((await getUsage(owner, tenant.id)).usedBytes).toBe(14 * MB);
    expect(tenantObjects(await fakeObjects(), tenant.id)).toHaveLength(2);
    expect((await downloadFile(owner, fourth.data.file.id)).bytes?.equals(Buffer.from(contentA))).toBe(true);

    const afterLast = await api(owner, `/api/files/${fourth.data.file.id}`, { method: 'DELETE' });
    expect(afterLast.status).toBe(200);
    expect(afterLast.data.usage).toMatchObject({ usedBytes: 6 * MB, objectCount: 1, fileCount: 1, versionCount: 1 });
    const remainingObjects = tenantObjects(await fakeObjects(), tenant.id);
    expect(remainingObjects).toHaveLength(1);
    expect(remainingObjects[0].sha256).toBe(third.data.file.sha256);
  });

  it('never shares physical objects or metadata across tenants', async () => {
    const ownerA = await registerUser('Dedup Owner A');
    const ownerB = await registerUser('Dedup Owner B');
    const tenantA = await createWorkspace(ownerA, { name: 'Tenant A' });
    const tenantB = await createWorkspace(ownerB, { name: 'Tenant B' });
    const content = makeFile('pdf', 1 * MB, 'shared content across tenants').bytes;

    const a = await uploadFile(ownerA, tenantA.id, 'common-name.pdf', content, 'application/pdf');
    const b = await uploadFile(ownerB, tenantB.id, 'common-name.pdf', content, 'application/pdf');
    expect(a.status).toBe(201);
    expect(b.status).toBe(201);
    expect(a.data.deduplicated).toBe(false);
    expect(b.data.deduplicated).toBe(false); // never deduplicated across tenants
    expect(a.data.file.id).not.toBe(b.data.file.id);
    expect(a.data.file.tenantId).toBe(tenantA.id);
    expect(b.data.file.tenantId).toBe(tenantB.id);

    // Each tenant is charged the full size; two separate physical objects exist.
    expect((await getUsage(ownerA, tenantA.id)).usedBytes).toBe(1 * MB);
    expect((await getUsage(ownerB, tenantB.id)).usedBytes).toBe(1 * MB);
    expect(tenantObjects(await fakeObjects(), tenantA.id)).toHaveLength(1);
    expect(tenantObjects(await fakeObjects(), tenantB.id)).toHaveLength(1);
    expect(tenantObjects(await fakeObjects(), tenantA.id)[0].path).not.toBe(tenantObjects(await fakeObjects(), tenantB.id)[0].path);

    // Deleting tenant A's file must not affect tenant B's identical file.
    expect((await api(ownerA, `/api/files/${a.data.file.id}`, { method: 'DELETE' })).status).toBe(200);
    expect((await getUsage(ownerA, tenantA.id)).usedBytes).toBe(0);
    const bDownload = await downloadFile(ownerB, b.data.file.id);
    expect(bDownload.finalStatus).toBe(200);
    expect(bDownload.bytes?.equals(Buffer.from(content))).toBe(true);
    expect((await getUsage(ownerB, tenantB.id)).usedBytes).toBe(1 * MB);
  });
});

// Keep the Session type import meaningful for helper signatures in this file.
export type _Session = Session;
