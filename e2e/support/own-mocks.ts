import { test, expect, type Page } from '@playwright/test';
import { useMocks } from './setup';

// A mock Jira and Graph of this worker's own: the tests read what Jira was sent and lock issues,
// and the Graph seed is moved to the week the Jira and GitHub seeds are in. GitHub is read-only,
// so the shared mock on 3001 is fine.
const jira = require('../../mock-jira-server') as typeof import('../../mock-jira-server');
const graph = require('../../mock-graph-server') as typeof import('../../mock-graph-server');

export { jira };

/** The Monday of the week every mock's seed is in. */
export const SEED_WEEK = '2026-09-28';
const SEED_NOW = new Date('2026-09-30T12:00:00Z');

/** Starts this worker's mocks around the tests in the calling describe, reset before each. */
export function useOwnMocks(): { ports: () => { jira: number; graph: number } } {
  let jiraServer: Awaited<ReturnType<typeof jira.startServer>>;
  let graphServer: Awaited<ReturnType<typeof graph.startServer>>;
  let ports = { jira: 0, graph: 0 };

  test.beforeAll(async ({}, info) => {
    ports = { jira: 3110 + info.parallelIndex, graph: 3130 + info.parallelIndex };
    jiraServer = await jira.startServer(ports.jira);
    graphServer = await graph.startServer(ports.graph);
  });
  test.afterAll(async () => {
    await jira.stopServer(jiraServer);
    await graph.stopServer(graphServer);
  });
  test.beforeEach(() => {
    jira.resetMockJira();
    graph.resetMockGraph(SEED_NOW);
  });
  return { ports: () => ports };
}

/** Points the app at this worker's mocks, with a leave and a general work ticket set. */
export async function connect(page: Page, ports: { jira: number; graph: number }): Promise<void> {
  await useMocks(page);
  await page.addInitScript(
    ({ host, graphUrl }) => {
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
          microsoft: { ...settings.microsoft, graphUrl },
        }),
      );
    },
    { host: `http://localhost:${ports.jira}`, graphUrl: `http://localhost:${ports.graph}/v1.0` },
  );
}

/** Opens the wizard on the seed week and waits until everything has been read. */
export async function openSeedWizard(page: Page): Promise<void> {
  await page.goto(`/week/${SEED_WEEK}/timesheet`);
  await expect(page.getByRole('heading', { name: 'Any time off this week?' })).toBeVisible();
  await expect(page.locator('.check-item')).toHaveCount(0, { timeout: 30_000 });
}

/** Step 2's answers: a ticket for every attended meeting that still needs one. */
export async function fillMeetingTickets(page: Page): Promise<void> {
  await expect(page.getByRole('heading', { name: 'Which meetings did you go to?' })).toBeVisible();
  const tickets = page.locator('app-meetings-step .row-controls input.input');
  for (const input of await tickets.all()) {
    if ((await input.inputValue()) === '') await input.fill('GWP-100');
  }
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
