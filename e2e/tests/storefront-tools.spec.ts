import { expect, test, type Page } from '@playwright/test';

/** Press Ctrl/⌘+K, retrying until the app has hydrated and the listener exists. */
async function openWithShortcut(page: Page): Promise<void> {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    await page.keyboard.press('ControlOrMeta+k');
    if ((await page.getByRole('dialog', { name: 'Search SEREIN' }).count()) > 0) return;
    await page.waitForTimeout(300);
  }
  throw new Error('Command palette did not open with the keyboard shortcut');
}

test('command palette searches, navigates and restores focus', async ({ page }) => {
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  const trigger = page.getByRole('button', { name: 'Search' });
  await expect(trigger).toBeVisible();

  // Open with the keyboard shortcut.
  await openWithShortcut(page);
  const dialog = page.getByRole('dialog', { name: 'Search SEREIN' });
  await expect(dialog).toBeVisible();
  const combobox = page.getByRole('combobox');
  await expect(combobox).toBeFocused();

  // Default state shows page shortcuts before any query.
  await expect(page.getByRole('listbox')).toBeVisible();
  await expect(dialog.getByRole('option').first()).toContainText('Book a treatment');

  // Search the catalogue and open the first result with Enter.
  await combobox.fill('facial');
  await expect(page.getByRole('listbox')).toBeVisible();
  await expect(dialog.getByRole('option').first()).toContainText('Facial');
  await combobox.press('ArrowDown');
  await combobox.press('Enter');
  await expect(page).toHaveURL(/\/services\//);

  // The palette reopens after client-side navigation, Escape closes it and focus returns to the trigger.
  await openWithShortcut(page);
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

test('command palette is keyboard only and shows an empty state', async ({ page }) => {
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  await openWithShortcut(page);
  const combobox = page.getByRole('combobox');
  await expect(combobox).toBeFocused();
  await combobox.fill('zzz-nothing-matches');
  await expect(page.getByRole('listbox')).toContainText('Nothing matches');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});
