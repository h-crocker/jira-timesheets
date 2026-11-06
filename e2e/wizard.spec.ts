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

/** The mocks, with a general work ticket set in settings. */
async function useMocksWithGeneral(page: Page): Promise<void> {
  await useMocks(page);
  await page.addInitScript(() => {
    const key = 'jira-timesheets:settings';
    const settings = JSON.parse(localStorage.getItem(key) ?? '{}');
    localStorage.setItem(key, JSON.stringify({ ...settings, generalIssueKey: 'GWP-100' }));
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

  test('step 3 logs a Teams burst and adds other work by form and by drawing', async ({ page }) => {
    await useMocksWithGeneral(page);
    await openWizard(page);
    await page.getByRole('button', { name: 'General work', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'What else did you do?' })).toBeVisible();
    const step = page.locator('app-general-work-step');
    const preview = page.locator('.wizard-preview');

    // The mock's burst of six quick messages, unticked until you tick it (D19).
    const burst = step.locator('.row', { hasText: '6 messages in 1 chat' });
    await expect(burst).toContainText('no ticket mentioned');
    const tick = burst.getByRole('checkbox');
    await expect(tick).not.toBeChecked();
    await expect(preview.locator('.ev-general')).toHaveCount(0);
    await tick.check();
    await expect(burst.getByRole('combobox')).toHaveValue('GWP-100');
    await expect(preview.getByRole('button', { name: /^GWP-100 Teams chats, Wed/ })).toHaveCount(1);
    await checkScreen(page);

    // Training by the form: an overlap is refused, then it goes in where it's free.
    await step.getByRole('button', { name: 'Add work' }).click();
    const form = step.locator('app-work-form');
    await expect(form.getByLabel('Kind')).toBeFocused();
    await form.getByLabel('Kind').selectOption('Training');
    await form.getByLabel('Day').selectOption({ index: 3 }); // Thursday
    await form.getByLabel('From').fill('09:00');
    await form.getByLabel('To').fill('10:00');
    await form.getByLabel('Description').fill('Security training');
    await form.getByRole('button', { name: 'Add' }).click();
    await expect(form.getByRole('alert')).toHaveText('Overlaps Daily stand-up at 09:30–09:45');
    await checkScreen(page);
    await form.getByLabel('From').fill('15:00');
    await form.getByLabel('To').fill('16:00');
    await form.getByRole('button', { name: 'Add' }).click();
    await expect(form).toHaveCount(0);
    await expect(step.getByRole('button', { name: /^Edit Security training, Thu/ })).toBeVisible();
    await expect(
      preview.getByRole('button', { name: /^GWP-100 Training: Security training, Thu 15:00/ }),
    ).toHaveCount(1);

    // Drawing Wednesday 15:00–16:00 on the preview (48px an hour from 08:00) opens the form.
    const HOUR_PX = 48;
    const wednesday = preview.locator('.cal-col').nth(2);
    await wednesday.evaluate((element) =>
      element.scrollIntoView({ block: 'center', inline: 'nearest' }),
    );
    const box = await wednesday.boundingBox();
    if (box === null) throw new Error('No Wednesday column');
    const x = box.x + box.width / 2;
    const y = box.y + HOUR_PX * 7 + 1;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y + HOUR_PX, { steps: 10 });
    await page.mouse.up();
    await expect(form.getByLabel('From')).toHaveValue('15:00');
    await expect(form.getByLabel('To')).toHaveValue('16:00');
    await expect(form.getByLabel('Day').locator('option:checked')).toHaveText(/^Wed /);
    await form.getByLabel('Kind').selectOption('Support');
    await form.getByRole('button', { name: 'Add' }).click();
    await expect(form).toHaveCount(0);
    await expect(
      preview.getByRole('button', { name: /^GWP-100 Support, Wed 15:00 to 16:00/ }),
    ).toHaveCount(1);
    await checkScreen(page);

    // Only times and counts are kept: no message text in the page or the draft (D7).
    await expect(page.locator('body')).not.toContainText('Checking the build');
    const stored = await page.evaluate(() => JSON.stringify(localStorage));
    expect(stored).not.toContain('Checking the build');
  });
});
