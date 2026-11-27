import {
  Component,
  computed,
  effect,
  input,
  output,
  signal,
  viewChild,
  type ElementRef,
} from '@angular/core';
import { Dialog } from '../dialog/dialog';
import { Icon } from '../icon/icon';
import { Segmented } from '../segmented/segmented';
import { TicketInput } from '../ticket-input/ticket-input';
import { draftFromInputs, type ConnectionStatus, type SettingsDraft } from './settings-draft';
import type { GithubCredentials, JiraCredentials, UserSettings } from '../../models/domain';
import { validateSettings } from '../../services/settings-validation';

const WORK_DAY_OPTIONS = [
  { value: '1', label: 'Mon' },
  { value: '2', label: 'Tue' },
  { value: '3', label: 'Wed' },
  { value: '4', label: 'Thu' },
  { value: '5', label: 'Fri' },
  { value: '6', label: 'Sat' },
  { value: '7', label: 'Sun' },
];

const THEME_OPTIONS = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

@Component({
  selector: 'app-settings-dialog',
  imports: [Dialog, Icon, Segmented, TicketInput],
  template: `
    <app-dialog [open]="open()" heading="Settings" (closed)="closed.emit()">
      <div dialog-body class="dialog-body">
        @if (draftReady()) {
          <div class="settings-layout">
            <nav class="settings-nav" aria-label="Settings sections">
              <a
                href="#s-connections"
                [attr.aria-current]="activeSection() === 'connections' ? 'true' : null"
                (click)="onNavClick('connections', $event)"
                >Connections</a
              >
              <a
                href="#s-week"
                [attr.aria-current]="activeSection() === 'week' ? 'true' : null"
                (click)="onNavClick('week', $event)"
                >Working week</a
              >
              <a
                href="#s-tickets"
                [attr.aria-current]="activeSection() === 'tickets' ? 'true' : null"
                (click)="onNavClick('tickets', $event)"
                >Tickets</a
              >
              <a
                href="#s-appearance"
                [attr.aria-current]="activeSection() === 'appearance' ? 'true' : null"
                (click)="onNavClick('appearance', $event)"
                >Appearance</a
              >
            </nav>
            <div>
              <section class="settings-section" id="s-connections" #connections>
                <h3>Connections</h3>

                <div class="connection">
                  <div class="connection-head">
                    <strong>Jira</strong>
                    <span
                      class="badge"
                      [class.badge-success]="jiraStatus().kind === 'connected'"
                      [class.badge-danger]="jiraStatus().kind === 'error'"
                    >
                      @if (jiraStatus().kind === 'connected') {
                        <app-icon name="check" />
                      }
                      {{ jiraStatusText() }}
                    </span>
                  </div>
                  <div class="field-grid">
                    <div class="field">
                      <label for="jira-site">Site</label>
                      <input
                        class="input"
                        id="jira-site"
                        [value]="draft()!.jira.host"
                        (input)="onJiraHostInput($event)"
                      />
                    </div>
                    <div class="field">
                      <label for="jira-email">Email</label>
                      <input
                        class="input"
                        id="jira-email"
                        [value]="draft()!.jira.email"
                        (input)="onJiraEmailInput($event)"
                      />
                    </div>
                  </div>
                  <div class="field">
                    <label for="jira-token">API token</label>
                    <input
                      class="input"
                      id="jira-token"
                      type="password"
                      [value]="draft()!.jira.apiToken"
                      (input)="onJiraTokenInput($event)"
                    />
                    <span class="field-hint"
                      >Saved in this browser only. Create one at id.atlassian.com → Security → API
                      tokens.</span
                    >
                  </div>
                  <div>
                    <button type="button" class="btn btn-sm" (click)="testJira.emit(draft()!.jira)">
                      Test connection
                    </button>
                  </div>
                </div>

                <div class="connection">
                  <div class="connection-head">
                    <strong>GitHub</strong>
                    <span
                      class="badge"
                      [class.badge-success]="githubStatus().kind === 'connected'"
                      [class.badge-danger]="githubStatus().kind === 'error'"
                    >
                      @if (githubStatus().kind === 'connected') {
                        <app-icon name="check" />
                      }
                      {{ githubStatusText() }}
                    </span>
                  </div>
                  <div class="field-grid">
                    <div class="field">
                      <label for="gh-api">API URL</label>
                      <input
                        class="input"
                        id="gh-api"
                        [value]="draft()!.github.apiUrl"
                        (input)="onGithubApiUrlInput($event)"
                      />
                    </div>
                    <div class="field">
                      <label for="gh-token">Token</label>
                      <input
                        class="input"
                        id="gh-token"
                        type="password"
                        [value]="draft()!.github.token"
                        (input)="onGithubTokenInput($event)"
                      />
                    </div>
                  </div>
                  <div class="field">
                    <label for="gh-orgs">Organisations</label>
                    <input
                      class="input"
                      id="gh-orgs"
                      [value]="githubOrgsText()"
                      placeholder="All repositories your token can see"
                      (input)="onGithubOrgsInput($event)"
                    />
                    <span class="field-hint"
                      >Optional. Comma-separated; leave empty to search every repository.</span
                    >
                  </div>
                  <div>
                    <button
                      type="button"
                      class="btn btn-sm"
                      (click)="testGithub.emit(draft()!.github)"
                    >
                      Test connection
                    </button>
                  </div>
                </div>
              </section>

              <section class="settings-section" id="s-week" #week>
                <h3>Working week</h3>
                <div class="field-grid">
                  <div class="field">
                    <label for="w-start">Start time</label>
                    <input
                      class="input"
                      id="w-start"
                      type="time"
                      step="900"
                      [value]="draft()!.settings.startTime"
                      [class.is-invalid]="validationErrors()['startTime'] !== undefined"
                      (input)="onStartTimeInput($event)"
                    />
                    @if (validationErrors()['startTime'] !== undefined) {
                      <span class="field-error">{{ validationErrors()['startTime'] }}</span>
                    }
                  </div>
                  <div class="field">
                    <label for="w-hours">Hours a day</label>
                    <input
                      class="input"
                      id="w-hours"
                      type="number"
                      step="0.25"
                      [value]="draft()!.settings.hoursPerDay"
                      [class.is-invalid]="validationErrors()['hoursPerDay'] !== undefined"
                      (input)="onHoursInput($event)"
                    />
                    @if (validationErrors()['hoursPerDay'] !== undefined) {
                      <span class="field-error">{{ validationErrors()['hoursPerDay'] }}</span>
                    }
                  </div>
                  <div class="field">
                    <label for="w-lunch">Lunch (minutes)</label>
                    <input
                      class="input"
                      id="w-lunch"
                      type="number"
                      step="15"
                      [value]="draft()!.settings.lunchMinutes"
                      [class.is-invalid]="validationErrors()['lunchMinutes'] !== undefined"
                      (input)="onLunchInput($event)"
                    />
                    @if (validationErrors()['lunchMinutes'] !== undefined) {
                      <span class="field-error">{{ validationErrors()['lunchMinutes'] }}</span>
                    }
                  </div>
                </div>
                <div class="field">
                  <span class="field-label">Working days</span>
                  <app-segmented
                    [options]="WORK_DAY_OPTIONS"
                    [value]="workDayValues()"
                    [multiple]="true"
                    label="Working days"
                    (valueChange)="onWorkDaysChange($event)"
                  />
                </div>
              </section>

              <section class="settings-section" id="s-tickets" #tickets>
                <h3>Tickets</h3>
                <div class="field-grid">
                  <div class="ticket-field">
                    <app-ticket-input
                      [value]="draft()!.settings.leaveIssueKey"
                      label="Leave ticket"
                      [error]="validationErrors()['leaveIssueKey'] ?? null"
                      (valueChange)="onLeaveTicketChange($event)"
                    />
                    <span class="field-hint">Annual and sick leave.</span>
                  </div>
                  <div class="ticket-field">
                    <app-ticket-input
                      [value]="draft()!.settings.generalIssueKey"
                      label="General work ticket"
                      [error]="validationErrors()['generalIssueKey'] ?? null"
                      (valueChange)="onGeneralTicketChange($event)"
                    />
                    <span class="field-hint">Used when there's no evidence.</span>
                  </div>
                  <div class="field">
                    <label for="t-tester">Tester field</label>
                    <input
                      class="input"
                      id="t-tester"
                      [value]="draft()!.settings.testerFieldName"
                      [class.is-invalid]="validationErrors()['testerFieldName'] !== undefined"
                      (input)="onTesterFieldInput($event)"
                    />
                    <span class="field-hint"
                      >Name of the Jira field that says who tests a ticket.</span
                    >
                    @if (validationErrors()['testerFieldName'] !== undefined) {
                      <span class="field-error">{{ validationErrors()['testerFieldName'] }}</span>
                    }
                  </div>
                </div>
              </section>

              <section class="settings-section" id="s-appearance" #appearance>
                <h3>Appearance</h3>
                <app-segmented
                  [options]="THEME_OPTIONS"
                  [value]="draft()!.settings.theme"
                  label="Theme"
                  (valueChange)="onThemeChange($event)"
                />
              </section>
            </div>
          </div>
        }
      </div>
      <div dialog-footer class="dialog-footer">
        <button type="button" class="btn" (click)="cancel()">Cancel</button>
        <button
          type="button"
          class="btn btn-primary"
          [disabled]="saveDisabled()"
          (click)="save.emit(draft()!)"
        >
          Save
        </button>
      </div>
    </app-dialog>
  `,
  styles: `
    .settings-layout {
      display: grid;
      grid-template-columns: 180px 1fr;
      gap: var(--space-6);
    }

    .settings-nav {
      display: grid;
      align-content: start;
      gap: 2px;
      position: sticky;
      top: 0;
    }

    .settings-nav a {
      padding: var(--space-2) var(--space-3);
      border-radius: var(--radius-sm);
      color: var(--text-muted);
      text-decoration: none;
    }

    .settings-nav a[aria-current='true'] {
      background: var(--accent-soft);
      color: var(--accent);
      font-weight: 500;
    }

    .settings-section {
      display: grid;
      gap: var(--space-4);
      padding-bottom: var(--space-6);
      margin-bottom: var(--space-6);
      border-bottom: 1px solid var(--border);
      min-width: 0;
    }

    .settings-section:last-child {
      border-bottom: 0;
    }

    .settings-section h3 {
      font-size: var(--text-lg);
      font-weight: 600;
    }

    .connection {
      display: grid;
      gap: var(--space-3);
      padding: var(--space-4);
      border: 1px solid var(--border);
      border-radius: var(--radius-md);
    }

    .connection-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-3);
      flex-wrap: wrap;
    }

    .connection-head strong {
      font-weight: 600;
    }

    .ticket-field {
      display: grid;
      gap: var(--space-1);
    }

    .ticket-field .field-hint {
      margin-top: calc(-1 * var(--space-2));
    }

    @media (max-width: 720px) {
      .settings-layout {
        grid-template-columns: minmax(0, 1fr);
      }

      .settings-nav {
        display: none;
      }
    }
  `,
})
export class SettingsDialog {
  readonly open = input.required<boolean>();
  readonly settings = input.required<UserSettings>();
  readonly credentials = input<JiraCredentials | null>(null);
  readonly githubCredentials = input<GithubCredentials | null>(null);
  readonly jiraStatus = input.required<ConnectionStatus>();
  readonly githubStatus = input.required<ConnectionStatus>();

  readonly save = output<SettingsDraft>();
  readonly closed = output<void>();
  /** Test connection: the Jira credentials as typed, not saved. */
  readonly testJira = output<JiraCredentials>();
  /** Test connection: the GitHub credentials as typed, not saved. */
  readonly testGithub = output<GithubCredentials>();

  readonly WORK_DAY_OPTIONS = WORK_DAY_OPTIONS;
  readonly THEME_OPTIONS = THEME_OPTIONS;
  private readonly connectionsSection = viewChild<ElementRef<HTMLElement>>('connections');
  private readonly weekSection = viewChild<ElementRef<HTMLElement>>('week');
  private readonly ticketsSection = viewChild<ElementRef<HTMLElement>>('tickets');
  private readonly appearanceSection = viewChild<ElementRef<HTMLElement>>('appearance');
  private readonly sections: Record<string, () => ElementRef<HTMLElement> | undefined> = {
    connections: this.connectionsSection,
    week: this.weekSection,
    tickets: this.ticketsSection,
    appearance: this.appearanceSection,
  };

  protected readonly draft = signal<SettingsDraft | null>(null);
  /** The organisations as typed, so the caret stays put; the draft holds them parsed. */
  protected readonly githubOrgsText = signal('');
  private readonly previousOpen = signal(false);
  readonly validationErrors = computed(() =>
    this.draft() === null ? {} : validateSettings(this.draft()!.settings),
  );
  readonly saveDisabled = computed(() => Object.keys(this.validationErrors()).length > 0);
  readonly activeSection = signal('connections');

  readonly workDayValues = computed(() =>
    this.draft() === null ? [] : this.draft()!.settings.workDays.map(String),
  );

  readonly draftReady = computed(() => this.draft() !== null);

  readonly jiraStatusText = computed(() => statusText(this.jiraStatus()));
  readonly githubStatusText = computed(() => statusText(this.githubStatus()));

  /** Re-initialise the local draft each time the dialog opens. */
  readonly initDraft = effect(() => {
    const open = this.open();
    const wasOpen = this.previousOpen();
    if (open && !wasOpen) {
      const draft = draftFromInputs(this.settings(), this.credentials(), this.githubCredentials());
      this.draft.set(draft);
      this.githubOrgsText.set(draft.settings.githubOrgs.join(', '));
      this.activeSection.set('connections');
    }
    this.previousOpen.set(open);
  });

  cancel(): void {
    this.closed.emit();
  }

  protected onNavClick(section: string, event: Event): void {
    event.preventDefault();
    this.activeSection.set(section);
    this.sections[section]?.()?.nativeElement.scrollIntoView({
      behavior: 'smooth',
      block: 'start',
    });
  }

  protected onJiraHostInput(event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.draft.update((d) => (d === null ? d : { ...d, jira: { ...d.jira, host: value } }));
  }

  protected onJiraEmailInput(event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.draft.update((d) => (d === null ? d : { ...d, jira: { ...d.jira, email: value } }));
  }

  protected onJiraTokenInput(event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.draft.update((d) => (d === null ? d : { ...d, jira: { ...d.jira, apiToken: value } }));
  }

  protected onGithubApiUrlInput(event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.draft.update((d) => (d === null ? d : { ...d, github: { ...d.github, apiUrl: value } }));
  }

  protected onGithubTokenInput(event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.draft.update((d) => (d === null ? d : { ...d, github: { ...d.github, token: value } }));
  }

  protected onGithubOrgsInput(event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.githubOrgsText.set(value);
    const orgs = value
      .split(',')
      .map((part) => part.trim())
      .filter((part) => part !== '');
    this.draft.update((d) =>
      d === null ? d : { ...d, settings: { ...d.settings, githubOrgs: orgs } },
    );
  }

  protected onStartTimeInput(event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.draft.update((d) =>
      d === null ? d : { ...d, settings: { ...d.settings, startTime: value } },
    );
  }

  protected onHoursInput(event: Event): void {
    const value = Number((event.target as HTMLInputElement).value);
    this.draft.update((d) =>
      d === null ? d : { ...d, settings: { ...d.settings, hoursPerDay: value } },
    );
  }

  protected onLunchInput(event: Event): void {
    const value = Number((event.target as HTMLInputElement).value);
    this.draft.update((d) =>
      d === null ? d : { ...d, settings: { ...d.settings, lunchMinutes: value } },
    );
  }

  protected onWorkDaysChange(values: string | string[]): void {
    if (!Array.isArray(values)) return;
    const days = values.map(Number);
    this.draft.update((d) =>
      d === null ? d : { ...d, settings: { ...d.settings, workDays: days } },
    );
  }

  protected onLeaveTicketChange(value: string): void {
    this.draft.update((d) =>
      d === null ? d : { ...d, settings: { ...d.settings, leaveIssueKey: value } },
    );
  }

  protected onGeneralTicketChange(value: string): void {
    this.draft.update((d) =>
      d === null ? d : { ...d, settings: { ...d.settings, generalIssueKey: value } },
    );
  }

  protected onTesterFieldInput(event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.draft.update((d) =>
      d === null ? d : { ...d, settings: { ...d.settings, testerFieldName: value } },
    );
  }

  protected onThemeChange(value: string | string[]): void {
    if (typeof value !== 'string') return;
    const theme = value as UserSettings['theme'];
    this.draft.update((d) => (d === null ? d : { ...d, settings: { ...d.settings, theme } }));
  }
}

function statusText(status: ConnectionStatus): string {
  switch (status.kind) {
    case 'checking':
      return 'Checking…';
    case 'connected':
      return `Connected as ${status.name}`;
    case 'not-connected':
      return 'Not connected';
    case 'error':
      return status.message;
  }
}
