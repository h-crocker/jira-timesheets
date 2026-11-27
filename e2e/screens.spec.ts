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

    // Add a meeting with the form: it opens on Title, and Enter saves.
    await tabTo(page, 'app-meetings-step .meeting-foot .btn');
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Add meeting' });
    await expect(dialog.getByLabel('Title')).toBeFocused();
    await page.keyboard.type('Code review');
    await page.keyboard.press('Tab');
    await expect(dialog.getByLabel('Ticket')).toBeFocused();
    await page.keyboard.type('OPS-12');
    await page.keyboard.press('Enter');
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole('checkbox', { name: /^Went to Code review, / })).toBeChecked();

    // Untick a meeting with Space.
    await tabTo(page, 'app-meetings-step .meeting-item input');
    await page.keyboard.press('Space');
    await expect(page.locator('app-meetings-step .meeting-item.is-off')).toHaveCount(1);

    const next = page.getByRole('button', { name: 'Next: General work' });
    await expect(next).toBeEnabled();
    await tabTo(page, '.wizard-nav .btn-primary');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: 'What else did you do?' })).toBeVisible();
  });

  test('the meeting form in step 2', async ({ page }) => {
    await connect(page, mocks.ports());
    await openSeedWizard(page);
    await page.getByRole('button', { name: 'Next: Meetings' }).click();
    await page.getByRole('button', { name: 'Edit Sprint planning' }).click();
    const dialog = page.getByRole('dialog', { name: 'Edit meeting' });
    await expect(dialog.getByLabel('Title')).toHaveValue('Sprint planning');
    await checkScreen(page);
    await dialog.getByLabel('Repeats').selectOption('monthly');
    await expect(dialog.locator('.monthly-choice')).toBeVisible();
    await checkScreen(page);
  });

  test('the Schedule page, its meeting form and the delete confirmation', async ({ page }) => {
    await connect(page, mocks.ports());
    await page.goto(`/schedule?week=${SEED_WEEK}`);
    await expect(page.locator('.schedule-row')).toHaveCount(3);
    await checkScreen(page);

    await page.getByRole('button', { name: 'Add meeting' }).click();
    const form = page.getByRole('dialog', { name: 'Add meeting' });
    await expect(form.getByLabel('Title')).toBeFocused();
    await checkScreen(page);
    await form.getByRole('button', { name: 'Cancel' }).click();
    await expect(form).toHaveCount(0);

    await page.getByRole('button', { name: 'Delete Daily stand-up' }).click();
    await expect(page.getByRole('dialog', { name: 'Delete Daily stand-up?' })).toBeVisible();
    await checkScreen(page);
  });

  test('the Schedule page with no meetings', async ({ page }) => {
    await page.addInitScript(() =>
      localStorage.setItem('jira-timesheets:settings', JSON.stringify({ meetings: [] })),
    );
    await connect(page, mocks.ports());
    await page.goto('/schedule');
    await expect(page.locator('.empty-state h2')).toHaveText('No recurring meetings yet');
    await checkScreen(page);
  });
});
