import { expect, test } from '@playwright/test';
import {
  addSession,
  apiRegister,
  createWorkspace,
  filePayload,
  type ApiSession,
} from './helpers';

let owner: ApiSession;
let tenantId: string;

test.describe.configure({ mode: 'serial' });

test.describe('owner journey through the file manager', () => {
  test.beforeAll(async () => {
    owner = await apiRegister('Owner User');
    const tenant = await createWorkspace(owner, 'Robotics Club', 'club');
    tenantId = tenant.id;
  });

  test('uploads files, searches, previews, versions, restores, shares, deletes and reviews analytics', async ({ context, page }) => {
    await addSession(context, owner);
    await page.goto(`/app/files?w=${tenantId}`);

    // Empty state
    await expect(page.getByRole('heading', { name: 'Your workspace is ready for its first file' })).toBeVisible();

    // ---- Upload four files through the dialog ----
    await page.click('[data-testid="empty-upload"]');
    await expect(page.locator('[data-testid="upload-input"]')).toBeAttached();
    await page.setInputFiles('[data-testid="upload-input"]', [
      filePayload('pdf', 'report.pdf', 42 * 1024, 'Robotics Club Weekly Report', 3),
      filePayload('png', 'poster.png', 28_000, 'poster'),
      filePayload('jpg', 'photo.jpg', 36_000, 'photo'),
      filePayload('docx', 'handbook.docx', 64_000, 'handbook'),
    ]);
    await expect(page.locator('[data-testid="upload-close"]')).toHaveText('Done', { timeout: 30_000 });
    await expect(page.getByText('Uploaded to private cloud storage')).toHaveCount(4);
    await page.click('[data-testid="upload-close"]');
    await expect(page.locator('[data-testid="file-card"]')).toHaveCount(4);
    await expect(page.locator('[data-testid="file-card"]', { hasText: 'report.pdf' })).toContainText('42 KB');
    await expect(page.getByText(/4 files · .* of 15 MB used in Robotics Club/)).toBeVisible();

    // ---- Search (debounced) + empty search state + clear filters ----
    await page.fill('[data-testid="file-search"]', 'report');
    await expect(page.locator('[data-testid="file-card"]')).toHaveCount(1);
    await expect(page.locator('[data-testid="file-card"]')).toContainText('report.pdf');
    await page.fill('[data-testid="file-search"]', 'zzzz');
    await expect(page.getByRole('heading', { name: 'No files match your filters' })).toBeVisible();
    await page.getByRole('button', { name: 'Clear filters' }).click();
    await expect(page.locator('[data-testid="file-search"]')).toHaveValue('');
    await expect(page.locator('[data-testid="file-card"]')).toHaveCount(4);

    // ---- Type filter + list view + sorting ----
    await page.selectOption('[data-testid="type-filter"]', 'pdf');
    await expect(page.locator('[data-testid="file-card"]')).toHaveCount(1);
    await expect(page.locator('[data-testid="file-card"]')).toContainText('report.pdf');
    await page.selectOption('[data-testid="type-filter"]', 'all');
    await expect(page.locator('[data-testid="file-card"]')).toHaveCount(4);

    await page.getByRole('button', { name: 'List view' }).click();
    await expect(page.locator('[data-testid="file-list"] table')).toBeVisible();
    await expect(page.locator('[data-testid="file-row"]')).toHaveCount(4);
    await page.selectOption('[data-testid="sort-select"]', 'size:desc');
    await expect(page.locator('[data-testid="file-row"]').first()).toContainText('handbook.docx');
    await page.selectOption('[data-testid="sort-select"]', 'date:desc');
    await page.getByRole('button', { name: 'Grid view' }).click();
    await expect(page.locator('[data-testid="file-grid"]')).toBeVisible();

    // ---- Preview: PDF ----
    await page.locator('button[aria-label="Preview report.pdf"]').first().click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: 'report.pdf' })).toBeVisible();
    await expect(page.locator('[data-testid="pdf-viewer"]')).toBeVisible();
    await expect(page.locator('[data-testid="pdf-page-indicator"]')).toHaveText('Page 1 of 3');
    await expect(page.locator('[data-testid="pdf-prev"]')).toBeDisabled();
    // The PDF.js canvas renders the page from the short-lived signed Storage URL.
    const firstPage = await page.locator('[data-testid="pdf-canvas"]').boundingBox();
    expect(firstPage?.width ?? 0).toBeGreaterThan(300);
    expect(firstPage?.height ?? 0).toBeGreaterThan(300);
    // Page navigation works.
    await page.click('[data-testid="pdf-next"]');
    await expect(page.locator('[data-testid="pdf-page-indicator"]')).toHaveText('Page 2 of 3');
    await expect(page.locator('[data-testid="pdf-prev"]')).toBeEnabled();
    await page.click('[data-testid="pdf-next"]');
    await expect(page.locator('[data-testid="pdf-page-indicator"]')).toHaveText('Page 3 of 3');
    await expect(page.locator('[data-testid="pdf-next"]')).toBeDisabled();
    await page.click('[data-testid="pdf-prev"]');
    await expect(page.locator('[data-testid="pdf-page-indicator"]')).toHaveText('Page 2 of 3');
    // Fit page shrinks the canvas to the viewer height; fit width restores it.
    await page.click('[data-testid="pdf-fit-page"]');
    await expect(page.locator('[data-testid="pdf-fit-page"]')).toHaveAttribute('aria-pressed', 'true');
    const fitPageBox = await page.locator('[data-testid="pdf-canvas"]').boundingBox();
    expect(fitPageBox?.height ?? 0).toBeLessThan(firstPage?.height ?? 0);
    await page.click('[data-testid="pdf-fit-width"]');
    await expect(page.locator('[data-testid="pdf-fit-width"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(dialog.getByRole('link', { name: 'Open PDF in a new tab' }).first()).toHaveAttribute('href', /\/storage\/v1\/object\/sign\//);
    await expect(page.locator('[data-testid="preview-download"]')).toBeEnabled();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();

    // ---- Preview: image with zoom ----
    await page.locator('button[aria-label="Preview poster.png"]').first().click();
    await expect(page.locator('[data-testid="image-preview"]')).toBeVisible();
    await expect(page.locator('[data-testid="zoom-level"]')).toHaveText('100%');
    await page.getByRole('button', { name: 'Zoom in' }).click();
    await page.getByRole('button', { name: 'Zoom in' }).click();
    await expect(page.locator('[data-testid="zoom-level"]')).toHaveText('150%');
    await page.getByRole('button', { name: 'Fit' }).click();
    await expect(page.locator('[data-testid="zoom-level"]')).toHaveText('100%');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();

    // ---- Preview: DOCX info view ----
    await page.locator('button[aria-label="Preview handbook.docx"]').first().click();
    await expect(page.getByText('Word documents open in Word or Google Docs')).toBeVisible();
    await expect(page.locator('[data-testid="docx-download"]')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();

    // ---- Version history before adding a version ----
    await page.click('[data-testid="file-menu-report.pdf"]');
    await page.getByRole('menuitem', { name: 'Version history' }).click();
    await expect(page.locator('[data-testid="version-list"]')).toContainText('Version 1');
    await expect(page.locator('[data-testid="version-list"]')).toContainText('Current');
    await expect(page.locator('[data-testid="version-list"] [data-testid^="restore-"]')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();

    // ---- Upload a new version + a >3.5 MB file (direct-to-storage flow) ----
    await page.click('[data-testid="open-upload"]');
    await page.setInputFiles('[data-testid="upload-input"]', [
      filePayload('pdf', 'report.pdf', 58_000, 'weekly report v2'),
      filePayload('pdf', 'big-brochure.pdf', 4 * 1024 * 1024 + 2048, 'big brochure'),
    ]);
    await expect(page.locator('[data-testid="upload-close"]')).toHaveText('Done', { timeout: 60_000 });
    await expect(page.locator('[data-testid="upload-queue"]')).toContainText('Saved as version 2');
    await expect(page.locator('[data-testid="upload-queue"]')).toContainText('Uploaded to private cloud storage');
    await page.click('[data-testid="upload-close"]');
    await expect(page.locator('[data-testid="file-card"]')).toHaveCount(5);
    await expect(page.locator('[data-testid="file-card"]', { hasText: 'report.pdf' })).toContainText('v2 · 2 versions');
    await expect(page.locator('[data-testid="file-card"]', { hasText: 'big-brochure.pdf' })).toBeVisible();
    // 42 KB + 28 KB + 36 KB + 64 KB + 58 KB + ~4 MB ≈ 4.2 MB of 15 MB
    await expect(page.getByText(/5 files · 4\.\d+ MB of 15 MB used/)).toBeVisible();

    // ---- Restore v1 through the confirmation dialog ----
    await page.click('[data-testid="file-menu-report.pdf"]');
    await page.getByRole('menuitem', { name: 'Version history' }).click();
    await expect(page.locator('[data-testid="version-list"]')).toContainText('Version 2');
    await page.click('[data-testid="restore-v1"]');
    await expect(page.getByRole('alertdialog')).toContainText('Restore version 1?');
    await page.click('[data-testid="confirm-action"]');
    await expect(page.getByText('Version 1 restored as version 3')).toBeVisible();
    await expect(page.locator('[data-testid="version-list"]')).toContainText('Version 3');
    await expect(page.locator('[data-testid="version-list"]')).toContainText('Restored from v1');
    await expect(page.locator('[data-testid="version-list"]')).toContainText('Version 3');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(page.locator('[data-testid="file-card"]', { hasText: 'report.pdf' })).toContainText('v3 · 3 versions');

    // ---- Share link dialog, copy and countdown ----
    await page.click('[data-testid="file-menu-report.pdf"]');
    await page.getByRole('menuitem', { name: 'Share link' }).click();
    await expect(page.getByRole('dialog')).toContainText('Expires in exactly 10 minutes.');
    await page.click('[data-testid="create-share-link"]');
    const shareUrl = await page.inputValue('[data-testid="share-url"]');
    expect(shareUrl).toMatch(/\/s\/[A-Za-z0-9_-]{43}$/);
    await expect(page.locator('[data-testid="share-countdown"]')).toHaveText(/^(10:00|9:5\d)$/);
    await page.click('[data-testid="copy-share-link"]');
    await expect(page.getByRole('button', { name: 'Copied' })).toBeVisible();
    await page.click('[data-testid="share-done"]');
    await expect(page.getByRole('dialog')).toBeHidden();

    // ---- Shared Links page: cached copy + revoke ----
    await page.getByRole('link', { name: 'Shared Links' }).click();
    await expect(page.locator('[data-testid="share-row"]')).toHaveCount(1);
    const row = page.locator('[data-testid="share-row"]').first();
    await expect(row).toContainText('report.pdf');
    await expect(row).toContainText('Active');
    await expect(row.locator('[data-testid="copy-link"]')).toBeVisible();
    await row.locator('[data-testid="revoke-link"]').click();
    await expect(page.getByRole('alertdialog')).toContainText('Revoke this share link?');
    await page.click('[data-testid="confirm-action"]');
    await expect(page.getByText('Revoked the link for report.pdf')).toBeVisible();
    await expect(page.locator('[data-testid="share-row"]').first()).toContainText('Revoked');
    await expect(page.locator('[data-testid="share-row"]').first().locator('[data-testid="copy-link"]')).toHaveCount(0);
    // The revoked link no longer serves the file.
    const revokedResponse = await page.request.get(shareUrl, { maxRedirects: 0 });
    expect(revokedResponse.status()).toBe(410);
    expect(await revokedResponse.text()).toContain('This link was revoked');

    // ---- Delete a file (owner only) ----
    await page.getByRole('link', { name: 'All Files' }).click();
    await expect(page.locator('[data-testid="file-card"]')).toHaveCount(5);
    await page.click('[data-testid="file-menu-big-brochure.pdf"]');
    await page.getByRole('menuitem', { name: 'Delete file' }).click();
    await expect(page.getByRole('alertdialog')).toContainText('Delete big-brochure.pdf?');
    await page.click('[data-testid="confirm-action"]');
    await expect(page.getByText('Deleted big-brochure.pdf')).toBeVisible();
    await expect(page.locator('[data-testid="file-card"]')).toHaveCount(4);
    await expect(page.locator('[data-testid="file-card"]', { hasText: 'big-brochure.pdf' })).toHaveCount(0);
    await expect(page.getByText(/4 files · \d+(\.\d+)? KB of 15 MB used/)).toBeVisible();

    // ---- Recent page (list, no filters) ----
    await page.getByRole('link', { name: 'Recent' }).click();
    await expect(page.locator('[data-testid="file-list"]')).toBeVisible();
    await expect(page.locator('[data-testid="file-list"]')).toContainText('report.pdf');
    await expect(page.locator('[data-testid="file-search"]')).toHaveCount(0);

    // ---- Activity feed with filters ----
    await page.getByRole('link', { name: 'Activity' }).click();
    const activity = page.locator('[data-testid="activity-list"]').first();
    await expect(activity).toContainText('deleted big-brochure.pdf');
    await expect(activity).toContainText('restored v1 of report.pdf as v3');
    await expect(activity).toContainText('created a 10-minute share link for report.pdf');
    await page.getByRole('button', { name: 'Uploads', exact: true }).click();
    await expect(page.locator('[data-testid="activity-list"]').first()).toContainText('uploaded report.pdf');
    await expect(page.getByText('deleted big-brochure.pdf')).toHaveCount(0);
    await page.getByRole('button', { name: 'Team & workspace' }).click();
    await expect(page.locator('[data-testid="activity-list"]').first()).toContainText('created this workspace');

    // ---- Analytics with real numbers ----
    await page.getByRole('link', { name: 'Analytics' }).click();
    await expect(page.getByText('Storage consumption over time')).toBeVisible();
    await expect(page.getByText('Storage by file type')).toBeVisible();
    await expect(page.getByText('PDF Document').first()).toBeVisible();
    await expect(page.getByText('How your quota adds up')).toBeVisible();
    await page.getByRole('tab', { name: '30 days' }).click();
    await expect(page.getByRole('tab', { name: '30 days' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByText('Files & versions')).toBeVisible();

    // ---- Members: invite code generation + revoke ----
    await page.getByRole('link', { name: 'Members' }).click();
    await expect(page.locator('[data-testid="member-list"]')).toContainText('Owner User');
    await page.click('[data-testid="open-invite"]');
    await page.selectOption('#invite-uses', '3');
    await page.click('[data-testid="generate-invite"]');
    const code = (await page.textContent('[data-testid="generated-invite-code"]'))?.trim() ?? '';
    expect(code).toMatch(/^[A-Z2-9]{4}(-[A-Z2-9]{4}){3}$/);
    await page.click('[data-testid="copy-invite-code"]');
    await page.click('[data-testid="invite-done"]');
    await expect(page.locator('[data-testid="invite-list"]')).toContainText('Active');
    await expect(page.locator('[data-testid="invite-list"]')).toContainText('0 of 3 uses');
    await page.locator('[data-testid="revoke-invite"]').first().click();
    await expect(page.getByRole('alertdialog')).toContainText('Revoke this invite code?');
    await page.click('[data-testid="confirm-action"]');
    await expect(page.getByText('Invite code revoked')).toBeVisible();
    await expect(page.locator('[data-testid="invite-list"]')).toContainText('Revoked');

    // ---- Settings: rename workspace, storage, profile, sign out ----
    await page.getByRole('link', { name: 'Settings' }).click();
    await expect(page.locator('#workspace-settings-name')).toBeEnabled();
    await page.fill('#workspace-settings-name', 'Robotics & AI Club');
    await page.click('[data-testid="save-workspace"]');
    await expect(page.getByText('Workspace settings updated')).toBeVisible();
    await expect(page.locator('aside').first()).toContainText('Robotics & AI Club');

    await page.getByRole('tab', { name: 'Storage' }).click();
    await expect(page.getByText('How storage is counted')).toBeVisible();
    await expect(page.getByText('15 MB per workspace, always')).toBeVisible();
    await expect(page.getByText(/Object count can be lower than version count/)).toBeVisible();

    await page.getByRole('tab', { name: 'Profile' }).click();
    await page.fill('#profile-name', 'Vansh Saxena');
    await page.click('[data-testid="save-profile"]');
    await expect(page.getByText('Profile updated')).toBeVisible();

    await page.click('[data-testid="settings-sign-out"]');
    await page.waitForURL('**/login');
  });
});
