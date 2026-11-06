import { test, expect } from '@playwright/test';
import { useMocks } from './support/setup';
import { checkScreen } from './support/checks';

test.describe('Settings dialog', () => {
  test('open with the gear, tab through every field, Escape closes', async ({ page }) => {
    useMocks(page);
    await page.goto('/');
    await page.locator('app-week-calendar').waitFor({ timeout: 60000 });

    // Open the settings dialog with the gear button.
    await page.getByRole('button', { name: 'Settings' }).click();
    const dialog = page.locator('.dialog').filter({ hasText: 'Settings' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('heading', { name: 'Settings' })).toBeVisible();

    // Tab through every focusable control: focus must never leave the dialog.
    // This covers inputs, buttons, links, and segmented controls.
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press('Tab');
      const result = await page.evaluate(() => {
        const el = document.activeElement;
        if (!el || el === document.body) return { inDialog: true, label: 'body' };
        const dialogs = Array.from(document.querySelectorAll('.dialog'));
        const d = dialogs.find((d) => (d.textContent ?? '').includes('Settings'));
        const inDialog = d ? d.contains(el) : true;
        const tag = el.tagName.toLowerCase();
        const label =
          el.getAttribute('aria-label') ?? (el.textContent ?? '').trim().slice(0, 40) ?? el.id;
        return { inDialog, label: `${tag}:${label}` };
      });
      expect(result.inDialog, `Focus left the dialog at step ${i}: ${result.label}`).toBe(true);
    }

    // Escape closes the dialog.
    await page.keyboard.press('Escape');
    await expect(dialog).not.toBeVisible();
  });

  // Playwright runs this test once per project (desktop/laptop/phone × light/dark),
  // so checkScreen is exercised in all six viewports and colour schemes.
  test('checkScreen with the dialog open', async ({ page }) => {
    useMocks(page);
    await page.goto('/');
    await page.locator('app-week-calendar').waitFor();

    // Open the settings dialog.
    await page.getByRole('button', { name: 'Settings' }).click();
    const dialog = page.locator('.dialog').filter({ hasText: 'Settings' });
    await expect(dialog).toBeVisible();

    // The screen should pass all checks (scroll, controls in view, a11y) with the dialog open.
    await checkScreen(page);
  });
});
