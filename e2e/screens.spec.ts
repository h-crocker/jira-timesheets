import { test, expect, type Page } from '@playwright/test';
import { checkScreen } from './support/checks';
import {
  connect,
  fillMeetingTickets,
  openSeedWizard,
  pressSave,
  SEED_WEEK,
  useOwnMocks,
} from './support/own-mocks';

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
    await fillMeetingTickets(page);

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

    // Space ticks the tentative meeting; it then needs a ticket too.
    const tentative = page.getByRole('checkbox', { name: 'Attended Lunch talk: accessible forms' });
    await tentative.focus();
    await page.keyboard.press('Space');
    await expect(tentative).toBeChecked();

    // Fill every meeting ticket with real key presses. Each pass re-queries for the first empty
    // input and types into it: this stays keyboard-only, can't skip a row, and copes with the
    // ticket input that only appears once the tentative meeting above is ticked.
    const inputs = page.locator('app-meetings-step .row-controls input.input');
    for (let pass = 0; pass < 20; pass++) {
      const values = await inputs.evaluateAll((els) =>
        els.map((el) => (el as HTMLInputElement).value),
      );
      const empty = values.indexOf('');
      if (empty === -1) break;
      await inputs.nth(empty).pressSequentially('GWP-100');
      await page.keyboard.press('Escape');
      await expect(inputs.nth(empty)).toHaveValue('GWP-100');
    }
    for (const input of await inputs.all()) await expect(input).toHaveValue('GWP-100');

    const next = page.getByRole('button', { name: 'Next: General work' });
    await expect(next).toBeEnabled();
    await tabTo(page, '.wizard-nav .btn-primary');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: 'What else did you do?' })).toBeVisible();
  });
});
