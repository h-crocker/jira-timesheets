import { test, expect, type Page } from '@playwright/test';
import { useMocks } from './support/setup';
import { checkScreen } from './support/checks';

/** This week's Monday as yyyy-mm-dd: the week the Graph mock's seed is in. */
function thisWeekKey(): string {
  const monday = new Date();
  monday.setHours(0, 0, 0, 0);
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${monday.getFullYear()}-${pad(monday.getMonth() + 1)}-${pad(monday.getDate())}`;
}

/** The mocks, with a leave ticket set in settings. */
async function useMocksWithLeave(page: Page): Promise<void> {
  await useMocks(page);
  await page.addInitScript(() => {
    const key = 'jira-timesheets:settings';
    const settings = JSON.parse(localStorage.getItem(key) ?? '{}');
    localStorage.setItem(key, JSON.stringify({ ...settings, leaveIssueKey: 'LEAVE-1' }));
  });
}

async function openWizard(page: Page): Promise<void> {
  await page.goto(`/week/${thisWeekKey()}/timesheet`);
  await expect(page.getByRole('heading', { name: 'Any time off this week?' })).toBeVisible();
  // Everything read: the loading checklist goes away.
  await expect(page.locator('.check-item')).toHaveCount(0, { timeout: 30_000 });
}

test.describe('Wizard', () => {
  test('step 1 takes the out-of-office suggestion and passes the screen checks', async ({
    page,
  }) => {
    await useMocksWithLeave(page);
    await openWizard(page);

    const friday = page.getByRole('group', { name: 'Friday' });
    await expect(friday.getByRole('button', { name: 'Afternoon off' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(page.locator('.badge', { hasText: 'Out of office in Outlook' })).toBeVisible();
    await expect(page.locator('.cal-compact')).toBeVisible();
    await checkScreen(page);
  });

  test('choosing Day off shows leave in the preview', async ({ page }) => {
    await useMocksWithLeave(page);
    await openWizard(page);
    const preview = page.locator('.wizard-preview');
    const mondayLeave = preview.getByRole('button', { name: /^LEAVE-1 Annual leave, Mon/ });
    await expect(mondayLeave).toHaveCount(0);

    await page
      .getByRole('group', { name: 'Monday' })
      .getByRole('button', { name: 'Day off' })
      .click();

    await expect(mondayLeave.first()).toBeVisible();
    await page.getByLabel('Leave comment').selectOption('Sick leave');
    await expect(
      preview.getByRole('button', { name: /^LEAVE-1 Sick leave, Mon/ }).first(),
    ).toBeVisible();
  });

  test('a draft survives a reload, and Discard draft clears it', async ({ page }) => {
    await useMocksWithLeave(page);
    await openWizard(page);
    await page
      .getByRole('group', { name: 'Tuesday' })
      .getByRole('button', { name: 'Morning off' })
      .click();
    await page.getByRole('button', { name: 'Next: Meetings' }).click();
    await expect(
      page.getByRole('heading', { name: 'Which meetings did you go to?' }),
    ).toBeVisible();
    await expect(page.locator('.draft-status')).toBeVisible();

    await page.reload();
    await expect(
      page.getByRole('heading', { name: 'Which meetings did you go to?' }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Time off' }).click();
    await expect(
      page.getByRole('group', { name: 'Tuesday' }).getByRole('button', { name: 'Morning off' }),
    ).toHaveAttribute('aria-pressed', 'true');

    await page.getByRole('button', { name: 'Discard draft' }).click();
    const dialog = page.getByRole('dialog', { name: 'Discard this draft?' });
    await expect(dialog).toContainText('Your answers for this week will be lost.');
    await checkScreen(page);
    await dialog.getByRole('button', { name: 'Discard' }).click();
    await expect(dialog).not.toBeVisible();
    await expect(
      page.getByRole('group', { name: 'Tuesday' }).getByRole('button', { name: 'Working' }),
    ).toHaveAttribute('aria-pressed', 'true');

    await page.reload();
    await expect(page.getByRole('heading', { name: 'Any time off this week?' })).toBeVisible();
    await expect(
      page.getByRole('group', { name: 'Tuesday' }).getByRole('button', { name: 'Working' }),
    ).toHaveAttribute('aria-pressed', 'true');
  });

  test('step 2 asks for meeting tickets, keeps the answers and remembers them', async ({
    page,
  }) => {
    await useMocks(page);
    await openWizard(page);
    await page.getByRole('button', { name: 'Next: Meetings' }).click();
    await expect(
      page.getByRole('heading', { name: 'Which meetings did you go to?' }),
    ).toBeVisible();

    const next = page.getByRole('button', { name: 'Next: General work' });
    await expect(next).toBeDisabled();
    await expect(page.locator('.nav-hint')).toHaveText(/^Choose a ticket for \d+ meetings?$/);
    await expect(
      page.getByRole('checkbox', { name: 'Attended Lunch talk: accessible forms' }),
    ).not.toBeChecked();
    await expect(page.locator('details.collapsible summary')).toHaveText(
      'Declined (1) and cancelled (1)',
    );
    await expect(page.locator('.wizard-preview .ev-meeting').first()).toBeVisible();
    await checkScreen(page);

    // Untick one, choose a ticket for another.
    const planning = page.getByRole('checkbox', { name: 'Attended Sprint planning' });
    await planning.uncheck();
    await expect(page.getByRole('combobox', { name: 'Ticket for Sprint planning' })).toHaveCount(0);
    const review = page.getByRole('combobox', { name: 'Ticket for Design review: card list' });
    await review.fill('NOPE-404');
    await expect(page.getByText('No such ticket in Jira')).toBeVisible();
    await review.fill('web-142');

    // To step 3 and back: the answers are kept.
    await page.getByRole('button', { name: 'General work', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'What else did you do?' })).toBeVisible();
    await page.getByRole('button', { name: 'Back' }).click();
    await expect(planning).not.toBeChecked();
    await expect(review).toHaveValue('WEB-142');

    // Tickets for the rest, then Next remembers them.
    const tickets = page.locator('app-meetings-step .row-controls input.input');
    for (const input of await tickets.all()) {
      if ((await input.inputValue()) === '') await input.fill('GWP-100');
    }
    await expect(next).toBeEnabled();
    await expect(page.locator('.nav-hint')).toHaveCount(0);
    await next.click();
    await expect(page.getByRole('heading', { name: 'What else did you do?' })).toBeVisible();
    await page.getByRole('button', { name: 'Back' }).click();
    const reviewRow = page.locator('app-meetings-step .row', { hasText: 'Design review' });
    await expect(reviewRow.locator('.badge-success')).toHaveText('Remembered');
    await checkScreen(page);
  });

  test("a source that isn't connected doesn't block the wizard", async ({ page }) => {
    await useMocks(page);
    // A real Graph URL with no app registration: not signed in to Microsoft.
    await page.addInitScript(() => {
      const key = 'jira-timesheets:settings';
      const settings = JSON.parse(localStorage.getItem(key) ?? '{}');
      settings.microsoft = { tenantId: '', clientId: '', graphUrl: 'https://graph.example.com' };
      localStorage.setItem(key, JSON.stringify(settings));
    });
    await openWizard(page);

    await page.getByRole('button', { name: 'Next: Meetings' }).click();
    await expect(page.getByText("Outlook isn't connected")).toBeVisible();
    await expect(page.getByRole('button', { name: 'Open settings' })).toBeVisible();
    await checkScreen(page);

    await page.getByRole('button', { name: 'Next: General work' }).click();
    await expect(page.getByText("Teams isn't connected")).toBeVisible();
    await page.getByRole('button', { name: 'Open settings' }).click();
    await expect(page.locator('dialog.dialog[open]')).toBeVisible();
  });
});
