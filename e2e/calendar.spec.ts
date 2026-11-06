import { test, expect } from '@playwright/test';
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

test.describe('Calendar showcase', () => {
  test('passes screen checks', async ({ page }) => {
    useMocks(page);
    await page.goto('/dev/calendar');
    await page.locator('app-week-calendar').first().waitFor();
    await checkScreen(page);
  });

  test('drag an item down by one hour', async ({ page }) => {
    useMocks(page);
    await page.goto('/dev/calendar');
    // Wait for the editable calendar (the second one).
    const editableCal = page.locator('app-week-calendar').nth(1);
    await editableCal.waitFor();

    // Find the first editable item in the second calendar.
    const item = editableCal.locator('.cal-event').first();
    await item.scrollIntoViewIfNeeded();
    const box = await item.boundingBox();
    if (box === null) throw new Error('No item found to drag');

    // Drag down by one hour (64px in non-compact mode).
    const dx = box.x + box.width / 2;
    const startY = box.y + box.height / 2;
    const endY = startY + 64; // one hour

    await page.mouse.move(dx, startY);
    await page.mouse.down();
    await page.mouse.move(dx, endY, { steps: 10 });
    await page.mouse.up();

    const lastChange = page.locator('[data-testid="last-change"]');
    await expect(lastChange).not.toHaveText('', { timeout: 5000 });
    expect((await lastChange.textContent()) ?? '').toContain('itemChanged');
  });

  test('resize an item', async ({ page }) => {
    useMocks(page);
    await page.goto('/dev/calendar');
    const editableCal = page.locator('app-week-calendar').nth(1);
    await editableCal.waitFor();

    const item = editableCal.locator('.cal-event').first();
    await item.scrollIntoViewIfNeeded();
    const box = await item.boundingBox();
    if (box === null) throw new Error('No item found to resize');

    // Resize from the bottom edge.
    const dx = box.x + box.width / 2;
    const bottomY = box.y + box.height - 3;
    const endY = bottomY + 32; // 30 minutes

    await page.mouse.move(dx, bottomY);
    await page.mouse.down();
    await page.mouse.move(dx, endY, { steps: 10 });
    await page.mouse.up();

    const lastChange = page.locator('[data-testid="last-change"]');
    await expect(lastChange).not.toHaveText('', { timeout: 5000 });
    expect((await lastChange.textContent()) ?? '').toContain('itemChanged');
  });

  test('draw a block', async ({ page }) => {
    useMocks(page);
    await page.goto('/dev/calendar');
    const editableCal = page.locator('app-week-calendar').nth(1);
    await editableCal.waitFor();

    // Find an empty area in the first column to draw in.
    const col = editableCal.locator('.cal-col').first();
    await col.scrollIntoViewIfNeeded();
    const box = await col.boundingBox();
    if (box === null) throw new Error('No column found');

    // Draw in the empty 8:00–9:00 area (before the first item at 9:00).
    const startX = box.x + box.width / 2;
    const startY = box.y + 32; // 8:30
    const endY = startY + 64; // 9:30

    await page.mouse.move(startX, startY);
    await page.mouse.down();
    await page.mouse.move(startX, endY, { steps: 10 });
    await page.mouse.up();

    const lastChange = page.locator('[data-testid="last-change"]');
    await expect(lastChange).not.toHaveText('', { timeout: 5000 });
    expect((await lastChange.textContent()) ?? '').toContain('rangeSelected');
  });

  test('move an item with the keyboard (down once moves 15 minutes)', async ({ page }) => {
    useMocks(page);
    await page.goto('/dev/calendar');
    const editableCal = page.locator('app-week-calendar').nth(1);
    await editableCal.waitFor();

    // Focus the first item and press ArrowDown.
    const item = editableCal.locator('.cal-event').first();
    await item.scrollIntoViewIfNeeded();
    await item.focus();
    await page.keyboard.press('ArrowDown');

    const lastChange = page.locator('[data-testid="last-change"]');
    await expect(lastChange).not.toHaveText('', { timeout: 5000 });
    expect((await lastChange.textContent()) ?? '').toContain('itemChanged');
  });
});
