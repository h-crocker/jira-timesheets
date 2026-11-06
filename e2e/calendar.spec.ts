import { test, expect, type Locator } from '@playwright/test';
import { useMocks } from './support/setup';
import { checkScreen } from './support/checks';

const allProjects = [
  'desktop-light',
  'desktop-dark',
  'laptop-light',
  'laptop-dark',
  'phone-light',
  'phone-dark',
];

/** Scrolls an element to the middle of the viewport, leaving room to drag it either way. */
async function centre(locator: Locator): Promise<void> {
  await locator.evaluate((element) =>
    element.scrollIntoView({ block: 'center', inline: 'nearest' }),
  );
}

/** Layout positions can be fractional; a pixel either way is the same place. */
function expectNear(actual: number | undefined, expected: number): void {
  expect(Math.abs((actual ?? Number.NaN) - expected)).toBeLessThanOrEqual(1);
}

test.describe('Calendar showcase', () => {
  test('passes screen checks', async ({ page }) => {
    await useMocks(page);
    await page.goto('/dev/calendar');
    await page.locator('app-week-calendar').first().waitFor();
    await checkScreen(page);
  });

  // The editable calendar is the compact wizard preview: 48px an hour. Its first item
  // (cal-1) is WEB-142 on Monday, 09:00–09:30.
  const HOUR_PX = 48;

  test('drag an item down by one hour', async ({ page }) => {
    await useMocks(page);
    await page.goto('/dev/calendar');
    const editableCal = page.locator('app-week-calendar').nth(1);
    const item = editableCal.locator('[data-item-id="cal-1"]');
    await centre(item);
    const monday = editableCal.locator('.cal-col').first();
    const offsetInColumn = async () =>
      item.evaluate(
        (element, col) => element.getBoundingClientRect().top - col!.getBoundingClientRect().top,
        await monday.elementHandle(),
      );
    const before = await offsetInColumn();
    const box = await item.boundingBox();
    if (box === null) throw new Error('No item found to drag');

    const x = box.x + box.width / 2;
    const startY = box.y + box.height / 2;
    await page.mouse.move(x, startY);
    await page.mouse.down();
    await page.mouse.move(x, startY + HOUR_PX, { steps: 10 });
    await page.mouse.up();

    await expect(page.getByTestId('last-change')).toHaveText('itemChanged: WEB-142 10:00–10:30');
    await expect(item).toHaveAttribute('aria-label', /Mon 10:00 to 10:30/);
    // Measured from the column's top, so any scrolling after the drop doesn't matter.
    expectNear(await offsetInColumn(), before + HOUR_PX);
    // Still on Monday (it now shares the column with the 09:45 item, so its lane may change).
    const moved = await item.boundingBox();
    const mondayBox = await monday.boundingBox();
    expect(moved!.x).toBeGreaterThanOrEqual(mondayBox!.x - 1);
    expect(moved!.x + moved!.width).toBeLessThanOrEqual(mondayBox!.x + mondayBox!.width + 1);
  });

  test('drag an item to the next day', async ({ page }) => {
    await useMocks(page);
    await page.goto('/dev/calendar');
    const editableCal = page.locator('app-week-calendar').nth(1);
    const item = editableCal.locator('[data-item-id="cal-1"]');
    await centre(item);
    const box = await item.boundingBox();
    const tuesday = await editableCal.locator('.cal-col').nth(1).boundingBox();
    if (box === null || tuesday === null) throw new Error('No item or column found');

    const startY = box.y + box.height / 2;
    await page.mouse.move(box.x + box.width / 2, startY);
    await page.mouse.down();
    await page.mouse.move(tuesday.x + tuesday.width / 2, startY + HOUR_PX * 2, { steps: 10 });
    await page.mouse.up();

    await expect(page.getByTestId('last-change')).toHaveText('itemChanged: WEB-142 11:00–11:30');
    await expect(item).toHaveAttribute('aria-label', /Tue 11:00 to 11:30/);
    const moved = await item.boundingBox();
    expect(moved!.x).toBeGreaterThanOrEqual(tuesday.x);
    expect(moved!.x).toBeLessThan(tuesday.x + tuesday.width);
  });

  test('resize an item from its bottom edge', async ({ page }) => {
    await useMocks(page);
    await page.goto('/dev/calendar');
    const editableCal = page.locator('app-week-calendar').nth(1);
    const item = editableCal.locator('[data-item-id="cal-1"]');
    await centre(item);
    const box = await item.boundingBox();
    if (box === null) throw new Error('No item found to resize');

    const x = box.x + box.width / 2;
    const bottomY = box.y + box.height - 3;
    await page.mouse.move(x, bottomY);
    await page.mouse.down();
    await page.mouse.move(x, bottomY + HOUR_PX / 2, { steps: 10 });
    await page.mouse.up();

    await expect(page.getByTestId('last-change')).toHaveText('itemChanged: WEB-142 09:00–10:00');
    const resized = await item.boundingBox();
    expectNear(resized?.y, box.y);
    expectNear(resized?.height, box.height + HOUR_PX / 2);
  });

  test('draw a block', async ({ page }) => {
    await useMocks(page);
    await page.goto('/dev/calendar');
    const editableCal = page.locator('app-week-calendar').nth(1);
    const col = editableCal.locator('.cal-col').first();
    await col.scrollIntoViewIfNeeded();
    const box = await col.boundingBox();
    if (box === null) throw new Error('No column found');

    // Draw 08:15–08:45 in the empty space before the first item.
    const x = box.x + box.width / 2;
    const startY = box.y + HOUR_PX / 4;
    await page.mouse.move(x, startY);
    await page.mouse.down();
    await page.mouse.move(x, startY + HOUR_PX / 2, { steps: 10 });
    await expect(col.locator('.cal-event.is-draft')).toContainText('08:15–08:45');
    await page.mouse.up();

    await expect(page.getByTestId('last-change')).toHaveText('rangeSelected: Mon 08:15–08:45');
    await expect(col.locator('.is-draft')).toHaveCount(0);
    const drawn = col.locator('[aria-label*="Mon 08:15 to 08:45"]');
    await expect(drawn).toHaveCount(1);
    const drawnBox = await drawn.boundingBox();
    expectNear(drawnBox?.y, box.y + HOUR_PX / 4 + 1);
  });

  test('Escape cancels a drag', async ({ page }) => {
    await useMocks(page);
    await page.goto('/dev/calendar');
    const editableCal = page.locator('app-week-calendar').nth(1);
    const item = editableCal.locator('[data-item-id="cal-1"]');
    await centre(item);
    const box = await item.boundingBox();
    if (box === null) throw new Error('No item found to drag');

    const x = box.x + box.width / 2;
    const startY = box.y + box.height / 2;
    await page.mouse.move(x, startY);
    await page.mouse.down();
    await page.mouse.move(x, startY + HOUR_PX, { steps: 10 });
    await page.keyboard.press('Escape');
    await expect(editableCal.locator('.is-draft')).toHaveCount(0);
    await page.mouse.up();

    await expect(page.getByTestId('last-change')).toHaveText('');
    expectNear((await item.boundingBox())?.y, box.y);
  });

  test('move an item with the keyboard (down once moves 15 minutes)', async ({ page }) => {
    await useMocks(page);
    await page.goto('/dev/calendar');
    const editableCal = page.locator('app-week-calendar').nth(1);
    await editableCal.waitFor();

    const item = editableCal.locator('[data-item-id="cal-1"]');
    await item.scrollIntoViewIfNeeded();
    await item.focus();
    await page.keyboard.press('ArrowDown');

    await expect(page.getByTestId('last-change')).toHaveText('itemChanged: WEB-142 09:15–09:45');
    await expect(page.getByTestId('announcement').nth(1)).toHaveText(
      'WEB-142 moved to Mon 09:15–09:45',
    );
  });
});
