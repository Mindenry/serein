import { expect, test, type Page } from '@playwright/test';

/** Wait until Nuxt has hydrated so form handlers are attached before typing. */
async function hydrated(page: Page): Promise<void> {
  await page.waitForFunction(() => Boolean((document.querySelector('#__nuxt') as unknown as { __vue_app__?: unknown })?.__vue_app__));
  await page.waitForTimeout(400);
}

test('forgot password, reset and sign in with the new password', async ({ page, request }) => {
  const email = `reset.${Date.now()}@example.com`;
  const created = await request.post('/api/v1/auth/register', {
    data: { fullName: 'Reset Flow', email, password: 'Customer@12345!' },
  });
  expect(created.status()).toBe(201);

  await page.goto('/login');
  await hydrated(page);
  await page.getByRole('link', { name: 'Forgot password?' }).click();
  await expect(page).toHaveURL(/\/forgot-password/);
  await hydrated(page);

  await page.fill('#forgot-email', email);
  await page.getByRole('button', { name: 'Send reset link' }).click();

  const open = page.getByRole('link', { name: 'Open reset link' });
  await expect(open).toBeVisible();
  await open.click();
  await expect(page).toHaveURL(/\/reset-password\?token=/);
  await hydrated(page);

  await page.fill('#reset-password', 'NewSecret@12345!');
  await page.fill('#reset-confirm', 'NewSecret@12345!');
  await page.getByRole('button', { name: 'Update password' }).click();
  await expect(page.getByRole('link', { name: 'Sign in with your new password' })).toBeVisible();

  await page.goto('/login');
  await hydrated(page);
  await page.fill('#login-email', email);
  await page.fill('#login-password', 'Customer@12345!');
  await page.click('button[type=submit]');
  await expect(page.locator('.form-error')).toContainText('incorrect');

  await page.fill('#login-password', 'NewSecret@12345!');
  await page.click('button[type=submit]');
  await expect(page).toHaveURL(/\/account/);
});

test('registration shows the confirmation link when email delivery is in demo mode', async ({ page }) => {
  const email = `verify.${Date.now()}@example.com`;
  await page.goto('/register');
  await hydrated(page);
  await page.fill('#reg-name', 'Verify Flow');
  await page.fill('#reg-email', email);
  await page.fill('#reg-password', 'Customer@12345!');
  await page.fill('#reg-confirm', 'Customer@12345!');
  await page.getByRole('button', { name: 'Create account' }).click();

  const verifyLink = page.getByRole('link', { name: 'Open confirmation link' });
  await expect(verifyLink).toBeVisible();
  await verifyLink.click();
  await expect(page).toHaveURL(/\/verify-email\?token=/);
  await expect(page.locator('.notice.success')).toContainText('Your email address is confirmed');
});
