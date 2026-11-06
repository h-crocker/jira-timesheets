import type { UserSettings } from '../../models/domain';
import { cloneDraft, draftFromInputs, type SettingsDraft } from './settings-draft';

const SETTINGS: UserSettings = {
  startTime: '09:00',
  hoursPerDay: 7.5,
  lunchMinutes: 60,
  workDays: [1, 2, 3],
  allocations: [],
  schedules: [],
  spreadPrefixes: ['MT'],
  weekAllocations: {},
  leaveIssueKey: 'LEAVE-1',
  placeholderIssueKey: '',
  githubOrgs: ['acme'],
  generalIssueKey: 'GEN-1',
  testerFieldName: 'Tester',
  meetingMappings: [
    { id: 'm1', subject: 'Standup', issueKey: 'OPS-1', updatedAt: '2026-11-01T09:00:00Z' },
  ],
  microsoft: { tenantId: '', clientId: '', graphUrl: 'https://graph.microsoft.com/v1.0' },
  theme: 'system',
};

describe('settings-draft', () => {
  it('cloneDraft makes a deep copy', () => {
    const draft: SettingsDraft = {
      settings: SETTINGS,
      jira: { host: 'https://x.atlassian.net', email: 'a@b.c', apiToken: 'tok' },
      github: { token: 'gh', apiUrl: 'https://api.github.com' },
    };
    const clone = cloneDraft(draft);
    expect(clone).toEqual(draft);

    // Mutating the clone leaves the original untouched.
    clone.settings.workDays.push(4);
    clone.settings.meetingMappings.push({
      id: 'm2',
      subject: 'Other',
      issueKey: 'OPS-2',
      updatedAt: '',
    });
    clone.settings.microsoft.tenantId = 'changed';
    clone.jira.apiToken = 'changed';
    clone.github.token = 'changed';

    expect(SETTINGS.workDays).toEqual([1, 2, 3]);
    expect(SETTINGS.meetingMappings).toHaveLength(1);
    expect(SETTINGS.microsoft.tenantId).toBe('');
    expect(draft.jira.apiToken).toBe('tok');
    expect(draft.github.token).toBe('gh');
  });

  it('draftFromInputs uses the saved credentials, or blanks', () => {
    const draft = draftFromInputs(
      SETTINGS,
      { host: 'https://x.atlassian.net', email: 'a@b.c', apiToken: 'tok' },
      { token: 'gh', apiUrl: 'https://api.github.com' },
    );
    expect(draft.jira).toEqual({
      host: 'https://x.atlassian.net',
      email: 'a@b.c',
      apiToken: 'tok',
    });
    expect(draft.github).toEqual({ token: 'gh', apiUrl: 'https://api.github.com' });

    const empty = draftFromInputs(SETTINGS, null, null);
    expect(empty.jira).toEqual({ host: '', email: '', apiToken: '' });
    expect(empty.github).toEqual({ token: '', apiUrl: '' });
  });
});
