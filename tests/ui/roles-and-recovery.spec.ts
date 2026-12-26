import { expect, test } from '@playwright/test';
import {
  addSession,
  apiRegister,
  createInvite,
  createWorkspace,
  fetchRecoveryLink,
  joinWorkspace,
  uploadViaApi,
  type ApiSession,
} from './helpers';

test.describe.configure({ mode: 'serial' });

test.describe('roles, tenant isolation, recovery and responsive layouts', () => {
  let ownerA: ApiSession;
  let ownerB: ApiSession;
  let memberA: ApiSession;
  let tenantA: string;
  let tenantB: string;
  let inviteA: { code: string; invite: { id: string } };
  let fileAId: string;

  test.beforeAll(async () => {
    ownerA = await apiRegister('Alpha Owner');
    ownerB = await apiRegister('Beta Owner');
    memberA = await apiRegister('Alpha Member');
    tenantA = (await createWorkspace(ownerA, 'Alpha Club')).id;
    tenantB = (await createWorkspace(ownerB, 'Beta Club')).id;
    inviteA = await createInvite(ownerA, tenantA, 2);
    await joinWorkspace(memberA, inviteA.code);
    fileAId = (await uploadViaApi(ownerA, tenantA, 'alpha-secret.pdf', 'pdf', 1500, 'alpha secret')).file.id;
    await uploadViaApi(ownerB, tenantB, 'beta-public.pdf', 'pdf', 1500, 'beta public');
  });

  test('members get member capabilities but never owner controls, and tampered workspace URLs fall back safely', async ({ context, page }) => {
    await addSession(context, memberA);

    await page.goto(`/app?w=${tenantA}`);
    await expect(page.getByRole('heading', { name: /Good (morning|afternoon|evening), Alpha/ })).toBeVisible();
    await expect(page.getByText('Recent uploads')).toBeVisible();
    await expect(page.getByText('alpha-secret.pdf').first()).toBeVisible();
    // The overview does not offer owner-only quick actions to members.
    await expect(page.getByRole('button', { name: 'Invite member' })).toHaveCount(0);

    // File menu: no delete, but preview/download/versions/share are available.
    await page.goto(`/app/files?w=${tenantA}`);
    await expect(page.locator('[data-testid="file-card"]')).toHaveCount(1);
    await page.click('[data-testid="file-menu-alpha-secret.pdf"]');
    const menu = page.getByRole('menu');
    await expect(menu.getByRole('menuitem', { name: 'Preview' })).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: 'Download' })).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: 'Version history' })).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: 'Share link' })).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: 'Delete file' })).toHaveCount(0);

    // Members can create share links from the UI.
    await menu.getByRole('menuitem', { name: 'Share link' }).click();
    await page.click('[data-testid="create-share-link"]');
    const shareUrl = await page.inputValue('[data-testid="share-url"]');
    expect(shareUrl).toMatch(/\/s\/[A-Za-z0-9_-]{43}$/);
    await page.click('[data-testid="share-done"]');

    // Asking for another tenant's workspace id never shows that tenant's data:
    // the provider normalises the URL to a workspace the member belongs to.
    await page.goto(`/app/files?w=${tenantB}`);
    await expect(page).toHaveURL(new RegExp(`w=${tenantA}`));
    await expect(page.locator('[data-testid="file-card"]')).toHaveCount(1);
    await expect(page.locator('[data-testid="file-card"]')).toContainText('alpha-secret.pdf');
    await expect(page.getByText('beta-public.pdf')).toHaveCount(0);

    // Members page: no invite management, no remove buttons; own row offers Leave.
    await page.goto(`/app/members?w=${tenantA}`);
    await expect(page.locator('[data-testid="member-list"]')).toContainText('Alpha Owner');
    await expect(page.locator('[data-testid="member-list"]')).toContainText('Alpha Member');
    await expect(page.getByRole('button', { name: 'Invite member' })).toHaveCount(0);
    await expect(page.locator('[data-testid="open-invite"]')).toHaveCount(0);
    await expect(page.getByText('Invite codes are managed by owners')).toBeVisible();
    await expect(page.locator('[data-testid="remove-member"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="leave-workspace"]')).toBeVisible();
    await expect(page.getByText(/Invite code$/)).toHaveCount(0);

    // Settings: workspace fields are read-only for members and no Save button exists.
    await page.goto(`/app/settings?w=${tenantA}`);
    await expect(page.locator('#workspace-settings-name')).toBeDisabled();
    await expect(page.locator('#workspace-settings-type')).toBeDisabled();
    await expect(page.getByText(/managed by owners/)).toBeVisible();
    await expect(page.locator('[data-testid="save-workspace"]')).toHaveCount(0);
  });

  test('another tenant owner is confined to their own workspace even with tampered URLs and deep links', async ({ context, page }) => {
    await addSession(context, ownerB);

    await page.goto(`/app?w=${tenantA}`);
    await expect(page).toHaveURL(new RegExp(`w=${tenantB}`));
    await expect(page.getByText('Recent uploads')).toBeVisible();
    await expect(page.getByText('beta-public.pdf').first()).toBeVisible();
    await expect(page.getByText('alpha-secret.pdf')).toHaveCount(0);

    await page.goto(`/app/files?w=${tenantA}`);
    await expect(page).toHaveURL(new RegExp(`w=${tenantB}`));
    await expect(page.locator('[data-testid="file-card"]')).toHaveCount(1);
    await expect(page.locator('[data-testid="file-card"]')).toContainText('beta-public.pdf');
    await expect(page.getByText('alpha-secret.pdf')).toHaveCount(0);

    // A deep link to tenant A's file id cannot be previewed by tenant B: the API answers 404.
    await page.goto(`/app/files?w=${tenantB}&preview=${fileAId}`);
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('Preview unavailable', { timeout: 15_000 });
    await expect(dialog).toContainText('File not found.');
    await expect(dialog).not.toContainText('alpha-secret.pdf');
    await page.keyboard.press('Escape');

    await page.goto(`/app/members?w=${tenantA}`);
    await expect(page).toHaveURL(new RegExp(`w=${tenantB}`));
    await expect(page.locator('[data-testid="member-list"]')).toContainText('Beta Owner');
    await expect(page.locator('[data-testid="member-list"]')).not.toContainText('Alpha Owner');
    await expect(page.getByText(inviteA.code)).toHaveCount(0);
  });

  test('a new user joins with an invite code from onboarding and lands in the shared workspace', async ({ page }) => {
    await page.goto('/register');
    await page.fill('#fullName', 'New Joiner');
    await page.fill('#email', `ui.join.${Date.now()}@example.com`);
    await page.fill('#password', 'JoinPass#2026');
    await page.fill('#confirmPassword', 'JoinPass#2026');
    await page.click('[data-testid="register-submit"]');
    await page.waitForURL('**/onboarding');

    await page.getByRole('tab', { name: /Join with a code/ }).click();
    // Typing a lower-case code is formatted into XXXX-XXXX-XXXX-XXXX as you type.
    await page.locator('#invite-code').pressSequentially(inviteA.code.toLowerCase());
    await expect(page.locator('#invite-code')).toHaveValue(inviteA.code);

    // Unknown code while the format is valid shows the API error message.
    await page.locator('#invite-code').fill('AAAA-BBBB-CCCC-DDDD');
    await page.click('[data-testid="join-workspace-submit"]');
    await expect(page.getByText('That invite code is not valid.')).toBeVisible();

    await page.locator('#invite-code').fill(inviteA.code);
    await page.click('[data-testid="join-workspace-submit"]');
    await page.waitForURL(new RegExp(`/app\\?w=${tenantA}`));
    await expect(page.getByText('Recent uploads')).toBeVisible();
    await expect(page.getByText('alpha-secret.pdf').first()).toBeVisible();
    await expect(page.locator('aside').first()).toContainText('Alpha Club');

    await page.getByRole('link', { name: 'Members' }).click();
    await expect(page.locator('[data-testid="member-list"]')).toContainText('New Joiner');
    await expect(page.locator('[data-testid="member-list"]')).toContainText('Alpha Owner');

    // The single remaining use was consumed: another account can't reuse the code.
    const late = await apiRegister('Too Late');
    const attempt = await fetch(`${process.env.TEST_BASE_URL}/api/tenants/join`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: [...late.jar.entries()].map(([name, value]) => `${name}=${value}`).join('; '),
      },
      body: JSON.stringify({ code: inviteA.code }),
    });
    expect(attempt.status).toBe(410);
  });

  test('resets a password via the emailed recovery link and signs in with the new password', async ({ page }) => {
    const email = ownerB.email;
    await page.goto('/forgot-password');
    await page.fill('#email', email);
    await page.click('button[type="submit"]');
    await expect(page.getByRole('heading', { name: 'Check your inbox' })).toBeVisible();
    await expect(page.getByText(email)).toBeVisible();

    // Follow the real recovery link from the (emulated) Supabase email.
    const link = await fetchRecoveryLink(email);
    await page.goto(link);
    await page.waitForURL('**/reset-password');
    await expect(page.getByRole('heading', { name: 'Choose a new password' })).toBeVisible();

    const newPassword = 'BrandNewPass#2026';
    await page.fill('#password', newPassword);
    await page.fill('#confirmPassword', newPassword);
    await page.click('button[type="submit"]');
    await page.waitForURL(/\/app(\?.*)?$/);
    await expect(page.getByRole('heading', { name: /Good (morning|afternoon|evening), Beta/ })).toBeVisible();

    // Sign out and verify the old password no longer works while the new one does.
    await page.click('[data-testid="account-menu"]');
    await page.getByRole('menuitem', { name: 'Sign out' }).click();
    await page.waitForURL('**/login');
    await page.fill('#email', email);
    await page.fill('#password', ownerB.password);
    await page.click('[data-testid="login-submit"]');
    await expect(page.getByText('Incorrect email or password.')).toBeVisible();
    await page.fill('#password', newPassword);
    await page.click('[data-testid="login-submit"]');
    await page.waitForURL(/\/app(\?.*)?$/);
    await expect(page.getByRole('heading', { name: /Good (morning|afternoon|evening), Beta/ })).toBeVisible();

    // Unknown routes show the branded 404 page.
    await page.goto('/definitely-not-a-real-page');
    await expect(page.getByRole('heading', { name: "This page doesn't exist" })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Back to home' })).toBeVisible();
  });

  test('stays usable on a phone-sized viewport: drawer navigation, file grid, preview and charts', async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
    await addSession(context, ownerA);
    const page = await context.newPage();

    await page.goto(`/app?w=${tenantA}`);
    await expect(page.getByRole('heading', { name: /Good (morning|afternoon|evening), Alpha/ })).toBeVisible();
    await expect(page.getByText('Recent uploads')).toBeVisible();
    await expect(page.locator('aside').first()).toBeHidden(); // desktop sidebar is hidden on mobile

    await page.getByRole('button', { name: 'Open navigation' }).click();
    const drawer = page.getByRole('dialog');
    await expect(drawer).toBeVisible();
    await drawer.getByRole('link', { name: 'All Files' }).click();
    await page.waitForURL(`**/app/files?w=${tenantA}`);
    await expect(drawer).toBeHidden();
    await expect(page.locator('[data-testid="file-grid"]')).toBeVisible();
    await expect(page.locator('[data-testid="file-card"]')).toHaveCount(1);

    await page.locator('button[aria-label="Preview alpha-secret.pdf"]').first().click();
    await expect(page.locator('[data-testid="pdf-canvas"]')).toBeVisible();
    await expect(page.locator('[data-testid="pdf-page-indicator"]')).toHaveText('Page 1 of 1');
    await page.keyboard.press('Escape');

    await page.goto(`/app/analytics?w=${tenantA}`);
    await expect(page.getByText('Storage consumption over time')).toBeVisible();
    await page.goto(`/app/links?w=${tenantA}`);
    await expect(page.getByRole('heading', { name: 'Shared Links' })).toBeVisible();

    // Landing page mobile navigation opens and closes.
    await page.goto('/');
    await page.getByRole('button', { name: 'Open menu' }).click();
    const featuresLink = page.locator('nav[aria-label="Mobile landing navigation"]').getByRole('link', { name: 'Features' });
    await expect(featuresLink).toBeVisible();
    await featuresLink.click();
    await expect(page.getByRole('button', { name: 'Open menu' })).toBeVisible();

    await context.close();
  });
});
