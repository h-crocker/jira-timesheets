import type { UserSettings } from '../../models/domain';
import { cloneDraft, draftFromInputs, type SettingsDraft } from './settings-draft';

const SETTINGS: UserSettings = {
  startTime: '09:00',
  hoursPerDay: 7.5,
  lunchMinutes: 60,
  workDays: [1, 2, 3],
  leaveIssueKey: 'LEAVE-1',
  githubOrgs: ['acme'],
  generalIssueKey: 'GEN-1',
  testerFieldName: 'Tester',
  theme: 'system',
  meetings: [],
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
    clone.settings.githubOrgs.push('other');
    clone.jira.apiToken = 'changed';
    clone.github.token = 'changed';

    expect(SETTINGS.workDays).toEqual([1, 2, 3]);
    expect(SETTINGS.githubOrgs).toEqual(['acme']);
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
