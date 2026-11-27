import { test, expect, type Page } from '@playwright/test';
import { checkScreen } from './support/checks';
import { connect, openSeedWizard, pressSave, SEED_WEEK, useOwnMocks } from './support/own-mocks';

test.describe('Every screen', () => {
  const mocks = useOwnMocks();

  test('home', async ({ page }) => {
    await connect(page, mocks.ports());
    await page.goto(`/?week=${SEED_WEEK}`);
    await expect(page.locator('.cal-event').first()).toBeVisible();
    await checkScreen(page);
  });

  test('home not set up', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('.empty-state')).toContainText('Connect to Jira to see your week');
    await checkScreen(page);
  });

  test('the settings dialog', async ({ page }) => {
    await connect(page, mocks.ports());
    await page.goto(`/?week=${SEED_WEEK}`);
    await expect(page.locator('.cal-event').first()).toBeVisible();
    await page.getByRole('button', { name: 'Settings' }).click();
    await expect(page.locator('app-settings-dialog dialog')).toBeVisible();
    await checkScreen(page);
  });

  test('each wizard step and the save dialog', async ({ page }) => {
    test.setTimeout(120_000);
    await connect(page, mocks.ports());
    await openSeedWizard(page);
    await checkScreen(page);

    await page.getByRole('button', { name: 'Next: Meetings' }).click();
    await expect(
      page.getByRole('heading', { name: 'Which meetings did you go to?' }),
    ).toBeVisible();
    await checkScreen(page);

    await page.getByRole('button', { name: 'Next: General work' }).click();
    await expect(page.getByRole('heading', { name: 'What else did you do?' })).toBeVisible();
    await checkScreen(page);

    await page.getByRole('button', { name: 'Next: Ticket work' }).click();
    await expect(page.getByRole('heading', { name: 'Your ticket work' })).toBeVisible();
    await checkScreen(page);

    await page.getByRole('button', { name: 'Next: Review' }).click();
    await expect(page.getByRole('heading', { name: 'Review and save' })).toBeVisible();
    await checkScreen(page);

    const { dialog, count } = await pressSave(page);
    await expect(dialog).toContainText(`All ${count} changes saved`, { timeout: 30_000 });
    await checkScreen(page);
  });

  /** Tabs until the focused element matches, failing if it never does. */
  async function tabTo(page: Page, matches: string): Promise<void> {
    for (let i = 0; i < 200; i++) {
      await page.keyboard.press('Tab');
      if (await page.evaluate((s) => document.activeElement?.matches(s) ?? false, matches)) return;
    }
    throw new Error(`Tab never reached ${matches}`);
  }

  test('step 2 can be done with only the keyboard', async ({ page }) => {
    await connect(page, mocks.ports());
    await openSeedWizard(page);
    await tabTo(page, '.wizard-nav .btn-primary');
    await page.keyboard.press('Enter');
    await expect(
      page.getByRole('heading', { name: 'Which meetings did you go to?' }),
    ).toBeVisible();

    // No meetings yet (nothing supplies them), so there is nothing to answer.
    await expect(page.locator('app-meetings-step .row')).toHaveCount(0);

    const next = page.getByRole('button', { name: 'Next: General work' });
    await expect(next).toBeEnabled();
    await tabTo(page, '.wizard-nav .btn-primary');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: 'What else did you do?' })).toBeVisible();
  });
});
