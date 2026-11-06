import { test, expect } from '@playwright/test';
import { useMocks } from './support/setup';
import { checkScreen } from './support/checks';

test.describe('Home', () => {
  test('clicking ‹ five times quickly moves five weeks', async ({ page }) => {
    await useMocks(page);
    await page.goto('/?week=2026-09-28');
    const label = page.locator('.week-label');
    await expect(label).toHaveText('28 Sep – 2 Oct 2026');

    const previous = page.getByRole('button', { name: 'Previous week' });
    for (let i = 0; i < 5; i++) {
      await previous.click();
    }

    await expect(label).toHaveText('24 – 28 Aug 2026');
    await expect(page).toHaveURL(/[?&]week=2026-08-24(&|$)/);
  });

  test('› and This week move the week', async ({ page }) => {
    await useMocks(page);
    await page.goto('/?week=2026-09-28');
    const label = page.locator('.week-label');
    await page.getByRole('button', { name: 'Next week' }).click();
    await expect(label).toHaveText('5 – 9 Oct 2026');
    await expect(page).toHaveURL(/[?&]week=2026-10-05(&|$)/);

    await page.getByRole('button', { name: 'This week', exact: true }).click();
    const thisWeek = await page.evaluate(() => {
      const today = new Date();
      const monday = new Date(today.getFullYear(), today.getMonth(), today.getDate());
      monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
      const pad = (value: number) => String(value).padStart(2, '0');
      return `${monday.getFullYear()}-${pad(monday.getMonth() + 1)}-${pad(monday.getDate())}`;
    });
    await expect(page).toHaveURL(new RegExp(`[?&]week=${thisWeek}(&|$)`));
  });

  test('shows the week as it is in Jira, measured against the week', async ({ page }) => {
    await useMocks(page);
    await page.goto('/?week=2026-09-28');
    const item = page.getByRole('button', {
      name: /^GWP-2070 Rate limiting for the public API, Mon/,
    });
    await expect(item).toBeVisible();
    await expect(page.locator('.week-total')).toContainText('of 37h 30m logged');
    await expect(page.locator('.progress.indeterminate')).toHaveCount(0);
  });

  test('clicking a worklog opens its details', async ({ page }) => {
    await useMocks(page);
    await page.goto('/?week=2026-09-28');
    const item = page.getByRole('button', {
      name: /^GWP-2070 Rate limiting for the public API, Mon/,
    });
    await item.scrollIntoViewIfNeeded();
    await item.click();

    const dialog = page.locator('dialog.dialog-sm');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('heading', { name: 'GWP-2070' })).toBeVisible();
    const body = dialog.locator('.dialog-body');
    await expect(body).toContainText('Rate limiting for the public API');
    await expect(body).toContainText('1h 30m');
    await expect(body).toContainText('Work on feature');
    await expect(dialog.getByRole('link', { name: 'Open in Jira' })).toHaveAttribute(
      'href',
      'http://localhost:3000/browse/GWP-2070',
    );
    await checkScreen(page);

    await page.keyboard.press('Escape');
    await expect(dialog).not.toBeVisible();
  });

  test('loading a week never moves the page', async ({ page }) => {
    await useMocks(page);
    await page.goto('/?week=2026-09-28');
    await expect(page.locator('.cal-event').first()).toBeVisible();
    const summaryTop = () =>
      page.locator('app-week-summary').evaluate((el) => el.getBoundingClientRect().top);
    const before = await summaryTop();

    // Hold the next week's worklog search open, so the progress bar shows.
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    const isSearch = (url: URL) =>
      url.pathname.includes('/jira-relay/') && url.pathname.includes('/search');
    await page.route(isSearch, async (route) => {
      await held;
      await route.continue();
    });
    await page.getByRole('button', { name: 'Next week' }).click();
    await expect(page.locator('.app-header .progress.indeterminate')).toBeVisible();
    expect(await summaryTop()).toBe(before);

    release();
    await expect(page.locator('.progress.indeterminate')).toHaveCount(0);
    expect(await summaryTop()).toBe(before);
  });
});
