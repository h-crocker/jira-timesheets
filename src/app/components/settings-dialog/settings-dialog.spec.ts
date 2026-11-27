import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { SettingsDialog } from './settings-dialog';
import type { UserSettings, JiraCredentials, GithubCredentials } from '../../models/domain';
import type { ConnectionStatus, SettingsDraft } from './settings-draft';

const SETTINGS: UserSettings = {
  startTime: '09:00',
  hoursPerDay: 7.5,
  lunchMinutes: 60,
  workDays: [1, 2, 3, 4, 5],
  leaveIssueKey: 'LEAVE-1',
  githubOrgs: [],
  generalIssueKey: 'GEN-1',
  testerFieldName: 'Tester',
  theme: 'system',
  meetings: [],
};

const CREDENTIALS: JiraCredentials = {
  host: 'https://example.atlassian.net',
  email: 'dev@example.com',
  apiToken: 'test-token',
};

const GITHUB: GithubCredentials = {
  token: 'gh-token',
  apiUrl: 'https://api.github.com',
};

const NOT_CONNECTED: ConnectionStatus = { kind: 'not-connected' };

// jsdom has no <dialog> methods or scrollIntoView.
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
if (typeof Element.prototype.scrollIntoView !== 'function') {
  Element.prototype.scrollIntoView = function () {
    // Not laid out in jsdom.
  };
}

@Component({
  template: `
    <app-settings-dialog
      [open]="true"
      [settings]="settings"
      [credentials]="credentials"
      [githubCredentials]="githubCredentials"
      [jiraStatus]="jiraStatus"
      [githubStatus]="githubStatus"
      (save)="onSave($event)"
      (closed)="onClosed()"
      (testJira)="testedJira = $event"
      (testGithub)="testedGithub = $event"
    />
  `,
  imports: [SettingsDialog],
})
class Host {
  settings = SETTINGS;
  credentials = CREDENTIALS;
  githubCredentials = GITHUB;
  jiraStatus: ConnectionStatus = NOT_CONNECTED;
  githubStatus: ConnectionStatus = NOT_CONNECTED;
  saved: SettingsDraft | null = null;
  closedCount = 0;
  testedJira: JiraCredentials | null = null;
  testedGithub: GithubCredentials | null = null;

  onSave(draft: SettingsDraft): void {
    this.saved = draft;
  }

  onClosed(): void {
    this.closedCount++;
  }
}

describe('SettingsDialog', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [Host],
    });
  });

  it('disables Save with an invalid start time', () => {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const saveButton = root.querySelector('button.btn-primary') as HTMLButtonElement;
    // The default start time is valid, so Save should be enabled.
    expect(saveButton.disabled).toBe(false);

    // Set an invalid start time (not on the quarter hour).
    const startTimeInput = root.querySelector('#w-start') as HTMLInputElement;
    startTimeInput.value = '09:10';
    startTimeInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    expect(saveButton.disabled).toBe(true);
    // The error message should be visible.
    const error = root.querySelector('.field-error');
    expect(error).toBeTruthy();
    expect(error!.textContent).toContain('quarter hour');
  });

  it('Cancel emits closed', () => {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    // Allow the effect to run and initialize the draft.
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const cancelButton = Array.from(root.querySelectorAll('button.btn')).find(
      (btn) => btn.textContent?.trim() === 'Cancel',
    ) as HTMLButtonElement;
    expect(cancelButton).toBeTruthy();
    cancelButton.click();
    fixture.detectChanges();
    expect(fixture.componentInstance.closedCount).toBe(1);
  });

  it('Save emits the edited copy', () => {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;

    // Change the start time to a valid value.
    const startTimeInput = root.querySelector('#w-start') as HTMLInputElement;
    startTimeInput.value = '10:00';
    startTimeInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    const saveButton = root.querySelector('button.btn-primary') as HTMLButtonElement;
    saveButton.click();
    fixture.detectChanges();

    const saved = fixture.componentInstance.saved;
    expect(saved).not.toBeNull();
    expect(saved!.settings.startTime).toBe('10:00');
    // The rest of the settings should be unchanged.
    expect(saved!.settings.hoursPerDay).toBe(7.5);
    expect(saved!.settings.lunchMinutes).toBe(60);
    expect(saved!.jira).toEqual(CREDENTIALS);
    expect(saved!.github).toEqual(GITHUB);
  });

  it('has only the Jira and GitHub connections, and the leave and general work tickets', () => {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const fields = Array.from(root.querySelectorAll('#s-tickets .ticket-field'));
    expect(fields.map((field) => field.querySelector('label')?.textContent)).toEqual([
      'Leave ticket',
      'General work ticket',
    ]);
    expect(
      Array.from(root.querySelectorAll('.connection-head strong')).map((s) => s.textContent),
    ).toEqual(['Jira', 'GitHub']);
    expect(Array.from(root.querySelectorAll('.settings-nav a')).map((a) => a.textContent)).toEqual([
      'Connections',
      'Working week',
      'Tickets',
      'Appearance',
    ]);
    expect(root.querySelector('input[type="file"]')).toBeNull();
  });

  function render(configure?: (host: Host) => void) {
    const fixture = TestBed.createComponent(Host);
    configure?.(fixture.componentInstance);
    fixture.detectChanges();
    fixture.detectChanges();
    return fixture;
  }

  function type(root: HTMLElement, selector: string, value: string) {
    const input = root.querySelector(selector) as HTMLInputElement;
    input.value = value;
    input.dispatchEvent(new Event('input'));
  }

  function button(root: HTMLElement, text: string, within: ParentNode = root) {
    return Array.from(within.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === text,
    ) as HTMLButtonElement;
  }

  it('renders its body and footer inside the dialog', () => {
    const fixture = render();
    const dialog = (fixture.nativeElement as HTMLElement).querySelector('dialog.dialog')!;
    expect(dialog).toBeTruthy();
    expect(dialog.querySelector('h2')!.textContent).toBe('Settings');
    expect(dialog.querySelector('.dialog-body #jira-site')).toBeTruthy();
    expect(dialog.querySelector('.dialog-body #w-start')).toBeTruthy();
    const footer = dialog.querySelector('.dialog-footer')!;
    expect(button(footer as HTMLElement, 'Save', footer)).toBeTruthy();
    expect(button(footer as HTMLElement, 'Cancel', footer)).toBeTruthy();
  });

  it('Test connection sends the Jira values as typed, without saving', () => {
    const fixture = render();
    const root = fixture.nativeElement as HTMLElement;
    type(root, '#jira-site', 'https://other.atlassian.net');
    type(root, '#jira-email', 'other@example.com');
    type(root, '#jira-token', 'typed-token');
    fixture.detectChanges();
    const jira = root.querySelectorAll('.connection')[0] as HTMLElement;
    button(root, 'Test connection', jira).click();
    expect(fixture.componentInstance.testedJira).toEqual({
      host: 'https://other.atlassian.net',
      email: 'other@example.com',
      apiToken: 'typed-token',
    });
    expect(fixture.componentInstance.saved).toBeNull();
  });

  it('Test connection sends the GitHub values as typed, without saving', () => {
    const fixture = render();
    const root = fixture.nativeElement as HTMLElement;
    type(root, '#gh-api', 'http://localhost:3001');
    type(root, '#gh-token', 'typed-token');
    fixture.detectChanges();
    const github = root.querySelectorAll('.connection')[1] as HTMLElement;
    button(root, 'Test connection', github).click();
    expect(fixture.componentInstance.testedGithub).toEqual({
      apiUrl: 'http://localhost:3001',
      token: 'typed-token',
    });
    expect(fixture.componentInstance.saved).toBeNull();
  });

  it('shows a connected status with the check icon and an error as badge-danger', () => {
    const fixture = render((host) => {
      host.jiraStatus = { kind: 'connected', name: 'Developer' };
      host.githubStatus = { kind: 'error', message: 'GitHub request failed: 401' };
    });
    const badges = (fixture.nativeElement as HTMLElement).querySelectorAll(
      '.connection-head .badge',
    );
    expect(badges[0].classList).toContain('badge-success');
    expect(badges[0].textContent!.trim()).toBe('Connected as Developer');
    expect(badges[0].querySelector('use')!.getAttribute('href')).toBe('#i-check');
    expect(badges[1].classList).toContain('badge-danger');
    expect(badges[1].classList).not.toContain('badge-error');
    expect(badges[1].querySelector('use')).toBeNull();
  });

  it('scrolls to a section from the nav and marks it current', () => {
    const fixture = render();
    const root = fixture.nativeElement as HTMLElement;
    const scrolled: Element[] = [];
    const spy = vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(function (
      this: Element,
    ) {
      scrolled.push(this);
    });
    try {
      (root.querySelector('a[href="#s-tickets"]') as HTMLAnchorElement).click();
      fixture.detectChanges();
    } finally {
      spy.mockRestore();
    }
    expect(scrolled.map((element) => element.id)).toEqual(['s-tickets']);
    expect(root.querySelector('a[href="#s-tickets"]')!.getAttribute('aria-current')).toBe('true');
  });

  it('keeps the organisations as typed and saves them parsed', () => {
    const fixture = render();
    const root = fixture.nativeElement as HTMLElement;
    type(root, '#gh-orgs', 'acme, ');
    fixture.detectChanges();
    expect((root.querySelector('#gh-orgs') as HTMLInputElement).value).toBe('acme, ');
    type(root, '#gh-orgs', 'acme, tools');
    fixture.detectChanges();
    (root.querySelector('.dialog-footer .btn-primary') as HTMLButtonElement).click();
    expect(fixture.componentInstance.saved!.settings.githubOrgs).toEqual(['acme', 'tools']);
  });
});
