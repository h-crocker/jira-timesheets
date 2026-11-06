import { test, expect, type Page } from '@playwright/test';
import { useMocks } from './support/setup';
import { checkScreen } from './support/checks';

/** The settings dialog's fields and buttons, in the order Tab should reach them. */
const FIELDS_IN_ORDER = [
  'input#jira-site',
  'input#jira-email',
  'input#jira-token',
  'input#gh-api',
  'input#gh-token',
  'input#gh-orgs',
  'input#ms-tenant',
  'input#ms-client',
  'input#ms-graph',
  'input#w-start',
  'input#w-hours',
  'input#w-lunch',
  'input:Leave ticket',
  'input:General work ticket',
  'input#t-tester',
  'button:Export',
  'button:Import',
  'button:Cancel',
  'button:Save',
];

/** Where focus is: "body", "outside", or the focused control inside the settings dialog. */
async function focused(page: Page): Promise<string> {
  return page.evaluate(() => {
    const el = document.activeElement;
    if (el === null || el === document.body) return 'body';
    const dialog = document.querySelector('app-settings-dialog dialog');
    if (dialog === null || !dialog.contains(el)) return `outside:${el.tagName.toLowerCase()}`;
    const tag = el.tagName.toLowerCase();
    if (el.id !== '' && !el.id.startsWith('ticket-input-')) return `${tag}#${el.id}`;
    const label =
      (el as HTMLInputElement).labels?.[0]?.textContent ??
      el.getAttribute('aria-label') ??
      el.textContent ??
      '';
    return `${tag}:${label.trim()}`;
  });
}

async function openSettings(page: Page): Promise<void> {
  await useMocks(page);
  await page.goto('/?week=2026-09-28');
  await expect(page.locator('.cal-event').first()).toBeVisible();
  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(page.locator('app-settings-dialog dialog')).toBeVisible();
}

test.describe('Settings dialog', () => {
  test('opens from the gear with its fields and buttons showing', async ({ page }) => {
    await openSettings(page);
    const dialog = page.locator('app-settings-dialog dialog');
    await expect(dialog.getByRole('heading', { name: 'Settings' })).toBeVisible();
    await expect(dialog.locator('#jira-site')).toBeVisible();
    await expect(dialog.locator('#jira-site')).toHaveValue('http://localhost:3000');
    await expect(dialog.getByLabel('Start time')).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Save' })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeVisible();
    await expect(dialog.locator('.connection-head .badge').first()).toHaveText(
      'Connected as Developer',
    );
  });

  test('Tab reaches every field in order and wraps inside the dialog', async ({ page }) => {
    await openSettings(page);
    const start = await focused(page);
    expect(start).not.toBe('body');

    // Record each new place focus lands (a time input takes several presses).
    const seen: string[] = [start];
    let wrapped = false;
    for (let i = 0; i < 120 && !wrapped; i++) {
      await page.keyboard.press('Tab');
      const now = await focused(page);
      expect(now, `Focus left the dialog after ${seen.at(-1)}`).not.toMatch(/^(body|outside)/);
      if (now !== seen.at(-1)) {
        wrapped = seen.length > 1 && now === start;
        seen.push(now);
      }
    }
    expect(wrapped, `Tab never came back to ${start}: ${seen.join(', ')}`).toBe(true);

    const positions = FIELDS_IN_ORDER.map((field) => seen.indexOf(field));
    expect(
      positions.every((position) => position >= 0),
      `Not reached: ${FIELDS_IN_ORDER.filter((_, i) => positions[i] < 0).join(', ')}`,
    ).toBe(true);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
  });

  test('Escape closes and gives focus back to the gear', async ({ page }) => {
    await openSettings(page);
    await page.keyboard.press('Escape');
    await expect(page.locator('app-settings-dialog dialog')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Settings' })).toBeFocused();
  });

  test('Cancel and Save give focus back to the gear', async ({ page }) => {
    await openSettings(page);
    await page.locator('app-settings-dialog').getByRole('button', { name: 'Cancel' }).click();
    await expect(page.locator('app-settings-dialog dialog')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Settings' })).toBeFocused();

    await page.getByRole('button', { name: 'Settings' }).click();
    await page.locator('app-settings-dialog').getByRole('button', { name: 'Save' }).click();
    await expect(page.locator('app-settings-dialog dialog')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Settings' })).toBeFocused();
  });

  test('Open settings on the not-set-up home opens the dialog', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Open settings' }).click();
    const dialog = page.locator('app-settings-dialog dialog');
    await expect(dialog.locator('#jira-site')).toBeVisible();
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('button', { name: 'Open settings' })).toBeFocused();
  });

  test('saving the mock Graph API URL signs in to Microsoft as Mock User', async ({ page }) => {
    // No useMocks: the Graph API URL starts as Microsoft's own.
    await page.goto('/');
    await page.getByRole('button', { name: 'Open settings' }).click();
    const dialog = page.locator('app-settings-dialog dialog');
    const microsoftBadge = dialog.locator('.connection-head .badge').nth(2);
    await expect(dialog.getByLabel('Graph API URL')).toHaveValue(
      'https://graph.microsoft.com/v1.0',
    );
    await expect(microsoftBadge).toHaveText('Not signed in');

    await dialog.getByLabel('Graph API URL').fill('http://localhost:3002/v1.0');
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog).toHaveCount(0);

    await page.getByRole('button', { name: 'Open settings' }).click();
    await expect(microsoftBadge).toHaveText('Signed in as Mock User');
    await dialog.getByRole('button', { name: 'Sign out' }).click();
    await expect(microsoftBadge).toHaveText('Not signed in');
    await dialog.getByRole('button', { name: 'Sign in with Microsoft' }).click();
    await expect(microsoftBadge).toHaveText('Signed in as Mock User');
  });

  // Playwright runs this once per project (desktop/laptop/phone × light/dark).
  test('checkScreen with the dialog open', async ({ page }) => {
    await openSettings(page);
    await expect(page.locator('app-settings-dialog #jira-site')).toBeVisible();
    await checkScreen(page);
  });
});
