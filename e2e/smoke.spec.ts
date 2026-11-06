import { test, expect } from '@playwright/test';
import { useMocks } from './support/setup';
import {
  checkScreen,
  expectNoSidewaysScroll,
  expectControlsInView,
  expectNoSeriousA11yIssues,
} from './support/checks';

test.describe('Smoke test', () => {
  test('no sideways scroll', async ({ page }) => {
    await useMocks(page);
    await page.goto('/');
    await page.locator('app-week-calendar').waitFor();
    await expectNoSidewaysScroll(page);
  });

  test('controls in view', async ({ page }) => {
    await useMocks(page);
    await page.goto('/');
    await page.locator('app-week-calendar').waitFor();
    await expectControlsInView(page);
  });

  test('no serious accessibility issues', async ({ page }) => {
    await useMocks(page);
    await page.goto('/');
    await page.locator('app-week-calendar').waitFor();
    await expectNoSeriousA11yIssues(page);
  });

  test('home and the not-set-up state pass checkScreen', async ({ page }) => {
    // Not-set-up state (no credentials in localStorage).
    await page.goto('/');
    await expect(page.locator('.empty-state')).toContainText('Connect to Jira to see your week');
    await expect(page.getByRole('button', { name: 'Open settings' })).toBeVisible();
    await expect(page.locator('.app-header')).toBeVisible();
    await checkScreen(page);

    // Home with credentials, once the week has loaded.
    await useMocks(page);
    await page.goto('/?week=2026-09-28');
    await expect(page.locator('.cal-event').first()).toBeVisible();
    await expect(page.locator('.progress.indeterminate')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Do my timesheet' })).toBeVisible();
    await checkScreen(page);
  });

  test('clicking a worklog opens the details dialog', async ({ page }) => {
    await useMocks(page);
    // Navigate to the week the mock seeds worklogs for.
    await page.goto('/?week=2026-09-28');
    await page.locator('app-week-calendar').waitFor();
    // Click the first worklog item.
    const item = page.locator('.cal-event').first();
    await item.scrollIntoViewIfNeeded();
    await item.click();
    // The details dialog should open, with the worklog in it.
    const dialog = page.locator('dialog.dialog-sm');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('heading', { name: 'GWP-2070' })).toBeVisible();
    await expect(dialog.locator('.dialog-body')).toContainText('Rate limiting for the public API');
  });
});
