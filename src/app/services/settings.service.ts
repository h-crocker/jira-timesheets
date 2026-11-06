import { Injectable, signal } from '@angular/core';
import type {
  GithubCredentials,
  JiraCredentials,
  MeetingMapping,
  PercentageAllocation,
  RecurringSchedule,
  UserSettings,
} from '../models/domain';

const SETTINGS_KEY = 'jira-timesheets:settings';
const CREDENTIALS_KEY = 'jira-timesheets:credentials';
const GITHUB_KEY = 'jira-timesheets:github';
export const DEFAULT_GITHUB_API_URL = 'https://api.github.com';
/** Allocations on issues starting with these are scattered through the week unless changed. */
export const DEFAULT_SPREAD_PREFIXES = ['MT'];

const DEFAULT_SETTINGS: UserSettings = {
  startTime: '09:00',
  hoursPerDay: 7.5,
  lunchMinutes: 60,
  workDays: [1, 2, 3, 4, 5],
  allocations: [],
  schedules: [],
  spreadPrefixes: DEFAULT_SPREAD_PREFIXES,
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** A saved meeting mapping, or null when it has no id, subject or key and so is dropped. */
function parseMeetingMapping(raw: unknown): MeetingMapping | null {
  if (!isRecord(raw)) {
    return null;
  }
  const id = typeof raw['id'] === 'string' && raw['id'].trim() !== '' ? raw['id'] : null;
  const subject =
    typeof raw['subject'] === 'string' && raw['subject'].trim() !== '' ? raw['subject'] : null;
  const issueKey =
    typeof raw['issueKey'] === 'string' && raw['issueKey'].trim() !== '' ? raw['issueKey'] : null;
  if (id === null || subject === null || issueKey === null) {
    return null;
  }
  const seriesId =
    typeof raw['seriesId'] === 'string' && raw['seriesId'].trim() !== ''
      ? raw['seriesId']
      : undefined;
  const updatedAt = typeof raw['updatedAt'] === 'string' ? raw['updatedAt'] : '';
  return { id, seriesId, subject, issueKey, updatedAt };
}

function defaultSettings(): UserSettings {
  return {
    ...DEFAULT_SETTINGS,
    workDays: [...DEFAULT_SETTINGS.workDays],
    allocations: [],
    schedules: [],
    spreadPrefixes: [...DEFAULT_SPREAD_PREFIXES],
    githubOrgs: [],
    weekAllocations: {},
    meetingMappings: [],
    microsoft: { ...DEFAULT_SETTINGS.microsoft },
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

  setAllocations(allocations: PercentageAllocation[]): void {
    this.updateSettings({ allocations });
  }

  addAllocation(allocation: PercentageAllocation): void {
    this.settings.update((current) => ({
      ...current,
      allocations: [...current.allocations, allocation],
    }));
    this.persistSettings(this.settings());
  }

  /** Replaces the allocation with the same id. */
  updateAllocation(allocation: PercentageAllocation): void {
    this.settings.update((current) => ({
      ...current,
      allocations: current.allocations.map((item) =>
        item.id === allocation.id ? allocation : item,
      ),
    }));
    this.persistSettings(this.settings());
  }

  removeAllocation(id: string): void {
    this.settings.update((current) => ({
      ...current,
      allocations: current.allocations.filter((item) => item.id !== id),
    }));
    this.persistSettings(this.settings());
  }

  /** Allocations for one week only, by its Monday (yyyy-mm-dd), used instead of the usual ones. */
  setWeekAllocations(week: string, allocations: PercentageAllocation[]): void {
    this.updateSettings({
      weekAllocations: { ...this.settings().weekAllocations, [week]: allocations },
    });
  }

  /** Goes back to the usual allocations for the week. */
  clearWeekAllocations(week: string): void {
    const weekAllocations = { ...this.settings().weekAllocations };
    delete weekAllocations[week];
    this.updateSettings({ weekAllocations });
  }

  setSchedules(schedules: RecurringSchedule[]): void {
    this.updateSettings({ schedules });
  }

  addSchedule(schedule: RecurringSchedule): void {
    this.settings.update((current) => ({
      ...current,
      schedules: [...current.schedules, schedule],
    }));
    this.persistSettings(this.settings());
  }

  removeSchedule(id: string): void {
    this.settings.update((current) => ({
      ...current,
      schedules: current.schedules.filter((item) => item.id !== id),
    }));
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
    if (Array.isArray(raw['allocations'])) {
      settings.allocations = raw['allocations'] as PercentageAllocation[];
    }
    if (Array.isArray(raw['schedules'])) {
      settings.schedules = raw['schedules'] as RecurringSchedule[];
    }
    if (Array.isArray(raw['spreadPrefixes'])) {
      settings.spreadPrefixes = raw['spreadPrefixes'].filter(
        (value): value is string => typeof value === 'string',
      );
    }
    if (isRecord(raw['weekAllocations'])) {
      for (const [week, allocations] of Object.entries(raw['weekAllocations'])) {
        if (Array.isArray(allocations)) {
          settings.weekAllocations[week] = allocations as PercentageAllocation[];
        }
      }
    }
    if (typeof raw['leaveIssueKey'] === 'string') {
      settings.leaveIssueKey = raw['leaveIssueKey'];
    }
    if (typeof raw['placeholderIssueKey'] === 'string') {
      settings.placeholderIssueKey = raw['placeholderIssueKey'];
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
    if (Array.isArray(raw['meetingMappings'])) {
      settings.meetingMappings = raw['meetingMappings'].flatMap((entry) => {
        const mapping = parseMeetingMapping(entry);
        return mapping === null ? [] : [mapping];
      });
    }
    if (isRecord(raw['microsoft'])) {
      const microsoft = raw['microsoft'];
      settings.microsoft = {
        tenantId: typeof microsoft['tenantId'] === 'string' ? microsoft['tenantId'] : '',
        clientId: typeof microsoft['clientId'] === 'string' ? microsoft['clientId'] : '',
        graphUrl:
          typeof microsoft['graphUrl'] === 'string'
            ? microsoft['graphUrl']
            : DEFAULT_SETTINGS.microsoft.graphUrl,
      };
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
