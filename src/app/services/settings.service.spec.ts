import { SettingsService } from './settings.service';
import type { PercentageAllocation, RecurringSchedule } from '../models/domain';

const SETTINGS_KEY = 'jira-timesheets:settings';
const CREDENTIALS_KEY = 'jira-timesheets:credentials';

const DEFAULTS = {
  startTime: '09:00',
  hoursPerDay: 7.5,
  lunchMinutes: 60,
  workDays: [1, 2, 3, 4, 5],
  allocations: [],
  schedules: [],
  spreadPrefixes: ['MT'],
  weekAllocations: {},
  leaveIssueKey: '',
  placeholderIssueKey: '',
  githubOrgs: [],
  generalIssueKey: '',
  testerFieldName: 'Tester',
  meetingMappings: [],
  microsoft: { tenantId: '', clientId: '', graphUrl: 'https://graph.microsoft.com/v1.0' },
  theme: 'system',
};

const ALLOCATION: PercentageAllocation = {
  id: 'activity-GWP-1',
  issueKey: 'GWP-1',
  summary: 'Work',
  percentage: 100,
};

describe('SettingsService', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('starts with default settings and no credentials', () => {
    const service = new SettingsService();
    expect(service.settings()).toEqual(DEFAULTS);
    expect(service.credentials()).toBeNull();
  });

  it('loads persisted settings and credentials on construction', () => {
    localStorage.setItem(
      SETTINGS_KEY,
      JSON.stringify({
        startTime: '08:30',
        hoursPerDay: 8,
        workDays: [1, 2],
        allocations: [],
        schedules: [],
      }),
    );
    localStorage.setItem(
      CREDENTIALS_KEY,
      JSON.stringify({
        email: 'dev@example.com',
        apiToken: 'token-123',
        host: 'https://example.atlassian.net',
      }),
    );

    const service = new SettingsService();
    expect(service.settings()).toEqual({
      ...DEFAULTS,
      startTime: '08:30',
      hoursPerDay: 8,
      workDays: [1, 2],
    });
    expect(service.credentials()).toEqual({
      email: 'dev@example.com',
      apiToken: 'token-123',
      host: 'https://example.atlassian.net',
    });
  });

  it('loads the lunch break, keeping an hour when it was never saved or is negative', () => {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ lunchMinutes: 30 }));
    expect(new SettingsService().settings().lunchMinutes).toBe(30);

    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ lunchMinutes: 0 }));
    expect(new SettingsService().settings().lunchMinutes).toBe(0);

    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ lunchMinutes: -15 }));
    expect(new SettingsService().settings().lunchMinutes).toBe(60);
  });

  it('falls back to defaults when stored JSON is corrupt', () => {
    localStorage.setItem(SETTINGS_KEY, '{corrupt-json');
    localStorage.setItem(CREDENTIALS_KEY, 'not-json-at-all');

    const service = new SettingsService();
    expect(service.settings()).toEqual(DEFAULTS);
    expect(service.credentials()).toBeNull();
  });

  it('falls back to defaults when stored settings are not an object', () => {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify([1, 2, 3]));
    localStorage.setItem(CREDENTIALS_KEY, JSON.stringify('just-a-string'));

    const service = new SettingsService();
    expect(service.settings()).toEqual(DEFAULTS);
    expect(service.credentials()).toBeNull();
  });

  it('updateSettings merges the partial and persists it', () => {
    const service = new SettingsService();
    service.updateSettings({ startTime: '10:00', workDays: [1, 2, 3] });

    expect(service.settings().startTime).toBe('10:00');
    expect(service.settings().workDays).toEqual([1, 2, 3]);
    expect(service.settings().hoursPerDay).toBe(7.5);
    const stored = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '');
    expect(stored.startTime).toBe('10:00');
    expect(stored.workDays).toEqual([1, 2, 3]);
  });

  it('allocation mutators update the signal and localStorage', () => {
    const service = new SettingsService();
    const allocation: PercentageAllocation = {
      id: 'a1',
      issueKey: 'GWP-1',
      summary: 'Allocation one',
      percentage: 50,
    };

    service.addAllocation(allocation);
    expect(service.settings().allocations).toEqual([allocation]);

    service.updateAllocation({ ...allocation, percentage: 30 });
    expect(service.settings().allocations).toEqual([{ ...allocation, percentage: 30 }]);
    expect(JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '').allocations[0].percentage).toBe(30);

    service.setAllocations([]);
    expect(service.settings().allocations).toEqual([]);

    service.addAllocation(allocation);
    service.removeAllocation('a1');
    expect(service.settings().allocations).toEqual([]);

    const stored = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '');
    expect(stored.allocations).toEqual([]);
  });

  it('schedule mutators update the signal and localStorage', () => {
    const service = new SettingsService();
    const schedule: RecurringSchedule = {
      id: 's1',
      issueKey: 'GWP-2',
      summary: 'Standup',
      weekdays: [1, 3],
      startTime: '09:00',
      durationSeconds: 1800,
      enabled: true,
    };

    service.addSchedule(schedule);
    expect(service.settings().schedules).toEqual([schedule]);

    service.setSchedules([]);
    expect(service.settings().schedules).toEqual([]);

    service.addSchedule(schedule);
    service.removeSchedule('s1');
    expect(service.settings().schedules).toEqual([]);

    const stored = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '');
    expect(stored.schedules).toEqual([]);
  });

  it('setCredentials persists and clearCredentials removes', () => {
    const service = new SettingsService();
    const credentials = {
      email: 'dev@example.com',
      apiToken: 'secret-token',
      host: 'https://example.atlassian.net',
    };

    service.setCredentials(credentials);
    expect(service.credentials()).toEqual(credentials);
    expect(JSON.parse(localStorage.getItem(CREDENTIALS_KEY) ?? '')).toEqual(credentials);

    service.clearCredentials();
    expect(service.credentials()).toBeNull();
    expect(localStorage.getItem(CREDENTIALS_KEY)).toBeNull();
  });

  it('loads the activity settings, ignoring values of the wrong type', () => {
    localStorage.setItem(
      SETTINGS_KEY,
      JSON.stringify({
        leaveIssueKey: 'HR-1',
        placeholderIssueKey: 42,
        githubOrgs: ['acme', 7],
        weekAllocations: { '2026-09-28': [ALLOCATION], '2026-10-05': 'nope' },
      }),
    );
    expect(new SettingsService().settings()).toEqual({
      ...DEFAULTS,
      leaveIssueKey: 'HR-1',
      githubOrgs: ['acme'],
      weekAllocations: { '2026-09-28': [ALLOCATION] },
    });
  });

  it('loads the scattered ticket prefixes, keeping MT when they were never saved', () => {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ spreadPrefixes: ['OPS', 7, 'MT-'] }));
    expect(new SettingsService().settings().spreadPrefixes).toEqual(['OPS', 'MT-']);

    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ spreadPrefixes: [] }));
    expect(new SettingsService().settings().spreadPrefixes).toEqual([]);

    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ startTime: '08:00' }));
    expect(new SettingsService().settings().spreadPrefixes).toEqual(['MT']);
  });

  it("sets and clears one week's allocations, leaving the others", () => {
    const service = new SettingsService();
    service.setWeekAllocations('2026-09-28', [ALLOCATION]);
    service.setWeekAllocations('2026-10-05', []);
    service.clearWeekAllocations('2026-10-05');

    expect(service.settings().weekAllocations).toEqual({ '2026-09-28': [ALLOCATION] });
    expect(new SettingsService().settings().weekAllocations).toEqual({
      '2026-09-28': [ALLOCATION],
    });
    expect(service.settings().allocations).toEqual([]);
  });

  it('keeps the GitHub token apart from the Jira credentials', () => {
    const service = new SettingsService();
    expect(service.githubCredentials()).toBeNull();

    service.setGithubCredentials({ token: 'gh-token', apiUrl: 'https://api.github.com' });
    expect(new SettingsService().githubCredentials()).toEqual({
      token: 'gh-token',
      apiUrl: 'https://api.github.com',
    });
    expect(localStorage.getItem(CREDENTIALS_KEY)).toBeNull();

    service.clearGithubCredentials();
    expect(service.githubCredentials()).toBeNull();
    expect(new SettingsService().githubCredentials()).toBeNull();
  });

  it('loads old settings with only a placeholder ticket, keeping it as the general ticket', () => {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ placeholderIssueKey: 'GEN-1' }));
    const settings = new SettingsService().settings();
    expect(settings.placeholderIssueKey).toBe('GEN-1');
    expect(settings.generalIssueKey).toBe('GEN-1');
    expect(settings.testerFieldName).toBe('Tester');
    expect(settings.meetingMappings).toEqual([]);
    expect(settings.microsoft).toEqual(DEFAULTS.microsoft);
    expect(settings.theme).toBe('system');
  });

  it('prefers the general ticket over the placeholder when both are saved', () => {
    localStorage.setItem(
      SETTINGS_KEY,
      JSON.stringify({ placeholderIssueKey: 'GEN-1', generalIssueKey: 'GEN-2' }),
    );
    expect(new SettingsService().settings().generalIssueKey).toBe('GEN-2');
  });

  it('drops meeting mappings missing an id, subject or key, keeping the valid ones', () => {
    localStorage.setItem(
      SETTINGS_KEY,
      JSON.stringify({
        meetingMappings: [
          { id: 'a', subject: 'Deploy', issueKey: 'API-87', updatedAt: '2026-11-05T09:00:00Z' },
          { id: 'b', issueKey: 'API-87' },
          { subject: 'Deploy', issueKey: 'API-87' },
          { id: 'd', subject: 'Deploy' },
          'junk',
          42,
        ],
      }),
    );
    expect(new SettingsService().settings().meetingMappings).toEqual([
      { id: 'a', subject: 'Deploy', issueKey: 'API-87', updatedAt: '2026-11-05T09:00:00Z' },
    ]);
  });

  it('loads the new fields when they are saved, keeping defaults for the rest', () => {
    localStorage.setItem(
      SETTINGS_KEY,
      JSON.stringify({
        testerFieldName: 'QA',
        theme: 'dark',
        microsoft: { tenantId: 't-1', clientId: 'c-1', graphUrl: 'https://graph.example.com/v1.0' },
      }),
    );
    const settings = new SettingsService().settings();
    expect(settings.testerFieldName).toBe('QA');
    expect(settings.theme).toBe('dark');
    expect(settings.microsoft).toEqual({
      tenantId: 't-1',
      clientId: 'c-1',
      graphUrl: 'https://graph.example.com/v1.0',
    });
    expect(settings.generalIssueKey).toBe('');
  });

  it('keeps defaults when the new fields are the wrong type, without throwing', () => {
    localStorage.setItem(
      SETTINGS_KEY,
      JSON.stringify({
        generalIssueKey: 42,
        testerFieldName: 7,
        meetingMappings: { not: 'an array' },
        microsoft: 'nope',
        theme: 'blue',
      }),
    );
    const settings = new SettingsService().settings();
    expect(settings.generalIssueKey).toBe('');
    expect(settings.testerFieldName).toBe('Tester');
    expect(settings.meetingMappings).toEqual([]);
    expect(settings.microsoft).toEqual(DEFAULTS.microsoft);
    expect(settings.theme).toBe('system');
  });

  it("loads the old app's saved settings without error, filling in the new fields", () => {
    const old = {
      startTime: '08:30',
      hoursPerDay: 8,
      lunchMinutes: 45,
      workDays: [1, 2, 3, 4, 5],
      allocations: [{ id: 'a1', issueKey: 'GWP-2070', summary: 'Main work', percentage: 75 }],
      schedules: [
        {
          id: 's1',
          issueKey: 'GWP-1',
          summary: 'Standup',
          weekdays: [1, 3],
          startTime: '09:30',
          durationSeconds: 900,
          enabled: true,
        },
      ],
      spreadPrefixes: ['MT'],
      weekAllocations: {},
      leaveIssueKey: 'HR-1',
      placeholderIssueKey: 'GEN-1',
      githubOrgs: ['acme'],
    };
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(old));
    expect(new SettingsService().settings()).toEqual({
      ...DEFAULTS,
      ...old,
      generalIssueKey: 'GEN-1',
    });
  });
});
