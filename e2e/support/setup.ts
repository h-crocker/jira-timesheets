import type { Page } from '@playwright/test';

/**
 * Your recurring meetings in the mocks' settings (invented): a daily stand-up, a fortnightly
 * planning and a monthly forum. Their tickets are in the Jira mock.
 */
export const SEEDED_MEETINGS = [
  {
    id: 'e2e-standup',
    title: 'Daily stand-up',
    issueKey: 'OPS-12',
    start: '09:30',
    end: '09:45',
    repeat: { kind: 'daily' },
    startsOn: '2026-01-05',
    endsOn: '',
  },
  {
    id: 'e2e-planning',
    title: 'Sprint planning',
    issueKey: 'OPS-12',
    start: '14:00',
    end: '15:00',
    repeat: { kind: 'weekly', every: 2, days: [2] },
    startsOn: '2026-09-01',
    endsOn: '',
  },
  {
    id: 'e2e-forum',
    title: 'Architecture forum',
    issueKey: 'OPS-20',
    start: '11:00',
    end: '11:30',
    repeat: { kind: 'monthly-nth', nth: 1, weekday: 4 },
    startsOn: '2026-01-05',
    endsOn: '',
  },
];

/**
 * Writes the settings and credentials the app reads from localStorage so it talks to the
 * mock servers (Jira on port 3000, GitHub on port 3001), with the seeded meetings. The meetings
 * are only written when nothing is saved yet, so changes made in a test survive a reload.
 */
export async function useMocks(page: Page): Promise<void> {
  // Awaited, or the first page.goto can race it and load with no credentials.
  await page.addInitScript((meetings) => {
    localStorage.setItem(
      'jira-timesheets:credentials',
      JSON.stringify({
        email: 'dev@example.com',
        apiToken: 'test-token',
        host: 'http://localhost:3000',
      }),
    );
    localStorage.setItem(
      'jira-timesheets:github',
      JSON.stringify({
        token: 'test-token',
        apiUrl: 'http://localhost:3001',
      }),
    );
    if (localStorage.getItem('jira-timesheets:settings') === null) {
      localStorage.setItem('jira-timesheets:settings', JSON.stringify({ meetings }));
    }
  }, SEEDED_MEETINGS);
}
