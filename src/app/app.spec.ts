import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { App } from './app';
import type { SettingsDraft } from './components/settings-dialog/settings-draft';
import type { GithubCredentials, JiraCredentials, JiraWorklog } from './models/domain';
import { HomePage } from './pages/home/home-page';
import { GithubIntegrationService } from './services/github-integration.service';
import { JiraConnection } from './services/jira-connection';
import { JiraIntegrationService } from './services/jira-integration.service';
import { MSAL_LOADER, MicrosoftAuthService } from './services/microsoft-auth.service';
import { SettingsService } from './services/settings.service';

// jsdom has no <dialog> methods.
if (typeof HTMLDialogElement.prototype.showModal !== 'function') {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
}
if (typeof HTMLDialogElement.prototype.close !== 'function') {
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
}

const JIRA: JiraCredentials = {
  host: 'https://example.atlassian.net',
  email: 'dev@example.com',
  apiToken: 'test-token',
};

const GITHUB: GithubCredentials = { apiUrl: 'https://api.github.com', token: 'gh-token' };

describe('App (shell)', () => {
  let jiraConnection: { displayName: ReturnType<typeof vi.fn> };
  let github: { fetchUser: ReturnType<typeof vi.fn> };
  let jira: {
    fetchMyWorklogs: ReturnType<typeof vi.fn>;
    fetchIssueSummaries: ReturnType<typeof vi.fn>;
    getCurrentUserTimeZone: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    localStorage.clear();
    jiraConnection = { displayName: vi.fn(async () => 'Developer') };
    github = { fetchUser: vi.fn(async () => ({ login: 'devuser' })) };
    jira = {
      fetchMyWorklogs: vi.fn(async (): Promise<JiraWorklog[]> => []),
      fetchIssueSummaries: vi.fn(async () => new Map<string, string>()),
      getCurrentUserTimeZone: vi.fn(async () => Intl.DateTimeFormat().resolvedOptions().timeZone),
    };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: '', component: HomePage }]),
        { provide: JiraConnection, useValue: jiraConnection },
        { provide: GithubIntegrationService, useValue: github },
        { provide: JiraIntegrationService, useValue: jira },
        {
          provide: MSAL_LOADER,
          useValue: () => Promise.reject(new Error('MSAL must not load in these tests')),
        },
      ],
    });
  });

  async function create(seed?: (settings: SettingsService) => void) {
    const settings = TestBed.inject(SettingsService);
    seed?.(settings);
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    await TestBed.inject(Router).navigateByUrl('/?week=2026-09-28');
    await settle(fixture);
    return { fixture, settings, app: fixture.componentInstance };
  }

  async function settle(fixture: { whenStable(): Promise<unknown>; detectChanges(): void }) {
    for (let i = 0; i < 3; i++) {
      await fixture.whenStable();
      await new Promise((resolve) => setTimeout(resolve));
      fixture.detectChanges();
    }
  }

  function draft(settings: SettingsService, change: Partial<SettingsDraft> = {}): SettingsDraft {
    return {
      settings: settings.settings(),
      jira: settings.credentials() ?? { host: '', email: '', apiToken: '' },
      github: settings.githubCredentials() ?? { apiUrl: '', token: '' },
      ...change,
    };
  }

  const root = (fixture: { nativeElement: unknown }) => fixture.nativeElement as HTMLElement;

  it('renders the routed page, which owns the header', async () => {
    const { fixture } = await create((settings) => settings.setCredentials(JIRA));
    const home = root(fixture).querySelector('app-home-page');
    expect(home).toBeTruthy();
    expect(home!.querySelector('.app-header')).toBeTruthy();
    expect(root(fixture).querySelectorAll('.app-header')).toHaveLength(1);
  });

  it('renders the settings fields and buttons inside the dialog when settings open', async () => {
    const { fixture, settings } = await create((s) => s.setCredentials(JIRA));
    settings.settingsOpen.set(true);
    await settle(fixture);

    const dialog = root(fixture).querySelector('app-settings-dialog dialog.dialog')!;
    expect(dialog).toBeTruthy();
    expect(dialog.querySelector('.dialog-body #jira-site')).toBeTruthy();
    expect((dialog.querySelector('#jira-site') as HTMLInputElement).value).toBe(JIRA.host);
    const footer = dialog.querySelector('.dialog-footer')!;
    expect(footer.querySelector('.btn-primary')!.textContent!.trim()).toBe('Save');
  });

  it('checks the saved connections when settings open', async () => {
    const { fixture, settings, app } = await create((s) => {
      s.setCredentials(JIRA);
      s.setGithubCredentials(GITHUB);
    });
    settings.settingsOpen.set(true);
    await settle(fixture);
    expect(jiraConnection.displayName).toHaveBeenCalledWith(JIRA);
    expect(github.fetchUser).toHaveBeenCalledWith(GITHUB);
    expect(app.jiraStatus()).toEqual({ kind: 'connected', name: 'Developer' });
    expect(app.githubStatus()).toEqual({ kind: 'connected', name: 'devuser' });
  });

  it('tests the connections with the values given, not the saved ones', async () => {
    const { app } = await create((s) => s.setCredentials(JIRA));
    const typed = { ...JIRA, apiToken: 'typed-token' };
    await app.checkJira(typed);
    expect(jiraConnection.displayName).toHaveBeenLastCalledWith(typed);

    const typedGithub = { apiUrl: 'http://localhost:3001', token: 'typed' };
    await app.checkGithub(typedGithub);
    expect(github.fetchUser).toHaveBeenLastCalledWith(typedGithub);
    expect(TestBed.inject(SettingsService).credentials()).toEqual(JIRA);
  });

  it('shows a failed check as an error status', async () => {
    jiraConnection.displayName.mockRejectedValue(new Error('Request failed with status 401'));
    github.fetchUser.mockRejectedValue(new Error('GitHub request failed: 401 Bad credentials'));
    const { app } = await create();
    await app.checkJira(JIRA);
    await app.checkGithub(GITHUB);
    expect(app.jiraStatus()).toEqual({ kind: 'error', message: 'Request failed with status 401' });
    expect(app.githubStatus()).toEqual({
      kind: 'error',
      message: 'GitHub request failed: 401 Bad credentials',
    });
  });

  describe('onSave', () => {
    it('saves the settings and closes', async () => {
      const { settings, app } = await create((s) => s.setCredentials(JIRA));
      settings.settingsOpen.set(true);
      app.onSave(draft(settings, { settings: { ...settings.settings(), startTime: '08:30' } }));
      expect(settings.settings().startTime).toBe('08:30');
      expect(settings.settingsOpen()).toBe(false);
    });

    it('saves new Jira credentials', async () => {
      const { settings, app } = await create();
      app.onSave(draft(settings, { jira: JIRA }));
      expect(settings.credentials()).toEqual(JIRA);
    });

    it("leaves unchanged Jira credentials alone, so the week isn't reloaded", async () => {
      const { settings, app } = await create((s) => s.setCredentials(JIRA));
      const set = vi.spyOn(settings, 'setCredentials');
      const clear = vi.spyOn(settings, 'clearCredentials');
      app.onSave(draft(settings, { jira: { ...JIRA } }));
      expect(set).not.toHaveBeenCalled();
      expect(clear).not.toHaveBeenCalled();
    });

    it('clears the Jira credentials when the token is cleared', async () => {
      const { settings, app } = await create((s) => s.setCredentials(JIRA));
      app.onSave(draft(settings, { jira: { ...JIRA, apiToken: '' } }));
      expect(settings.credentials()).toBeNull();
    });

    it('saves, keeps and clears the GitHub credentials', async () => {
      const { settings, app } = await create();
      app.onSave(draft(settings, { github: GITHUB }));
      expect(settings.githubCredentials()).toEqual(GITHUB);

      const set = vi.spyOn(settings, 'setGithubCredentials');
      app.onSave(draft(settings, { github: { ...GITHUB } }));
      expect(set).not.toHaveBeenCalled();

      app.onSave(draft(settings, { github: { ...GITHUB, token: '' } }));
      expect(settings.githubCredentials()).toBeNull();
    });

    it('reloads the week only when the Jira credentials changed', async () => {
      const { fixture, settings, app } = await create((s) => s.setCredentials(JIRA));
      const reads = () => jira.fetchMyWorklogs.mock.calls.length;
      const before = reads();
      expect(before).toBeGreaterThan(0);

      app.onSave(draft(settings, { settings: { ...settings.settings(), lunchMinutes: 30 } }));
      await settle(fixture);
      expect(reads()).toBe(before);

      app.onSave(draft(settings, { jira: { ...JIRA, apiToken: 'new-token' } }));
      await settle(fixture);
      expect(reads()).toBe(before + 1);
    });
  });

  describe('Microsoft 365', () => {
    const MOCK_GRAPH = {
      tenantId: '',
      clientId: '',
      graphUrl: 'http://localhost:3002/v1.0',
      accessToken: '',
      tokenUrl: '',
    };

    it('signs in to the mock when its Graph API URL is saved, and shows it next time', async () => {
      const { fixture, settings, app } = await create();
      settings.settingsOpen.set(true);
      await settle(fixture);
      expect(app.microsoftStatus()).toEqual({ kind: 'not-connected' });

      app.onSave(draft(settings, { settings: { ...settings.settings(), microsoft: MOCK_GRAPH } }));
      await settle(fixture);
      expect(TestBed.inject(MicrosoftAuthService).account()?.name).toBe('Mock User');
      expect(app.microsoftStatus()).toEqual({ kind: 'connected', name: 'Mock User' });

      settings.settingsOpen.set(true);
      await settle(fixture);
      const badges = root(fixture).querySelectorAll('.connection-head .badge');
      expect(badges[2].textContent!.trim()).toBe('Signed in as Mock User');
    });

    it('signs out of the previous account when the Graph API URL changes', async () => {
      const { fixture, settings, app } = await create((s) =>
        s.updateSettings({ microsoft: MOCK_GRAPH }),
      );
      expect(TestBed.inject(MicrosoftAuthService).account()).not.toBeNull();
      app.onSave(
        draft(settings, {
          settings: {
            ...settings.settings(),
            microsoft: {
              ...MOCK_GRAPH,
              graphUrl: 'https://graph.microsoft.com/v1.0',
              accessToken: '',
              tokenUrl: '',
            },
          },
        }),
      );
      await settle(fixture);
      expect(TestBed.inject(MicrosoftAuthService).account()).toBeNull();
      expect(app.microsoftStatus()).toEqual({ kind: 'not-connected' });
    });

    it('signs in and out from the buttons, showing errors on the badge', async () => {
      const { app } = await create();
      await app.onSignInMicrosoft(MOCK_GRAPH);
      expect(app.microsoftStatus()).toEqual({ kind: 'connected', name: 'Mock User' });
      await app.onSignOutMicrosoft();
      expect(app.microsoftStatus()).toEqual({ kind: 'not-connected' });

      await app.onSignInMicrosoft({
        ...MOCK_GRAPH,
        graphUrl: 'https://graph.microsoft.com/v1.0',
        accessToken: '',
        tokenUrl: '',
      });
      expect(app.microsoftStatus()).toEqual({
        kind: 'error',
        message: 'Enter the tenant ID and application (client) ID to sign in',
      });
    });
  });

  it('gives focus back to what opened settings when they close', async () => {
    const { fixture, settings, app } = await create((s) => s.setCredentials(JIRA));
    const gear = root(fixture).querySelector<HTMLButtonElement>('button[aria-label="Settings"]')!;
    document.body.appendChild(fixture.nativeElement as HTMLElement);
    try {
      gear.focus();
      gear.click();
      await settle(fixture);
      (root(fixture).querySelector('#jira-site') as HTMLInputElement).focus();
      expect(document.activeElement).not.toBe(gear);

      app.onSave(draft(settings));
      await settle(fixture);
      expect(root(fixture).querySelector('app-settings-dialog')).toBeNull();
      expect(document.activeElement).toBe(gear);
    } finally {
      (fixture.nativeElement as HTMLElement).remove();
    }
  });
});
