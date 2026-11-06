import type { GithubCredentials, JiraCredentials, UserSettings } from '../../models/domain';

/** The settings dialog's local copy of everything it edits; saving writes it all. */
export interface SettingsDraft {
  settings: UserSettings;
  jira: JiraCredentials;
  github: GithubCredentials;
}

/** A connection's status, for the badge in the dialog. */
export type ConnectionStatus =
  | { kind: 'checking' }
  | { kind: 'connected'; name: string }
  | { kind: 'not-connected' }
  | { kind: 'error'; message: string };

/** A deep copy of a draft, so editing the copy never touches the saved settings. */
export function cloneDraft(draft: SettingsDraft): SettingsDraft {
  return {
    settings: {
      ...draft.settings,
      workDays: [...draft.settings.workDays],
      allocations: [...draft.settings.allocations],
      schedules: [...draft.settings.schedules],
      spreadPrefixes: [...draft.settings.spreadPrefixes],
      weekAllocations: { ...draft.settings.weekAllocations },
      githubOrgs: [...draft.settings.githubOrgs],
      meetingMappings: draft.settings.meetingMappings.map((mapping) => ({ ...mapping })),
      microsoft: { ...draft.settings.microsoft },
    },
    jira: { ...draft.jira },
    github: { ...draft.github },
  };
}

/** The draft a dialog starts from: the saved settings, and the saved credentials (or blanks). */
export function draftFromInputs(
  settings: UserSettings,
  credentials: JiraCredentials | null,
  githubCredentials: GithubCredentials | null,
): SettingsDraft {
  return cloneDraft({
    settings,
    jira: credentials ?? { host: '', email: '', apiToken: '' },
    github: githubCredentials ?? { token: '', apiUrl: '' },
  });
}
