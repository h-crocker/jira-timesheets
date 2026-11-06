import { Component, computed, effect, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, ParamMap, Router, RouterOutlet } from '@angular/router';
import { WeekNavComponent } from './components/week-nav/week-nav';
import { Icon } from './components/icon/icon';
import { Dialog } from './components/dialog/dialog';
import { SettingsDialog } from './components/settings-dialog/settings-dialog';
import { applyTheme } from './services/theme';
import type { JiraCredentials, JiraWorklog } from './models/domain';
import { JiraIntegrationService } from './services/jira-integration.service';
import { parseDateKey, startOfWeek, weekKey } from './services/schedule-time';
import { SettingsService } from './services/settings.service';
import { WeekCache } from './services/week-cache';
import { timesheetTable } from './services/timesheet-table';
import type { ConnectionStatus, SettingsDraft } from './components/settings-dialog/settings-draft';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const EMPTY_PARAM_MAP: ParamMap = {
  get: () => null,
  getAll: () => [],
  has: () => false,
  keys: [],
};

function formatWeekLabel(weekStart: Date): string {
  const end = new Date(weekStart.getTime() + 6 * 24 * 60 * 60 * 1000);
  const day = (date: Date) => `${MONTHS[date.getMonth()]} ${date.getDate()}`;
  return `${day(weekStart)} – ${day(end)}`;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Unexpected error';
}

@Component({
  selector: 'app-root',
  imports: [WeekNavComponent, Icon, Dialog, SettingsDialog, RouterOutlet],
  styleUrl: './app.scss',
  templateUrl: './app.html',
})
export class App {
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly settingsService = inject(SettingsService);
  private readonly jira = inject(JiraIntegrationService);
  private readonly weekCache = inject(WeekCache);

  readonly credentials = this.settingsService.credentials;
  readonly loading = this.weekCache.loading;
  readonly error = this.weekCache.error;
  readonly worklogs = this.weekCache.worklogs;

  readonly jiraStatus = signal<ConnectionStatus>({ kind: 'not-connected' });
  readonly githubStatus = signal<ConnectionStatus>({ kind: 'not-connected' });
  readonly microsoftStatus = signal<ConnectionStatus>({ kind: 'not-connected' });

  /** The current week, from the URL query parameter or this week. */
  readonly queryParams = toSignal(this.route.queryParamMap, {
    initialValue: EMPTY_PARAM_MAP,
  });

  readonly weekStart = computed(() => {
    const param = this.queryParams()?.get('week') ?? null;
    if (param !== null) {
      const date = parseDateKey(param);
      if (date !== null) return date;
    }
    return startOfWeek(new Date());
  });

  readonly weekLabel = computed(() => formatWeekLabel(this.weekStart()));

  /** The copied state for the Copy button. */
  readonly copied = signal(false);

  constructor() {
    // Apply the theme.
    effect(() => {
      applyTheme(this.settingsService.settings().theme, document.documentElement);
    });

    // Load the week's worklogs when the week or credentials change.
    // No credentials: clear any stale error and don't fire a request.
    effect(() => {
      const week = this.weekStart();
      const credentials = this.credentials();
      if (credentials === null) {
        this.weekCache.error.set(null);
        return;
      }
      void this.weekCache.loadWeek(week, this.jira, credentials);
    });

    // Check the Jira and GitHub connections when the settings dialog opens.
    effect(() => {
      if (this.settingsService.settingsOpen()) {
        void this.checkJiraConnection();
        void this.checkGithubConnection();
      }
    });
  }

  protected onWeekChange(week: Date): void {
    const key = weekKey(week);
    this.router.navigate(['', { queryParams: { week: key } }]);
  }

  protected async copyTimesheet(): Promise<void> {
    const worklogs = this.worklogs();
    const weekStart = this.weekStart();
    const weekLabel = this.weekLabel();
    const table = timesheetTable(worklogs, weekStart, weekLabel);
    try {
      const clipboard = navigator.clipboard;
      if (typeof ClipboardItem !== 'undefined' && typeof clipboard.write === 'function') {
        await clipboard.write([
          new ClipboardItem({
            'text/html': new Blob([table.html], { type: 'text/html' }),
            'text/plain': new Blob([table.text], { type: 'text/plain' }),
          }),
        ]);
      } else {
        await clipboard.writeText(table.text);
      }
      this.copied.set(true);
      setTimeout(() => this.copied.set(false), 2000);
    } catch (error) {
      this.copied.set(false);
    }
  }

  protected retry(): void {
    void this.weekCache.retry(this.jira, this.credentials());
  }

  protected openSettings(): void {
    this.settingsService.settingsOpen.set(true);
  }

  protected onSettingsClosed(): void {
    this.settingsService.settingsOpen.set(false);
  }

  protected onSave(draft: SettingsDraft): void {
    this.settingsService.updateSettings(draft.settings);
    if (draft.jira.host !== '' && draft.jira.email !== '' && draft.jira.apiToken !== '') {
      this.settingsService.setCredentials(draft.jira);
    } else {
      this.settingsService.clearCredentials();
    }
    if (draft.github.token !== '' && draft.github.apiUrl !== '') {
      this.settingsService.setGithubCredentials(draft.github);
    } else {
      this.settingsService.clearGithubCredentials();
    }
    this.settingsService.settingsOpen.set(false);
  }

  protected async checkJiraConnection(): Promise<void> {
    const credentials = this.credentials();
    if (credentials === null) {
      this.jiraStatus.set({ kind: 'not-connected' });
      return;
    }
    this.jiraStatus.set({ kind: 'checking' });
    try {
      const user = await this.jira.getCurrentUser();
      this.jiraStatus.set({ kind: 'connected', name: user.displayName ?? user.email });
    } catch (error) {
      this.jiraStatus.set({ kind: 'error', message: errorMessage(error) });
    }
  }

  protected async checkGithubConnection(): Promise<void> {
    const githubCredentials = this.settingsService.githubCredentials();
    if (githubCredentials === null) {
      this.githubStatus.set({ kind: 'not-connected' });
      return;
    }
    this.githubStatus.set({ kind: 'checking' });
    try {
      const base = githubCredentials.apiUrl.trim().replace(/\/+$/, '');
      const response = await fetch(`${base}/user`, {
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: `Bearer ${githubCredentials.token}`,
          'X-GitHub-Api-Version': '2022-11-28',
        },
      });
      if (!response.ok) {
        throw new Error(`GitHub request failed: ${response.status}`);
      }
      const user = (await response.json()) as { login: string };
      this.githubStatus.set({ kind: 'connected', name: user.login });
    } catch (error) {
      this.githubStatus.set({ kind: 'error', message: errorMessage(error) });
    }
  }

  protected onTestJira(): void {
    void this.checkJiraConnection();
  }

  protected onTestGithub(): void {
    void this.checkGithubConnection();
  }

  protected onSignInMicrosoft(): void {
    // Until phase 11, Microsoft sign-in is not built.
    this.microsoftStatus.set({
      kind: 'error',
      message: 'Available after the Microsoft step is built',
    });
  }

  protected onSignOutMicrosoft(): void {
    this.microsoftStatus.set({ kind: 'not-connected' });
  }
}
