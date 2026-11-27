import { test, expect, type Page } from '@playwright/test';
import { useMocks } from './setup';

// A mock Jira of this worker's own: the tests read what Jira was sent and lock issues. GitHub is
// read-only, so the shared mock on 3001 is fine.
const jira = require('../../mock-jira-server') as typeof import('../../mock-jira-server');

export { jira };

/** The Monday of the week every mock's seed is in. */
export const SEED_WEEK = '2026-09-28';

/** Starts this worker's mock Jira around the tests in the calling describe, reset before each. */
export function useOwnMocks(): { ports: () => { jira: number } } {
  let jiraServer: Awaited<ReturnType<typeof jira.startServer>>;
  let ports = { jira: 0 };

  test.beforeAll(async ({}, info) => {
    ports = { jira: 3110 + info.parallelIndex };
    jiraServer = await jira.startServer(ports.jira);
  });
  test.afterAll(async () => {
    await jira.stopServer(jiraServer);
  });
  test.beforeEach(() => {
    jira.resetMockJira();
  });
  return { ports: () => ports };
}

/** Points the app at this worker's mocks, with a leave and a general work ticket set. */
export async function connect(page: Page, ports: { jira: number }): Promise<void> {
  await useMocks(page);
  await page.addInitScript(
    ({ host }) => {
      const credentialsKey = 'jira-timesheets:credentials';
      const credentials = JSON.parse(localStorage.getItem(credentialsKey) ?? '{}');
      localStorage.setItem(credentialsKey, JSON.stringify({ ...credentials, host }));
      const settingsKey = 'jira-timesheets:settings';
      const settings = JSON.parse(localStorage.getItem(settingsKey) ?? '{}');
      localStorage.setItem(
        settingsKey,
        JSON.stringify({
          ...settings,
          leaveIssueKey: 'HR-1',
          generalIssueKey: 'GWP-100',
        }),
      );
    },
    { host: `http://localhost:${ports.jira}` },
  );
}

/** Opens the wizard on the seed week and waits until everything has been read. */
export async function openSeedWizard(page: Page): Promise<void> {
  await page.goto(`/week/${SEED_WEEK}/timesheet`);
  await expect(page.getByRole('heading', { name: 'Any time off this week?' })).toBeVisible();
  await expect(page.locator('.check-item')).toHaveCount(0, { timeout: 30_000 });
}

/** The worklog writes Jira was sent, without the property writes that follow a create. */
export function worklogWrites() {
  return jira
    .writes()
    .filter((write) => write.path.includes('/worklog') && !write.path.includes('/properties/'));
}

/** Presses Save, and returns the dialog with the number being saved. */
export async function pressSave(page: Page) {
  const save = page.getByRole('button', { name: /^Save \d+ changes?$/ });
  await expect(save).toBeEnabled({ timeout: 30_000 });
  const count = Number((await save.textContent())?.match(/\d+/)?.[0]);
  await save.click();
  return { dialog: page.getByRole('dialog', { name: 'Saving to Jira' }), count };
}
