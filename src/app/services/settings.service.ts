import { Injectable, signal } from '@angular/core';
import type { GithubCredentials, JiraCredentials, UserSettings } from '../models/domain';

const SETTINGS_KEY = 'jira-timesheets:settings';
const CREDENTIALS_KEY = 'jira-timesheets:credentials';
const GITHUB_KEY = 'jira-timesheets:github';
export const DEFAULT_GITHUB_API_URL = 'https://api.github.com';

const DEFAULT_SETTINGS: UserSettings = {
  startTime: '09:00',
  hoursPerDay: 7.5,
  lunchMinutes: 60,
  workDays: [1, 2, 3, 4, 5],
  leaveIssueKey: '',
  githubOrgs: [],
  generalIssueKey: '',
  testerFieldName: 'Tester',
  theme: 'system',
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function defaultSettings(): UserSettings {
  return {
    ...DEFAULT_SETTINGS,
    workDays: [...DEFAULT_SETTINGS.workDays],
    githubOrgs: [],
  };
}

@Injectable({ providedIn: 'root' })
export class SettingsService {
  readonly settings = signal<UserSettings>(this.loadSettings());
  readonly credentials = signal<JiraCredentials | null>(this.loadCredentials());
  readonly githubCredentials = signal<GithubCredentials | null>(this.loadGithubCredentials());

  /** Whether the settings dialog is open. Shared by the header gear and home's empty state. */
  readonly settingsOpen = signal(false);

  updateSettings(partial: Partial<UserSettings>): void {
    this.settings.update((current) => ({ ...current, ...partial }));
    this.persistSettings(this.settings());
  }

  setCredentials(credentials: JiraCredentials): void {
    this.credentials.set(credentials);
    this.persistCredentials(credentials);
  }

  clearCredentials(): void {
    this.credentials.set(null);
    localStorage.removeItem(CREDENTIALS_KEY);
  }

  setGithubCredentials(credentials: GithubCredentials): void {
    this.githubCredentials.set(credentials);
    localStorage.setItem(GITHUB_KEY, JSON.stringify(credentials));
  }

  clearGithubCredentials(): void {
    this.githubCredentials.set(null);
    localStorage.removeItem(GITHUB_KEY);
  }

  private loadSettings(): UserSettings {
    const raw = this.readJson(SETTINGS_KEY);
    if (!isRecord(raw)) {
      return defaultSettings();
    }
    const settings = defaultSettings();
    if (typeof raw['startTime'] === 'string') {
      settings.startTime = raw['startTime'];
    }
    if (typeof raw['hoursPerDay'] === 'number' && Number.isFinite(raw['hoursPerDay'])) {
      settings.hoursPerDay = raw['hoursPerDay'];
    }
    if (
      typeof raw['lunchMinutes'] === 'number' &&
      Number.isFinite(raw['lunchMinutes']) &&
      raw['lunchMinutes'] >= 0
    ) {
      settings.lunchMinutes = raw['lunchMinutes'];
    }
    if (Array.isArray(raw['workDays'])) {
      settings.workDays = raw['workDays'].filter(
        (value): value is number => typeof value === 'number' && Number.isInteger(value),
      );
    }
    if (typeof raw['leaveIssueKey'] === 'string') {
      settings.leaveIssueKey = raw['leaveIssueKey'];
    }
    if (Array.isArray(raw['githubOrgs'])) {
      settings.githubOrgs = raw['githubOrgs'].filter(
        (value): value is string => typeof value === 'string',
      );
    }
    // The general ticket replaces the placeholder one; fall back to it when it was never saved.
    if (typeof raw['generalIssueKey'] === 'string') {
      settings.generalIssueKey = raw['generalIssueKey'];
    } else if (typeof raw['placeholderIssueKey'] === 'string') {
      settings.generalIssueKey = raw['placeholderIssueKey'];
    }
    if (typeof raw['testerFieldName'] === 'string') {
      settings.testerFieldName = raw['testerFieldName'];
    }
    if (raw['theme'] === 'system' || raw['theme'] === 'light' || raw['theme'] === 'dark') {
      settings.theme = raw['theme'];
    }
    return settings;
  }

  private loadCredentials(): JiraCredentials | null {
    const raw = this.readJson(CREDENTIALS_KEY);
    if (
      isRecord(raw) &&
      typeof raw['email'] === 'string' &&
      typeof raw['apiToken'] === 'string' &&
      typeof raw['host'] === 'string'
    ) {
      return { email: raw['email'], apiToken: raw['apiToken'], host: raw['host'] };
    }
    return null;
  }

  private loadGithubCredentials(): GithubCredentials | null {
    const raw = this.readJson(GITHUB_KEY);
    if (isRecord(raw) && typeof raw['token'] === 'string' && typeof raw['apiUrl'] === 'string') {
      return { token: raw['token'], apiUrl: raw['apiUrl'] };
    }
    return null;
  }

  private readJson(key: string): unknown {
    try {
      const raw = localStorage.getItem(key);
      return raw === null ? null : JSON.parse(raw);
    } catch {
      return null;
    }
  }

  private persistSettings(settings: UserSettings): void {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  }

  private persistCredentials(credentials: JiraCredentials): void {
    localStorage.setItem(CREDENTIALS_KEY, JSON.stringify(credentials));
  }
}
