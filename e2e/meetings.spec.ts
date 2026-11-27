import { test, expect, type Locator, type Page } from '@playwright/test';
import { connect, openSeedWizard, SEED_WEEK, useOwnMocks } from './support/own-mocks';

const HOUR_PX = 48;

async function boxOf(target: Locator) {
  await target.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'nearest' }));
  const box = await target.boundingBox();
  if (box === null) throw new Error('Nothing to measure');
  return box;
}

/** Drags on the preview: the mouse goes down at `from` and moves `dy` pixels. */
async function drag(page: Page, from: { x: number; y: number }, dy: number): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x, from.y + dy, { steps: 10 });
  await page.mouse.up();
}

/** Thursday 1 Oct 2026, in the seed week; the seeded meetings are in settings. */
async function start(page: Page, ports: { jira: number }): Promise<void> {
  await connect(page, ports);
  await page.clock.setFixedTime(new Date(2026, 9, 1, 10, 0));
}

async function toStep2(page: Page): Promise<Locator> {
  await openSeedWizard(page);
  await page.getByRole('button', { name: 'Next: Meetings' }).click();
  await expect(page.getByRole('heading', { name: 'Which meetings did you go to?' })).toBeVisible();
  return page.locator('app-meetings-step');
}

test.describe('Scheduled meetings', () => {
  const mocks = useOwnMocks();

  test('step 2 ticks the week, keeps unticks and moves this week only', async ({ page }) => {
    await start(page, mocks.ports());
    const step = await toStep2(page);
    const preview = page.locator('.wizard-preview');
    const boxes = step.getByRole('checkbox');
    await expect(boxes).toHaveCount(7);
    for (const box of await boxes.all()) await expect(box).toBeChecked();
    await expect(step.locator('.group-title').first()).toContainText('Monday 28');

    const planning = step.getByRole('checkbox', {
      name: 'Went to Sprint planning, Tue 14:00–15:00',
    });
    const planningBlock = preview.locator('[data-item-id^="meeting:e2e-planning:"]');
    await expect(planningBlock).toHaveCount(1);
    await planning.uncheck();
    await expect(planningBlock).toHaveCount(0);
    await page.getByRole('button', { name: 'Next: General work' }).click();
    await expect(page.getByRole('heading', { name: 'What else did you do?' })).toBeVisible();
    await page.getByRole('button', { name: 'Back' }).click();
    await expect(planning).not.toBeChecked();
    await expect(planningBlock).toHaveCount(0);

    // Dragged an hour later in the preview: moved this week.
    const forum = preview.locator('[data-item-id^="meeting:e2e-forum:"]');
    const box = await boxOf(forum);
    await drag(page, { x: box.x + box.width / 2, y: box.y + box.height / 2 }, HOUR_PX);
    const row = step.locator('.meeting-item', { hasText: 'Architecture forum' });
    await expect(row.locator('.row-meta')).toContainText('12:00–12:30');
    await expect(row.locator('.row-meta')).toContainText('moved this week');
  });

  test('Edit in step 2 changes the stand-up in every week and on the Schedule page', async ({
    page,
  }) => {
    await start(page, mocks.ports());
    const step = await toStep2(page);
    await step.getByRole('button', { name: 'Edit Daily stand-up' }).first().click();
    const dialog = page.getByRole('dialog', { name: 'Edit meeting' });
    await expect(dialog).toContainText(
      'Changes apply to every week. To skip it this week, untick it instead.',
    );
    await expect(dialog.getByLabel('Title')).toBeFocused();
    await dialog.getByLabel('From').fill('09:00');
    await dialog.getByLabel('To', { exact: true }).fill('09:15');
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(
      step.getByRole('checkbox', { name: 'Went to Daily stand-up, Mon 09:00–09:15' }),
    ).toBeChecked();

    await step.getByRole('link', { name: 'Schedule' }).click();
    await expect(page).toHaveURL(`/schedule?week=${SEED_WEEK}`);
    await expect(
      page.locator('.schedule-row', { hasText: 'Daily stand-up' }).locator('.schedule-time'),
    ).toHaveText('09:00–09:15');

    await page.goto('/week/2026-10-05/timesheet');
    await page.getByRole('button', { name: 'Next: Meetings' }).click();
    await expect(
      page.getByRole('checkbox', { name: 'Went to Daily stand-up, Mon 09:00–09:15' }),
    ).toBeVisible();
  });

  test("a meeting that doesn't repeat is for this week only", async ({ page }) => {
    await start(page, mocks.ports());
    const step = await toStep2(page);
    await step.getByRole('button', { name: 'Add meeting' }).click();
    const dialog = page.getByRole('dialog', { name: 'Add meeting' });
    await expect(dialog.getByLabel('Repeats')).toHaveValue('none');
    await dialog.getByLabel('Title').fill('Security briefing');
    await dialog.getByLabel('Ticket').fill('train-3');
    await dialog.getByLabel('Date', { exact: true }).fill('2026-10-01');
    await dialog.getByLabel('From').fill('15:00');
    await dialog.getByLabel('To', { exact: true }).fill('15:30');
    await expect(dialog.locator('.form-summary')).toHaveText('This week only · Thu 1 Oct');
    await dialog.getByRole('button', { name: 'Add meeting' }).click();
    await expect(dialog).toHaveCount(0);

    const row = step.locator('.meeting-item', { hasText: 'Security briefing' });
    await expect(row.locator('.row-meta')).toContainText('This week only');
    await expect(
      row.getByRole('checkbox', { name: 'Went to Security briefing, Thu 15:00–15:30' }),
    ).toBeChecked();
    await expect(
      page.locator('.wizard-preview [data-item-id^="meeting:"]', { hasText: 'Security briefing' }),
    ).toHaveCount(1);

    await step.getByRole('link', { name: 'Schedule' }).click();
    await expect(page.locator('.schedule-row').first()).toBeVisible();
    await expect(page.locator('.schedule-row', { hasText: 'Security briefing' })).toHaveCount(0);
  });

  test('the Schedule page adds, deletes and goes back to the week', async ({ page }) => {
    await start(page, mocks.ports());
    await page.goto(`/?week=${SEED_WEEK}`);
    await page.getByRole('button', { name: 'Schedule' }).click();
    await expect(page).toHaveURL(`/schedule?week=${SEED_WEEK}`);
    await expect(page.locator('.schedule-row .row-title')).toHaveText([
      'Daily stand-up',
      'Architecture forum',
      'Sprint planning',
    ]);

    await page.getByRole('button', { name: 'Add meeting' }).click();
    const dialog = page.getByRole('dialog', { name: 'Add meeting' });
    await expect(dialog.getByLabel('Repeats').locator('option')).toHaveText([
      'Every working day',
      'Weekly',
      'Every 2 weeks',
      'Every 4 weeks',
      'Monthly',
    ]);
    await dialog.getByLabel('Title').fill('Expenses and admin');
    await dialog.getByLabel('Ticket').fill('GWP-100');
    await dialog.getByLabel('From').fill('16:30');
    await dialog.getByLabel('To', { exact: true }).fill('17:00');
    await dialog.getByLabel('Repeats').selectOption('monthly');
    await dialog.getByLabel('Day of the month').selectOption('31');
    await expect(dialog.getByRole('radio', { name: /On day/ })).toBeChecked();
    await expect(dialog.locator('.form-summary')).toHaveText('31st monthly · next on Mon 2 Nov');
    await dialog.getByRole('button', { name: 'Add meeting' }).click();
    await expect(dialog).toHaveCount(0);
    const added = page.locator('.schedule-row', { hasText: 'Expenses and admin' });
    await expect(added.locator('.row-meta')).toContainText('31st monthly');
    await expect(added.locator('.schedule-next')).toHaveText('Next: Mon 2 Nov');

    await page.getByRole('button', { name: 'Delete Sprint planning' }).click();
    const confirm = page.getByRole('dialog', { name: 'Delete Sprint planning?' });
    await expect(confirm).toContainText('Worklogs already in Jira don’t change.');
    await confirm.getByRole('button', { name: 'Delete' }).click();
    await expect(page.locator('.schedule-row', { hasText: 'Sprint planning' })).toHaveCount(0);

    await page.getByRole('button', { name: 'Week' }).click();
    await expect(page).toHaveURL(`/?week=${SEED_WEEK}`);
    await expect(page.locator('.week-label')).toHaveText('28 Sep – 2 Oct 2026');
  });
});
