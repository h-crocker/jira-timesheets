import { test, expect } from '@playwright/test';
import { useMocks } from './support/setup';
import {
  checkScreen,
  expectNoSidewaysScroll,
  expectControlsInView,
  expectNoSeriousA11yIssues,
} from './support/checks';

const allProjects = [
  'desktop-light',
  'desktop-dark',
  'laptop-light',
  'laptop-dark',
  'phone-light',
  'phone-dark',
];

test.describe('Smoke test', () => {
  test('no sideways scroll', async ({ page }) => {
    useMocks(page);
    await page.goto('/');
    await page.locator('app-week-calendar').waitFor();
    await expectNoSidewaysScroll(page);
  });

  test('controls in view', async ({ page }) => {
    useMocks(page);
    await page.goto('/');
    await page.locator('app-week-calendar').waitFor();
    await expectControlsInView(page);
  });

  test('no serious accessibility issues', async ({ page }) => {
    useMocks(page);
    await page.goto('/');
    await page.locator('app-week-calendar').waitFor();
    await expectNoSeriousA11yIssues(page);
  });

  test('home and the not-set-up state pass checkScreen', async ({ page }) => {
    // Not-set-up state (no credentials in localStorage).
    await page.goto('/');
    await page.locator('.empty-state').waitFor();
    await checkScreen(page);

    // Home with credentials.
    useMocks(page);
    await page.goto('/');
    await page.locator('app-week-calendar').waitFor();
    await checkScreen(page);
  });

  test('clicking a worklog opens the details dialog', async ({ page }) => {
    useMocks(page);
    // Navigate to the week the mock seeds worklogs for.
    await page.goto('/?week=2026-09-28');
    await page.locator('app-week-calendar').waitFor();
    // Click the first worklog item.
    const item = page.locator('.cal-event').first();
    await item.scrollIntoViewIfNeeded();
    await item.click();
    // The details dialog should open.
    const dialog = page.locator('.dialog');
    await expect(dialog).toBeVisible();
    expect(await dialog.locator('[dialog-body]').textContent()).toContain('GWP-2070');
  });
});
