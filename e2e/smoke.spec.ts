import { test } from '@playwright/test';
import { useMocks } from './support/setup';
import {
  expectNoSidewaysScroll,
  expectControlsInView,
  expectNoSeriousA11yIssues,
} from './support/checks';

const allProjects = [
  'desktop-light',
  'desktop-dark',
  'laptop-light',
  'laptop-dark',
  'phone-light',
  'phone-dark',
];

test.describe('Smoke test', () => {
  test('no sideways scroll', async ({ page }) => {
    test.fail(
      ['phone-light', 'phone-dark'].includes(test.info().project.name),
      'Fixed by the redesign (phase 06).',
    );
    useMocks(page);
    await page.goto('/');
    await page.locator('app-calendar-grid').waitFor();
    await expectNoSidewaysScroll(page);
  });

  test('controls in view', async ({ page }) => {
    test.fail(
      ['phone-light', 'phone-dark'].includes(test.info().project.name),
      'Fixed by the redesign (phase 06).',
    );
    useMocks(page);
    await page.goto('/');
    await page.locator('app-calendar-grid').waitFor();
    await expectControlsInView(page);
  });

  test('no serious accessibility issues', async ({ page }) => {
    test.fail(allProjects.includes(test.info().project.name), 'Fixed by the redesign (phase 06).');
    useMocks(page);
    await page.goto('/');
    await page.locator('app-calendar-grid').waitFor();
    await expectNoSeriousA11yIssues(page);
  });
});
