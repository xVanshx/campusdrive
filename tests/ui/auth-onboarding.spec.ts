import { expect, test } from '@playwright/test';

test.describe('authentication and onboarding', () => {
  test('redirects visitors, validates forms, registers, creates a workspace and signs back in', async ({ page }) => {
    // Protected pages bounce unauthenticated visitors to /login with a next target.
    await page.goto('/app/files');
    await expect(page).toHaveURL(/\/login\?next=%2Fapp%2Ffiles/);

    // Server-side validation messages on an empty registration form.
    await page.goto('/register');
    await page.click('[data-testid="register-submit"]');
    await expect(page.getByText('Enter your full name.')).toBeVisible();
    await expect(page.getByText('Email is required.')).toBeVisible();
    await expect(page.getByText('Use at least 8 characters.')).toBeVisible();

    const email = `ui.register.${Date.now()}@example.com`;
    const password = 'CampusDrive#2026';
    await page.fill('#fullName', 'Vansh Saxena');
    await page.fill('#email', email);
    await page.fill('#password', password);
    await page.fill('#confirmPassword', password);
    await page.click('[data-testid="register-submit"]');
    await page.waitForURL('**/onboarding');
    await expect(page.getByRole('heading', { name: 'Set up your workspace' })).toBeVisible();

    // Join mode validates the invite code length client-side.
    await page.getByRole('tab', { name: /Join with a code/ }).click();
    await page.fill('#invite-code', 'ABCD');
    await page.click('[data-testid="join-workspace-submit"]');
    await expect(page.getByText('Enter the complete 16-character invite code.')).toBeVisible();

    // Create a workspace as the owner.
    await page.getByRole('tab', { name: /Create a workspace/ }).click();
    await page.fill('#workspace-name', 'Robotics Club');
    await page.getByRole('radio', { name: /Club/ }).click();
    await page.click('[data-testid="create-workspace-submit"]');
    await page.waitForURL(/\/app\?w=/);
    await expect(page.getByRole('heading', { name: /Your workspace is ready/ })).toBeVisible();
    await expect(page.getByRole('heading', { name: /Good (morning|afternoon|evening), Vansh/ })).toBeVisible();
    await expect(page.locator('aside').first()).toContainText('Robotics Club');

    // Sign out through the account menu.
    await page.click('[data-testid="account-menu"]');
    await page.getByRole('menuitem', { name: 'Sign out' }).click();
    await page.waitForURL('**/login');

    // Wrong password shows the server's error message; the right one signs in.
    await page.fill('#email', email);
    await page.fill('#password', 'WrongPassword#1');
    await page.click('[data-testid="login-submit"]');
    await expect(page.getByText('Incorrect email or password.')).toBeVisible();
    await page.fill('#password', password);
    await page.click('[data-testid="login-submit"]');
    await page.waitForURL(/\/app(\?.*)?$/);
    await expect(page.getByRole('heading', { name: /Good (morning|afternoon|evening), Vansh/ })).toBeVisible();

    // Signed-in users visiting /login are redirected to the app.
    await page.goto('/login');
    await page.waitForURL(/\/app/);

    // The workspace survived the sign-out/sign-in round trip (session + DB persistence).
    await expect(page.locator('aside').first()).toContainText('Robotics Club');
    await expect(page.locator('aside').first()).toContainText('0 B of 15 MB used');
  });

  test('shows a clear state when Supabase redirects back with an invalid auth link', async ({ page }) => {
    await page.goto('/auth/callback?code=not-a-real-code&next=/reset-password');
    await page.waitForURL(/\/login\?error=auth_callback/);
    await expect(page.getByText('That sign-in link is invalid or has expired. Please try again.')).toBeVisible();
  });
});
