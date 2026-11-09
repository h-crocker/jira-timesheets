import { test, expect, type Locator, type Page } from '@playwright/test';
import {
  connect,
  fillMeetingTickets,
  jira,
  openSeedWizard,
  pressSave,
  SEED_WEEK,
  useOwnMocks,
  worklogWrites,
} from './support/own-mocks';

const HOUR_PX = 48;
const DAY_START_HOUR = 8;

/** Drags on the preview: the mouse goes down at `from` and moves `dy` pixels. */
async function drag(page: Page, from: { x: number; y: number }, dy: number): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x, from.y + dy, { steps: 10 });
  await page.mouse.up();
}

async function boxOf(target: Locator) {
  await target.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'nearest' }));
  const box = await target.boundingBox();
  if (box === null) throw new Error('Nothing to measure');
  return box;
}

/** Every pair of a saved worklog and a proposed block that share time in a column. */
async function overlapsWithSaved(page: Page): Promise<string[]> {
  return page.locator('.wizard-preview .cal-col').evaluateAll((columns) =>
    columns.flatMap((column) => {
      const blocks = Array.from(column.querySelectorAll<HTMLElement>('[data-item-id]'));
      const saved = blocks.filter((b) => b.classList.contains('ev-logged'));
      const proposed = blocks.filter((b) => !b.classList.contains('ev-logged'));
      return proposed.flatMap((block) => {
        const a = block.getBoundingClientRect();
        return saved
          .filter((other) => {
            const b = other.getBoundingClientRect();
            return a.top + 1 < b.bottom && b.top + 1 < a.bottom;
          })
          .map(
            (other) => `${block.getAttribute('aria-label')} / ${other.getAttribute('aria-label')}`,
          );
      });
    }),
  );
}

test.describe('The full journey', () => {
  const mocks = useOwnMocks();

  test('a week from home to saved, and back again', async ({ page }) => {
    // Phase 19: one wide and one narrow project; the screen checks run on all six.
    test.skip(!['desktop-light', 'phone-dark'].includes(test.info().project.name));
    test.setTimeout(180_000);
    await connect(page, mocks.ports());
    // Friday evening of the seed week: "this week" is the week the mocks' seeds are in.
    await page.clock.setFixedTime(new Date(2026, 9, 2, 18, 0));

    // 1. Home shows the week as it is in Jira.
    await page.goto('/');
    await expect(page).toHaveURL(new RegExp(`week=${SEED_WEEK}|/$`));
    await expect(page.locator('.week-label')).toHaveText('28 Sep – 2 Oct 2026');
    await expect(
      page.getByRole('button', { name: /^GWP-2070 Rate limiting for the public API, Mon/ }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Do my timesheet' }).click();
    await expect(page.getByRole('heading', { name: 'Any time off this week?' })).toBeVisible();
    await expect(page.locator('.check-item')).toHaveCount(0, { timeout: 30_000 });
    const preview = page.locator('.wizard-preview');

    // 2. Friday afternoon off.
    await page
      .getByRole('group', { name: 'Friday' })
      .getByRole('button', { name: 'Afternoon off' })
      .click();
    await expect(
      preview.getByRole('button', { name: /^HR-1 Annual leave, Fri/ }).first(),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Next: Meetings' }).click();

    // 3. The tentative meeting stays out; the unmapped one gets a ticket, remembered.
    await page.getByRole('checkbox', { name: 'Attended Lunch talk: accessible forms' }).uncheck();
    await page
      .getByRole('combobox', { name: 'Ticket for Design review: card list' })
      .fill('web-142');
    await expect(
      page.getByRole('checkbox', { name: 'Remember the ticket for Design review: card list' }),
    ).toBeChecked();
    await fillMeetingTickets(page);
    await page.getByRole('button', { name: 'Next: General work' }).click();

    // 4. A Teams burst, training by the form, another block by drawing.
    const step3 = page.locator('app-general-work-step');
    await step3.locator('.row', { hasText: '6 messages in 1 chat' }).getByRole('checkbox').check();
    await expect(preview.getByRole('button', { name: /^GWP-100 Teams chats, Wed/ })).toHaveCount(1);
    await step3.getByRole('button', { name: 'Add work' }).click();
    const form = step3.locator('app-work-form');
    await form.getByLabel('Kind').selectOption('Training');
    await form.getByLabel('Day').selectOption({ index: 3 }); // Thursday
    await form.getByLabel('From').fill('13:30');
    await form.getByLabel('To').fill('14:30');
    await form.getByLabel('Description').fill('Security training');
    await form.getByRole('button', { name: 'Add' }).click();
    await expect(form).toHaveCount(0);
    const wednesday = await boxOf(preview.locator('.cal-col').nth(2));
    await drag(
      page,
      {
        x: wednesday.x + wednesday.width / 2,
        y: wednesday.y + HOUR_PX * (11 - DAY_START_HOUR) + 1,
      },
      HOUR_PX,
    );
    await expect(form.getByLabel('From')).toHaveValue('11:00');
    await form.getByLabel('Kind').selectOption('Support');
    await form.getByRole('button', { name: 'Add' }).click();
    await expect(form).toHaveCount(0);
    await page.getByRole('button', { name: 'Next: Ticket work' }).click();

    // 5. Leave a ticket out, link the pull request, drag a block an hour later.
    const step4 = page.locator('app-ticket-work-step');
    await expect(step4.locator('.summary-card')).toBeVisible({ timeout: 30_000 });
    const excluded = step4.locator('.ticket-card', { hasText: 'GWP-2080' }).first();
    await excluded.getByRole('checkbox', { name: 'Include this ticket' }).uncheck();
    await step4.getByRole('combobox', { name: 'Ticket for acme/tools#7' }).fill('doc-12');
    await expect(step4.locator('.ticket-card', { hasText: 'DOC-12' }).first()).toBeVisible();

    const pinned = preview.locator('[data-item-id^="pin:"]');
    await expect(pinned).toHaveCount(0);
    // The longest one, so the hour it moves into is estimated time rather than a worklog.
    const estimates = preview
      .locator('.ev-ticket[data-item-id^="est:"]')
      .filter({ hasText: 'GWP-2070' });
    const heights = await estimates.evaluateAll((els) =>
      els.map((el) => el.getBoundingClientRect().height),
    );
    const estimate = estimates.nth(heights.indexOf(Math.max(...heights)));
    const block = await boxOf(estimate);
    await drag(page, { x: block.x + block.width / 2, y: block.y + block.height / 2 }, HOUR_PX);
    await expect(pinned).toHaveCount(1);
    const moved = await pinned.boundingBox();
    expect(moved?.y).toBeCloseTo(block.y + HOUR_PX, -1);
    await page.getByRole('button', { name: 'Next: Review' }).click();
    await expect(page.getByRole('heading', { name: 'Review and save' })).toBeVisible();

    // 6. Nothing written yet. Untick one change, save the rest.
    expect(worklogWrites()).toHaveLength(0);
    const more = page.locator('app-review-step details.collapsible summary');
    if ((await more.count()) > 0) await more.first().click();
    const designReview = page.locator('.change-row', { hasText: 'Design review' });
    await expect(designReview).toHaveCount(1);
    const save = page.getByRole('button', { name: /^Save \d+ changes?$/ });
    await expect(save).toBeEnabled({ timeout: 30_000 });
    const ticked = Number((await save.textContent())?.match(/\d+/)?.[0]) - 1;
    expect(ticked).toBeGreaterThan(1);
    await designReview.getByRole('checkbox').uncheck();
    await expect(save).toHaveText(`Save ${ticked} changes`);
    const { dialog, count } = await pressSave(page);
    expect(count).toBe(ticked);
    await expect(dialog).toContainText(`All ${count} changes saved`, { timeout: 30_000 });
    await dialog.getByRole('button', { name: 'Back to week' }).click();

    // 7. Home shows it; every write was safe and none touched an existing worklog.
    await expect(page).toHaveURL(new RegExp(`week=${SEED_WEEK}`));
    await expect(page.getByRole('button', { name: /^HR-1 .*Fri/ }).first()).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.getByRole('button', { name: /^GWP-100 .*Thu 13:30 to 14:30/ })).toBeVisible();
    const writes = worklogWrites();
    expect(writes).toHaveLength(count);
    for (const write of writes) {
      expect(write.method).toBe('POST');
      expect(write.query['adjustEstimate']).toBe('leave');
      expect(write.query['notifyUsers']).toBe('false');
      expect(write.query['overrideEditableFlag']).toBeUndefined();
    }
    const before = jira.writes().length;

    // 8. Again: the remembered ticket is filled in, and saved time isn't proposed twice.
    await page.getByRole('button', { name: 'Do my timesheet' }).click();
    await expect(page.getByRole('heading', { name: 'Any time off this week?' })).toBeVisible();
    await expect(page.locator('.check-item')).toHaveCount(0, { timeout: 30_000 });
    await page.getByRole('button', { name: 'Next: Meetings' }).click();
    await expect(
      page.getByRole('combobox', { name: 'Ticket for Design review: card list' }),
    ).toHaveValue('WEB-142');
    await expect(
      page
        .locator('app-meetings-step .row', { hasText: 'Design review' })
        .locator('.badge-success'),
    ).toHaveText('Remembered');
    await page
      .locator('app-wizard-stepper')
      .getByRole('button', { name: /Review/ })
      .click();
    await expect(page.getByRole('heading', { name: 'Review and save' })).toBeVisible();
    const rows = page.locator('.change-row');
    await expect(rows.filter({ hasText: 'Annual leave' })).toHaveCount(0);
    await expect(rows.filter({ hasText: 'Security training' })).toHaveCount(0);
    await expect(rows.filter({ hasText: 'Teams chats' })).toHaveCount(0);
    await expect(page.getByText(/^(Changed|Deleted) \(/)).toHaveCount(0);
    expect(await overlapsWithSaved(page)).toEqual([]);
    expect(jira.writes()).toHaveLength(before);
  });
});

test.describe('Robustness', () => {
  const mocks = useOwnMocks();

  async function toReview(page: Page): Promise<void> {
    await page.getByRole('button', { name: 'Next: Meetings' }).click();
    await fillMeetingTickets(page);
    await page.getByRole('button', { name: 'Next: General work' }).click();
    await page.getByRole('button', { name: 'Next: Ticket work' }).click();
    await page.getByRole('button', { name: 'Next: Review' }).click();
    await expect(page.getByRole('heading', { name: 'Review and save' })).toBeVisible();
  }

  async function expectAllSaved(page: Page): Promise<void> {
    const { dialog, count } = await pressSave(page);
    await expect(dialog).toContainText(`All ${count} ${count === 1 ? 'change' : 'changes'} saved`, {
      timeout: 30_000,
    });
  }

  test('a reload in step 3 keeps the answers and the step', async ({ page }) => {
    await connect(page, mocks.ports());
    await openSeedWizard(page);
    await page.getByRole('button', { name: 'Next: Meetings' }).click();
    await page.getByRole('button', { name: 'General work', exact: true }).click();
    const tick = page
      .locator('app-general-work-step .row', { hasText: '6 messages in 1 chat' })
      .getByRole('checkbox');
    await tick.check();
    await expect(page.locator('.draft-status')).toBeVisible();

    await page.reload();
    await expect(page.getByRole('heading', { name: 'What else did you do?' })).toBeVisible();
    await expect(tick).toBeChecked({ timeout: 30_000 });
  });

  test('the wizard completes without GitHub', async ({ page }) => {
    await connect(page, mocks.ports());
    await page.addInitScript(() => localStorage.removeItem('jira-timesheets:github'));
    await openSeedWizard(page);
    await toReview(page);
    await expectAllSaved(page);
  });

  test('the wizard completes without Microsoft', async ({ page }) => {
    await connect(page, mocks.ports());
    // A Graph URL that isn't the mock, with no app registration: not signed in.
    await page.addInitScript(() => {
      const key = 'jira-timesheets:settings';
      const settings = JSON.parse(localStorage.getItem(key) ?? '{}');
      settings.microsoft = { tenantId: '', clientId: '', graphUrl: 'https://graph.example.com' };
      localStorage.setItem(key, JSON.stringify(settings));
    });
    await openSeedWizard(page);
    await page.getByRole('button', { name: 'Next: Meetings' }).click();
    await expect(page.getByText("Outlook isn't connected")).toBeVisible();
    await expect(page.getByRole('button', { name: 'Open settings' })).toBeVisible();
    await page.getByRole('button', { name: 'Next: General work' }).click();
    await expect(page.getByText("Teams isn't connected")).toBeVisible();
    await expect(page.getByRole('button', { name: 'Open settings' })).toBeVisible();
    await page.getByRole('button', { name: 'Next: Ticket work' }).click();
    await page.getByRole('button', { name: 'Next: Review' }).click();
    await expectAllSaved(page);
  });

  test('a locked issue fails alone, and Retry works once it is unlocked', async ({ page }) => {
    await connect(page, mocks.ports());
    await openSeedWizard(page);
    await toReview(page);
    jira.lockIssue('GWP-100');
    const { dialog, count } = await pressSave(page);
    const notSaved = dialog.getByText(/Not saved \(\d+\)/);
    await expect(notSaved).toBeVisible({ timeout: 30_000 });
    await expect(dialog.getByRole('button', { name: 'Back to week' })).toBeEnabled({
      timeout: 30_000,
    });
    const failed = Number((await notSaved.textContent())?.match(/\d+/)?.[0]);
    expect(failed).toBeLessThan(count);

    jira.unlockIssue('GWP-100');
    for (let left = failed; left > 0; left--) {
      await dialog.getByRole('button', { name: 'Retry' }).first().click();
      await expect(dialog.getByRole('button', { name: 'Retry' })).toHaveCount(left - 1, {
        timeout: 30_000,
      });
    }
    await expect(dialog).toContainText(`All ${count} changes saved`, { timeout: 30_000 });
  });
});
