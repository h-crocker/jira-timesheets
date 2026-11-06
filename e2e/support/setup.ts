import type { Page } from '@playwright/test';

/**
 * Writes the settings and credentials the app reads from localStorage so it talks to the
 * mock servers (Jira on port 3000, GitHub on port 3001, Microsoft Graph on port 3002).
 */
export async function useMocks(page: Page): Promise<void> {
  // Awaited, or the first page.goto can race it and load with no credentials.
  await page.addInitScript(() => {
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
    // Only when no Graph URL is saved yet, so one changed in the app survives a reload.
    const settingsKey = 'jira-timesheets:settings';
    const settings = JSON.parse(localStorage.getItem(settingsKey) ?? '{}');
    if (settings.microsoft?.graphUrl === undefined) {
      settings.microsoft = {
        tenantId: '',
        clientId: '',
        ...settings.microsoft,
        graphUrl: 'http://localhost:3002/v1.0',
      };
      localStorage.setItem(settingsKey, JSON.stringify(settings));
    }
  });
}
