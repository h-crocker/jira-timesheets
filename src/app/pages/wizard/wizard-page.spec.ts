import { TestBed } from '@angular/core/testing';
import { Component, signal } from '@angular/core';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import type { JiraWorklog } from '../../models/domain';
import { EvidenceService, type WeekEvidence } from '../../services/evidence.service';
import { SettingsService } from '../../services/settings.service';
import { storedDraft } from '../../wizard/wizard-draft';
import { SAVE_DELAY_MS } from '../../wizard/wizard-store';
import { WizardPage } from './wizard-page';

// jsdom has no <dialog> methods.
if (typeof HTMLDialogElement.prototype.showModal !== 'function') {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
}
if (typeof HTMLDialogElement.prototype.close !== 'function') {
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
    this.dispatchEvent(new Event('close'));
  };
}

const URL = '/week/2026-11-02/timesheet';

@Component({ template: '' })
class Elsewhere {}

const worklog: JiraWorklog = {
  id: '10001',
  issueKey: 'WEB-142',
  started: new Date(2026, 10, 3, 10),
  timeSpentSeconds: 3600,
  generated: false,
};

function evidence(overrides: Partial<WeekEvidence['status']> = {}): WeekEvidence {
  return {
    worklogs: [worklog],
    summaries: new Map(),
    jiraEvidence: [],
    inProgress: [],
    githubEvidence: [],
    unlinkedPulls: [],
    events: [],
    messages: [],
    status: {
      jira: { state: 'done' },
      github: { state: 'done' },
      outlook: { state: 'done' },
      teams: { state: 'done' },
      ...overrides,
    },
  };
}

describe('WizardPage', () => {
  let week: ReturnType<typeof signal<WeekEvidence>>;
  let evidenceService: {
    week: () => unknown;
    reload: ReturnType<typeof vi.fn>;
    retry: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    harness = undefined;
    localStorage.clear();
    week = signal(evidence());
    evidenceService = { week: () => week, reload: vi.fn(), retry: vi.fn() };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'week/:weekKey/timesheet', component: WizardPage },
          { path: 'elsewhere', component: Elsewhere },
          { path: '', component: Elsewhere },
        ]),
        { provide: EvidenceService, useValue: evidenceService },
      ],
    });
    TestBed.inject(SettingsService).updateSettings({ leaveIssueKey: 'LEAVE-1' });
  });

  let harness: RouterTestingHarness | undefined;

  async function open() {
    harness ??= await RouterTestingHarness.create();
    const page = harness;
    await page.navigateByUrl(URL);
    await page.fixture.whenStable();
    const el = page.routeNativeElement as HTMLElement;
    const click = async (selector: string, text?: string) => {
      const button = Array.from(el.querySelectorAll<HTMLElement>(selector)).find(
        (b) => text === undefined || b.textContent?.trim() === text,
      );
      if (button === undefined) throw new Error(`No ${selector} ${text ?? ''}`);
      button.click();
      await page.fixture.whenStable();
    };
    return { harness: page, el, click };
  }

  const current = (el: HTMLElement) =>
    el.querySelector('.step[aria-current="step"]')?.getAttribute('aria-label');

  it('shows the header, step 1 and the preview', async () => {
    const { el } = await open();
    expect(el.querySelector('.wizard-title')?.textContent).toContain('Do my timesheet');
    expect(el.querySelector('.wizard-title')?.textContent).toContain('2 – 6 Nov 2026');
    expect(current(el)).toBe('Time off');
    expect(el.querySelector('h2')?.textContent).toBe('Any time off this week?');
    expect(el.querySelectorAll('app-time-off-step .row')).toHaveLength(5);
    expect(el.querySelector('.cal.cal-compact')).not.toBeNull();
    expect(el.querySelectorAll('.cal-event.ev-logged')).toHaveLength(1);
    expect(el.querySelector('.wizard-nav .btn-primary')?.textContent?.trim()).toBe(
      'Next: Meetings',
    );
    expect((el.querySelector('.wizard-nav .btn') as HTMLButtonElement).disabled).toBe(true);
  });

  it('moves with Next and Back', async () => {
    const { el, click } = await open();
    await click('.wizard-nav .btn-primary');
    expect(current(el)).toBe('Meetings');
    expect(el.querySelector('h2')?.textContent).toBe('Which meetings did you go to?');
    expect(el.querySelector('.wizard-nav .btn-primary')?.textContent?.trim()).toBe(
      'Next: General work',
    );
    expect(el.querySelector('.step.is-done')?.getAttribute('aria-label')).toBe('Time off');

    await click('.wizard-nav .btn', 'Back');
    expect(current(el)).toBe('Time off');
  });

  it('jumps to a step from the stepper', async () => {
    const { el, click } = await open();
    await click('.step[aria-label="Ticket work"]');
    expect(current(el)).toBe('Ticket work');
    expect(el.querySelector('.wizard-nav .btn-primary')?.textContent?.trim()).toBe('Next: Review');
  });

  it('shows leave in the preview when you choose Day off', async () => {
    const { el, click } = await open();
    await click('[aria-label="Tuesday"] button', 'Day off');
    const leave = el.querySelectorAll('.cal-event.ev-leave');
    expect(leave).toHaveLength(3);
    expect(leave[0].textContent).toContain('LEAVE-1');
  });

  it('restores the step and answers after a reload', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const first = await open();
      await first.click('[aria-label="Friday"] button', 'Afternoon off');
      await first.click('.step[aria-label="General work"]');
      vi.advanceTimersByTime(SAVE_DELAY_MS);
      await first.harness.fixture.whenStable();
      expect(storedDraft('2026-11-02')?.step).toBe(3);
      expect(first.el.querySelector('.draft-status')?.classList).not.toContain('is-hidden');
      // Leaving the page and coming back builds a new page and store, as a reload does.
      await first.harness.navigateByUrl('/elsewhere');
    } finally {
      vi.useRealTimers();
    }

    const second = await open();
    expect(current(second.el)).toBe('General work');
    await second.click('.step[aria-label="Time off"]');
    expect(
      second.el.querySelector('[aria-label="Friday"] [aria-pressed="true"]')?.textContent?.trim(),
    ).toBe('Afternoon off');
  });

  it('goes back to home on the week', async () => {
    const { harness, click } = await open();
    await click('.wizard-header .btn', 'Week');
    expect(TestBed.inject(Router).url).toBe('/?week=2026-11-02');
    expect(harness.routeNativeElement?.querySelector('.wizard')).toBeNull();
  });

  it('discards the draft from the dialog', async () => {
    const { el, click } = await open();
    await click('[aria-label="Monday"] button', 'Day off');
    await click('.header-actions .btn', 'Discard draft');
    expect(el.querySelector('dialog')?.textContent).toContain(
      'Your answers for this week will be lost. Nothing in Jira changes.',
    );
    expect(el.querySelector('dialog')?.open).toBe(true);
    await click('dialog .btn-danger', 'Discard');
    expect(el.querySelector('dialog')?.open).toBe(false);
    expect(el.querySelectorAll('.cal-event.ev-leave')).toHaveLength(0);
    expect(storedDraft('2026-11-02')).toBeNull();
  });

  it('lists sources while they load, with Retry for one that failed', async () => {
    week.set(
      evidence({ github: { state: 'loading' }, teams: { state: 'error', message: 'Timed out' } }),
    );
    const { el, click } = await open();
    const items = Array.from(el.querySelectorAll('.check-item')).map((i) =>
      i.textContent?.replace(/\s+/g, ' ').trim(),
    );
    expect(items).toEqual([
      'Jira · Done',
      'GitHub · Reading…',
      'Outlook · Done',
      "Teams · Couldn't read: Timed out Retry",
    ]);
    await click('.check-item .btn', 'Retry');
    expect(evidenceService.retry).toHaveBeenCalledWith(new Date(2026, 10, 2), 'teams');

    await click('.icon-btn[aria-label="Reload data"]');
    expect(evidenceService.reload).toHaveBeenCalled();
  });

  it("says a step's source isn't connected and lets you carry on", async () => {
    week.set(evidence({ outlook: { state: 'not-connected' }, teams: { state: 'loading' } }));
    const { el, click } = await open();
    await click('.step[aria-label="Meetings"]');
    expect(el.querySelector('.banner')?.textContent).toContain("Outlook isn't connected");
    await click('.banner .btn', 'Open settings');
    expect(TestBed.inject(SettingsService).settingsOpen()).toBe(true);
    TestBed.inject(SettingsService).settingsOpen.set(false);

    await click('.wizard-nav .btn-primary');
    expect(current(el)).toBe('General work');
    expect(el.textContent).toContain('Waiting for Teams…');
  });

  it('needs a ticket for each ticked meeting before Next, and remembers it on Next', async () => {
    week.set({
      ...evidence(),
      events: [
        {
          id: 'evt-standup',
          subject: 'Daily stand-up',
          start: new Date(2026, 10, 4, 9, 30),
          end: new Date(2026, 10, 4, 9, 45),
          isAllDay: false,
          isCancelled: false,
          showAs: 'busy',
          response: 'accepted',
          seriesId: 'series-standup',
          organizerName: 'Sam Example',
        },
      ],
    });
    const { el, click, harness } = await open();
    await click('.step[aria-label="Meetings"]');
    const next = el.querySelector('.wizard-nav .btn-primary') as HTMLButtonElement;
    expect(next.disabled).toBe(true);
    expect(next.title).toBe('Choose a ticket for 1 meeting');
    expect(el.querySelector('.wizard-nav .nav-hint')?.textContent?.trim()).toBe(
      'Choose a ticket for 1 meeting',
    );
    expect(el.querySelectorAll('.cal-event.ev-meeting')).toHaveLength(1);

    const ticket = el.querySelector('app-meetings-step .row-controls input') as HTMLInputElement;
    ticket.value = 'ops-12';
    ticket.dispatchEvent(new Event('input'));
    await harness.fixture.whenStable();
    expect(next.disabled).toBe(false);
    expect(el.querySelector('.wizard-nav .nav-hint')).toBeNull();

    await click('.wizard-nav .btn-primary');
    expect(current(el)).toBe('General work');
    expect(TestBed.inject(SettingsService).settings().meetingMappings).toMatchObject([
      { seriesId: 'series-standup', subject: 'Daily stand-up', issueKey: 'OPS-12' },
    ]);
  });
});
