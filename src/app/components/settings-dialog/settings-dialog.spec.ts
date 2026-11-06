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
  allocations: [],
  schedules: [],
  spreadPrefixes: ['MT'],
  weekAllocations: {},
  leaveIssueKey: 'LEAVE-1',
  placeholderIssueKey: '',
  githubOrgs: [],
  generalIssueKey: 'GEN-1',
  testerFieldName: 'Tester',
  meetingMappings: [],
  microsoft: { tenantId: '', clientId: '', graphUrl: 'https://graph.microsoft.com/v1.0' },
  theme: 'system',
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

@Component({
  template: `
    <app-settings-dialog
      [open]="true"
      [settings]="settings"
      [credentials]="credentials"
      [githubCredentials]="githubCredentials"
      [jiraStatus]="jiraStatus"
      [githubStatus]="githubStatus"
      [microsoftStatus]="microsoftStatus"
      (save)="onSave($event)"
      (closed)="onClosed()"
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
  microsoftStatus: ConnectionStatus = NOT_CONNECTED;
  saved: SettingsDraft | null = null;
  closedCount = 0;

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

  it('Forget removes a mapping from the local copy', () => {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.settings = {
      ...SETTINGS,
      meetingMappings: [
        {
          id: 'm1',
          subject: 'Standup',
          issueKey: 'OPS-1',
          updatedAt: '2026-11-01T09:00:00Z',
        },
      ],
    };
    fixture.detectChanges();

    const root = fixture.nativeElement as HTMLElement;
    const forgetButton = root.querySelector('button.btn-danger') as HTMLButtonElement;
    forgetButton.click();
    fixture.detectChanges();

    const rows = root.querySelectorAll('.mapping-row');
    expect(rows).toHaveLength(0);
  });

  it('Save emits the edited copy after a forget', () => {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.settings = {
      ...SETTINGS,
      meetingMappings: [
        {
          id: 'm1',
          subject: 'Standup',
          issueKey: 'OPS-1',
          updatedAt: '2026-11-01T09:00:00Z',
        },
      ],
    };
    fixture.detectChanges();

    const root = fixture.nativeElement as HTMLElement;
    const forgetButton = root.querySelector('button.btn-danger') as HTMLButtonElement;
    forgetButton.click();
    fixture.detectChanges();

    const saveButton = root.querySelector('button.btn-primary') as HTMLButtonElement;
    saveButton.click();
    fixture.detectChanges();

    const saved = fixture.componentInstance.saved;
    expect(saved).not.toBeNull();
    expect(saved!.settings.meetingMappings).toHaveLength(0);
  });
});
