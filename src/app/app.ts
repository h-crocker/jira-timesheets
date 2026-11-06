import {
  Component,
  Injector,
  afterNextRender,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { SettingsDialog } from './components/settings-dialog/settings-dialog';
import type { ConnectionStatus, SettingsDraft } from './components/settings-dialog/settings-draft';
import type { GithubCredentials, JiraCredentials } from './models/domain';
import { GithubIntegrationService } from './services/github-integration.service';
import { JiraConnection } from './services/jira-connection';
import { SettingsService } from './services/settings.service';
import { applyTheme } from './services/theme';

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Unexpected error';
}

function sameJira(a: JiraCredentials | null, b: JiraCredentials | null): boolean {
  return a?.host === b?.host && a?.email === b?.email && a?.apiToken === b?.apiToken;
}

function sameGithub(a: GithubCredentials | null, b: GithubCredentials | null): boolean {
  return a?.apiUrl === b?.apiUrl && a?.token === b?.token;
}

/** The credentials a draft asks for: all of them filled in, or none (cleared). */
function jiraFromDraft({ jira }: SettingsDraft): JiraCredentials | null {
  return jira.host !== '' && jira.email !== '' && jira.apiToken !== '' ? jira : null;
}

function githubFromDraft({ github }: SettingsDraft): GithubCredentials | null {
  return github.token !== '' && github.apiUrl !== '' ? github : null;
}

/** The shell: the routed page, the theme, and the settings dialog. */
@Component({
  selector: 'app-root',
  imports: [SettingsDialog, RouterOutlet],
  styleUrl: './app.scss',
  templateUrl: './app.html',
})
export class App {
  protected readonly settingsService = inject(SettingsService);
  private readonly jiraConnection = inject(JiraConnection);
  private readonly github = inject(GithubIntegrationService);
  private readonly injector = inject(Injector);

  readonly jiraStatus = signal<ConnectionStatus>({ kind: 'not-connected' });
  readonly githubStatus = signal<ConnectionStatus>({ kind: 'not-connected' });
  readonly microsoftStatus = signal<ConnectionStatus>({ kind: 'not-connected' });

  /** What had focus when settings opened (the gear or Open settings), to give it back. */
  private opener: HTMLElement | null = null;

  constructor() {
    effect(() => {
      applyTheme(this.settingsService.settings().theme, document.documentElement);
    });

    effect(() => {
      const open = this.settingsService.settingsOpen();
      untracked(() => (open ? this.onOpened() : this.onClosed()));
    });
  }

  onSave(draft: SettingsDraft): void {
    this.settingsService.updateSettings(draft.settings);

    // Only write credentials that changed: new Jira credentials reload the week (the week cache
    // is keyed by them), so unchanged ones must not.
    const jira = jiraFromDraft(draft);
    if (!sameJira(jira, this.settingsService.credentials())) {
      if (jira === null) {
        this.settingsService.clearCredentials();
      } else {
        this.settingsService.setCredentials({ ...jira });
      }
    }
    const github = githubFromDraft(draft);
    if (!sameGithub(github, this.settingsService.githubCredentials())) {
      if (github === null) {
        this.settingsService.clearGithubCredentials();
      } else {
        this.settingsService.setGithubCredentials({ ...github });
      }
    }
    this.settingsService.settingsOpen.set(false);
  }

  protected onSettingsClosed(): void {
    this.settingsService.settingsOpen.set(false);
  }

  /** Checks Jira with `credentials`: the saved ones when settings open, or as typed. */
  async checkJira(credentials: JiraCredentials | null): Promise<void> {
    const complete =
      credentials !== null &&
      credentials.host !== '' &&
      credentials.email !== '' &&
      credentials.apiToken !== '';
    if (!complete) {
      this.jiraStatus.set({ kind: 'not-connected' });
      return;
    }
    this.jiraStatus.set({ kind: 'checking' });
    try {
      const name = await this.jiraConnection.displayName(credentials);
      this.jiraStatus.set({ kind: 'connected', name });
    } catch (error) {
      this.jiraStatus.set({ kind: 'error', message: errorMessage(error) });
    }
  }

  /** Checks GitHub with `credentials`: the saved ones when settings open, or as typed. */
  async checkGithub(credentials: GithubCredentials | null): Promise<void> {
    if (credentials === null || credentials.token === '' || credentials.apiUrl === '') {
      this.githubStatus.set({ kind: 'not-connected' });
      return;
    }
    this.githubStatus.set({ kind: 'checking' });
    try {
      const { login } = await this.github.fetchUser(credentials);
      this.githubStatus.set({ kind: 'connected', name: login });
    } catch (error) {
      this.githubStatus.set({ kind: 'error', message: errorMessage(error) });
    }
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

  private onOpened(): void {
    const active = document.activeElement;
    this.opener = active instanceof HTMLElement && active !== document.body ? active : null;
    void this.checkJira(this.settingsService.credentials());
    void this.checkGithub(this.settingsService.githubCredentials());
  }

  /** Gives focus back to the opener once the dialog has gone. */
  private onClosed(): void {
    const opener = this.opener;
    this.opener = null;
    if (opener === null) return;
    afterNextRender(
      () => {
        if (opener.isConnected) opener.focus();
      },
      { injector: this.injector },
    );
  }
}
