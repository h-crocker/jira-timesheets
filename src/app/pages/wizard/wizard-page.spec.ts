import { TestBed } from '@angular/core/testing';
import { Component, signal } from '@angular/core';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { By } from '@angular/platform-browser';
import { SaveDialog } from '../../components/save-dialog/save-dialog';
import { WeekCalendarComponent } from '../../components/week-calendar/week-calendar';
import type { JiraWorklog, ScheduledMeeting } from '../../models/domain';
import { EvidenceService, type WeekEvidence } from '../../services/evidence.service';
import { JiraIntegrationService } from '../../services/jira-integration.service';
import { JiraWriteError, type WorklogWriter } from '../../services/save-queue';
import { SettingsService } from '../../services/settings.service';
import { freshDraft, storedDraft } from '../../wizard/wizard-draft';
import { SAVE_DELAY_MS, TICKET_CHECK_DELAY_MS } from '../../wizard/wizard-store';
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
    pullTitles: new Map(),
    status: { jira: { state: 'done' }, github: { state: 'done' }, ...overrides },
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
          { path: 'schedule', component: Elsewhere },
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
      evidence({ github: { state: 'loading' }, jira: { state: 'error', message: 'Timed out' } }),
    );
    const { el, click } = await open();
    const items = Array.from(el.querySelectorAll('.check-item')).map((i) =>
      i.textContent?.replace(/\s+/g, ' ').trim(),
    );
    expect(items).toEqual(["Jira · Couldn't read: Timed out Retry", 'GitHub · Reading…']);
    await click('.check-item .btn', 'Retry');
    expect(evidenceService.retry).toHaveBeenCalledWith(new Date(2026, 10, 2), 'jira');

    await click('.icon-btn[aria-label="Reload data"]');
    expect(evidenceService.reload).toHaveBeenCalled();
  });

  it('asks for a leave ticket when leave is planned without one (D20)', async () => {
    TestBed.inject(SettingsService).updateSettings({ leaveIssueKey: '' });
    const { el, click } = await open();
    expect(el.querySelector('app-time-off-step .banner')).toBeNull();
    await click('[aria-label="Tuesday"] button', 'Day off');
    await click('app-time-off-step .banner .btn', 'Open settings');
    expect(TestBed.inject(SettingsService).settingsOpen()).toBe(true);
    TestBed.inject(SettingsService).settingsOpen.set(false);
  });

  it('shows step 2 empty with no meetings, waiting for nothing', async () => {
    week.set(evidence({ github: { state: 'loading' } }));
    const { el, click } = await open();
    await click('.step[aria-label="Meetings"]');
    expect(el.querySelector('h2')?.textContent).toBe('Which meetings did you go to?');
    expect(el.textContent).toContain('No meetings in your schedule this week.');
    expect(el.querySelector('.wizard-panel .banner')).toBeNull();
    expect(el.textContent).not.toContain('Waiting for');
    expect(el.querySelectorAll('.cal-event.ev-meeting')).toHaveLength(0);
    expect((el.querySelector('.wizard-nav .btn-primary') as HTMLButtonElement).disabled).toBe(
      false,
    );

    await click('.wizard-nav .btn-primary');
    expect(current(el)).toBe('General work');
    expect(el.textContent).not.toContain('Waiting for');
    await click('.wizard-nav .btn-primary');
    expect(current(el)).toBe('Ticket work');
    expect(el.textContent).toContain('Waiting for GitHub…');
  });

  const standup: ScheduledMeeting = {
    id: 'standup',
    title: 'Daily stand-up',
    issueKey: 'NOPE-9',
    start: '09:30',
    end: '09:45',
    repeat: { kind: 'daily' },
    startsOn: '2026-01-05',
    endsOn: '',
  };

  /** Fills a field of the open meeting form by its label. */
  function meetingField(el: HTMLElement, label: string) {
    const id = Array.from(el.ownerDocument.querySelectorAll('app-meeting-form label'))
      .find((l) => l.textContent?.trim() === label)
      ?.getAttribute('for');
    return el.ownerDocument.querySelector(`#${id}`) as HTMLInputElement | HTMLSelectElement;
  }

  it("holds Next while a ticked meeting's ticket isn't in Jira", async () => {
    const settings = TestBed.inject(SettingsService);
    settings.setCredentials({ email: 'me@example.com', apiToken: 'x', host: 'example.test' });
    settings.saveMeeting(standup);
    vi.spyOn(TestBed.inject(JiraIntegrationService), 'fetchIssueSummaries').mockResolvedValue(
      new Map(),
    );
    const { el, click, harness } = await open();
    await click('.step[aria-label="Meetings"]');
    expect(el.querySelectorAll('app-meetings-step .meeting-item')).toHaveLength(5);
    expect(el.querySelectorAll('.cal-event.ev-meeting')).toHaveLength(5);
    await new Promise((resolve) => setTimeout(resolve, TICKET_CHECK_DELAY_MS + 50));
    await harness.fixture.whenStable();

    const next = el.querySelector('.wizard-nav .btn-primary') as HTMLButtonElement;
    expect(next.disabled).toBe(true);
    expect(next.title).toBe('Fix the ticket for 5 meetings');
    expect(el.querySelector('.wizard-nav .nav-hint')?.textContent?.trim()).toBe(
      'Fix the ticket for 5 meetings',
    );
    expect(el.querySelectorAll('app-meetings-step .field-error')).toHaveLength(5);

    const boxes = el.querySelectorAll<HTMLInputElement>('app-meetings-step .meeting-item input');
    for (const box of Array.from(boxes).slice(1)) {
      box.checked = false;
      box.dispatchEvent(new Event('change'));
    }
    await harness.fixture.whenStable();
    expect(next.title).toBe('Fix the ticket for 1 meeting');
    expect(el.querySelectorAll('.cal-event.ev-meeting')).toHaveLength(1);
    boxes[0].checked = false;
    boxes[0].dispatchEvent(new Event('change'));
    await harness.fixture.whenStable();
    expect(next.disabled).toBe(false);
    expect(el.querySelector('.wizard-nav .nav-hint')).toBeNull();
    await new Promise((resolve) => setTimeout(resolve, SAVE_DELAY_MS + 50));
    expect(storedDraft('2026-11-02')?.untickedMeetings).toHaveLength(5);
  });

  it('adds a one-off meeting from step 2, for this week only', async () => {
    TestBed.inject(SettingsService).saveMeeting({ ...standup, issueKey: 'OPS-12' });
    const { el, click, harness } = await open();
    await click('.step[aria-label="Meetings"]');
    await click('app-meetings-step .meeting-foot .btn', 'Add meeting');
    const doc = el.ownerDocument;
    const dialog = doc.querySelector('app-dialog dialog[open]') as HTMLDialogElement;
    expect(dialog.querySelector('h2')?.textContent).toBe('Add meeting');
    expect((meetingField(el, 'Repeats') as HTMLSelectElement).value).toBe('none');
    const set = async (label: string, value: string, event = 'input') => {
      const field = meetingField(el, label);
      field.value = value;
      field.dispatchEvent(new Event(event));
      await harness.fixture.whenStable();
    };
    await set('Title', 'Design review');
    await set('Ticket', 'web-151');
    await set('Date', '2026-11-05', 'change');
    await set('From', '11:00', 'change');
    await set('To', '11:30', 'change');
    (dialog.querySelector('.dialog-footer .btn-primary') as HTMLButtonElement).click();
    await harness.fixture.whenStable();

    expect(doc.querySelector('app-dialog dialog[open]')).toBeNull();
    const titles = Array.from(el.querySelectorAll('app-meetings-step .row-title')).map((t) =>
      t.textContent?.trim(),
    );
    expect(titles.filter((t) => t === 'Design review')).toHaveLength(1);
    expect(el.textContent).toContain('This week only');
    expect(TestBed.inject(SettingsService).settings().meetings).toHaveLength(1);
  });

  it('deletes a recurring meeting from step 2 after asking', async () => {
    TestBed.inject(SettingsService).saveMeeting({ ...standup, issueKey: 'OPS-12' });
    const { el, click, harness } = await open();
    await click('.step[aria-label="Meetings"]');
    await click('app-meetings-step .meeting-actions .btn');
    const doc = el.ownerDocument;
    const form = doc.querySelector('app-dialog dialog[open]') as HTMLDialogElement;
    expect(form.querySelector('h2')?.textContent).toBe('Edit meeting');
    expect(form.textContent).toContain('Changes apply to every week.');
    (form.querySelector('.dialog-footer-start') as HTMLButtonElement).click();
    await harness.fixture.whenStable();

    const confirm = doc.querySelector('app-dialog dialog[open]') as HTMLDialogElement;
    expect(confirm.querySelector('h2')?.textContent).toBe('Delete Daily stand-up?');
    expect(confirm.textContent).toContain('It won’t be added to any week again');
    (confirm.querySelector('.btn-danger') as HTMLButtonElement).click();
    await harness.fixture.whenStable();
    expect(TestBed.inject(SettingsService).settings().meetings).toEqual([]);
    expect(el.textContent).toContain('No meetings in your schedule this week.');
  });

  it('edits a recurring meeting from step 2 without offering "Doesn\'t repeat" (D29)', async () => {
    TestBed.inject(SettingsService).saveMeeting({ ...standup, issueKey: 'OPS-12' });
    const { el, click, harness } = await open();
    await click('.step[aria-label="Meetings"]');
    await click('app-meetings-step .meeting-actions .btn');
    const doc = el.ownerDocument;
    const form = doc.querySelector('app-dialog dialog[open]') as HTMLDialogElement;
    const repeat = meetingField(el, 'Repeats') as HTMLSelectElement;
    expect(repeat.value).toBe('daily');
    expect(Array.from(repeat.options).map((o) => o.value)).toEqual([
      'daily',
      'weekly',
      'every2',
      'every4',
      'monthly',
    ]);
    const title = meetingField(el, 'Title') as HTMLInputElement;
    title.value = 'Stand-up';
    title.dispatchEvent(new Event('input'));
    await harness.fixture.whenStable();
    (form.querySelector('.dialog-footer .btn-primary') as HTMLButtonElement).click();
    await harness.fixture.whenStable();

    expect(TestBed.inject(SettingsService).settings().meetings).toEqual([
      { ...standup, issueKey: 'OPS-12', title: 'Stand-up' },
    ]);
    expect(el.textContent).not.toContain('This week only');
  });

  it('opens the Schedule page for this week from step 2', async () => {
    const { click } = await open();
    await click('.step[aria-label="Meetings"]');
    await click('app-meetings-step .meeting-foot a');
    expect(TestBed.inject(Router).url).toBe('/schedule?week=2026-11-02');
  });

  it('adds other work in step 3 with the form, or by drawing on the preview', async () => {
    TestBed.inject(SettingsService).updateSettings({ generalIssueKey: 'GEN-1' });
    const { el, click, harness } = await open();
    await click('.step[aria-label="General work"]');
    expect(el.querySelector('h2')?.textContent).toBe('What else did you do?');
    const input = (label: string) => {
      const id = Array.from(el.querySelectorAll('app-work-form label'))
        .find((l) => l.textContent?.trim() === label)
        ?.getAttribute('for');
      return el.querySelector(`#${id}`) as HTMLInputElement | HTMLSelectElement;
    };
    const set = async (label: string, value: string) => {
      const field = input(label);
      field.value = value;
      field.dispatchEvent(new Event(field instanceof HTMLSelectElement ? 'change' : 'input'));
      await harness.fixture.whenStable();
    };

    // Overlapping the worklog (Tue 10:00–11:00): not added.
    await click('app-general-work-step .btn', 'Add work');
    await set('Day', '2026-11-03');
    await set('From', '10:30');
    await set('To', '11:30');
    await click('app-work-form .btn-primary', 'Add');
    expect(el.querySelector('app-work-form [role=alert]')?.textContent?.trim()).toBe(
      'Overlaps WEB-142 at 10:00–11:00',
    );
    await set('From', '14:00');
    await set('To', '15:00');
    await set('Description', 'Security training');
    await click('app-work-form .btn-primary', 'Add');
    expect(el.querySelector('app-work-form')).toBeNull();
    expect(el.querySelector('app-general-work-step .row-title')?.textContent).toBe(
      'Security training',
    );
    expect(el.querySelectorAll('.cal-event.ev-general')).toHaveLength(1);

    // Drawing a block opens the form with its day and times.
    const calendar = harness.fixture.debugElement.query(By.directive(WeekCalendarComponent));
    expect(calendar.componentInstance.creatable()).toBe(true);
    calendar.componentInstance.rangeSelected.emit({
      start: new Date(2026, 10, 5, 16, 30),
      end: new Date(2026, 10, 5, 17),
    });
    await harness.fixture.whenStable();
    expect(input('Day').value).toBe('2026-11-05');
    expect(input('From').value).toBe('16:30');
    expect(input('To').value).toBe('17:00');
    expect((el.querySelector('app-work-form .input[list]') as HTMLInputElement).value).toBe(
      'GEN-1',
    );
    await click('app-work-form .btn-primary', 'Add');
    expect(el.querySelectorAll('.cal-event.ev-general')).toHaveLength(2);
    await new Promise((resolve) => setTimeout(resolve, SAVE_DELAY_MS));
    expect(storedDraft('2026-11-02')?.otherWork.map((e) => e.kind)).toEqual([
      'Training',
      'Training',
    ]);
  });

  it('shows ticket work in step 4, adds time by drawing, and estimates the rest', async () => {
    TestBed.inject(SettingsService).updateSettings({ generalIssueKey: 'GEN-1' });
    week.set({
      ...evidence(),
      githubEvidence: [
        {
          id: 'gh:acme/web#1:commit:a',
          issueKey: 'WEB-1',
          at: new Date(2026, 10, 2, 11),
          kind: 'commit',
          label: 'Commit · card list',
        },
      ],
      pullTitles: new Map([['acme/web#1', 'Card list']]),
      inProgress: [{ key: 'WEB-160', summary: 'Address autocomplete' }],
    });
    const { el, click, harness } = await open();
    await click('.step[aria-label="Ticket work"]');
    expect(el.querySelector('h2')?.textContent).toBe('Your ticket work');
    expect(el.querySelector('app-ticket-work-step .ticket-card .key')?.textContent).toBe('WEB-1');
    expect(el.querySelectorAll('.cal-event.ev-ticket').length).toBeGreaterThan(0);
    expect(el.querySelectorAll('.cal-event.ev-none').length).toBeGreaterThan(0);

    // Add time on an idle ticket opens the form with it filled in.
    await click('app-ticket-work-step .btn', 'Add time');
    const ticket = () => el.querySelector('app-work-form .input[list]') as HTMLInputElement;
    expect(ticket().value).toBe('WEB-160');
    await click('app-work-form .btn', 'Cancel');

    // Drawing opens the form with no ticket: you choose it.
    const calendar = harness.fixture.debugElement.query(By.directive(WeekCalendarComponent));
    expect(calendar.componentInstance.creatable()).toBe(true);
    calendar.componentInstance.rangeSelected.emit({
      start: new Date(2026, 10, 5, 16, 30),
      end: new Date(2026, 10, 5, 17),
    });
    await harness.fixture.whenStable();
    expect(ticket().value).toBe('');
    ticket().value = 'WEB-160';
    ticket().dispatchEvent(new Event('input'));
    await harness.fixture.whenStable();
    await click('app-work-form .btn-primary', 'Add');
    expect(el.querySelector('app-work-form')).toBeNull();
    expect(el.querySelector('[data-item-id="pin:p1"]')).not.toBeNull();
    // WEB-160 now has a card, so it is no longer idle.
    expect(el.textContent).not.toContain('In progress with no activity');
  });

  describe('step 5', () => {
    const save = () =>
      [...(harness!.routeNativeElement as HTMLElement).querySelectorAll('.wizard-nav button')].at(
        -1,
      ) as HTMLButtonElement;

    async function openReview(): Promise<void> {
      localStorage.setItem(
        'jira-timesheets:wizard:2026-11-02',
        JSON.stringify({
          ...freshDraft('2026-11-02'),
          step: 5,
          timeOff: { '2026-11-06': 'day' },
        }),
      );
      harness = await RouterTestingHarness.create(URL);
      harness.detectChanges();
      await harness.fixture.whenStable();
    }

    it('cannot save planned leave with no leave ticket, and says so', async () => {
      TestBed.inject(SettingsService).updateSettings({ leaveIssueKey: '' });
      await openReview();
      expect(save().disabled).toBe(true);
      expect(harness!.routeNativeElement?.textContent).toContain(
        'Set a leave ticket in settings to save leave',
      );
    });

    it('offers Save N changes with a leave ticket', async () => {
      TestBed.inject(SettingsService).updateSettings({ leaveIssueKey: 'LEAVE-1' });
      await openReview();
      expect(save().disabled).toBe(false);
      expect(save().textContent).toMatch(/Save \d+ changes?/);
    });

    describe('saving', () => {
      /** A writer whose creates wait until `finish` is called, in the order they started. */
      function heldWriter() {
        const waiting: (() => void)[] = [];
        const writer: WorklogWriter = {
          create: vi.fn(() => new Promise<void>((resolve) => waiting.push(resolve))),
          update: vi.fn(async () => undefined),
          delete: vi.fn(async () => undefined),
        };
        vi.spyOn(TestBed.inject(JiraIntegrationService), 'worklogWriter').mockReturnValue(writer);
        return { writer, waiting };
      }
      const settle = () => new Promise((resolve) => setTimeout(resolve));

      async function openTwoLeaveDays(): Promise<void> {
        localStorage.setItem(
          'jira-timesheets:wizard:2026-11-02',
          JSON.stringify({
            ...freshDraft('2026-11-02'),
            step: 5,
            timeOff: { '2026-11-04': 'day', '2026-11-05': 'day' },
          }),
        );
        harness = await RouterTestingHarness.create(URL);
        harness.detectChanges();
        await harness.fixture.whenStable();
      }

      it('starts one run however fast Save is clicked', async () => {
        const { writer } = heldWriter();
        await openTwoLeaveDays();
        save().click();
        save().click();
        await settle();
        expect(writer.create).toHaveBeenCalledTimes(4);
      });

      it('keeps Save disabled from dismissing the dialog until the reload finishes', async () => {
        const writer: WorklogWriter = {
          create: vi
            .fn()
            .mockResolvedValueOnce(undefined)
            .mockRejectedValue(new JiraWriteError('Locked', 400, null)),
          update: vi.fn(async () => undefined),
          delete: vi.fn(async () => undefined),
        };
        vi.spyOn(TestBed.inject(JiraIntegrationService), 'worklogWriter').mockReturnValue(writer);
        // The real service marks Jira as loading before its first await.
        evidenceService.reload.mockImplementation(() =>
          week.set(evidence({ jira: { state: 'loading' } })),
        );
        await openTwoLeaveDays();
        save().click();
        await settle();
        await harness!.fixture.whenStable();

        const dialog = harness!.fixture.debugElement.query(By.directive(SaveDialog));
        (dialog.componentInstance as SaveDialog).dismissed.emit();
        await harness!.fixture.whenStable();
        expect(evidenceService.reload).toHaveBeenCalled();
        expect(save().disabled).toBe(true);

        week.set(evidence());
        await harness!.fixture.whenStable();
        expect(save().disabled).toBe(false);
      });

      it('has stored what saved when the tab closes after two of four results', async () => {
        const { waiting } = heldWriter();
        await openTwoLeaveDays();
        save().click();
        await settle();
        expect(waiting).toHaveLength(4);
        waiting[0]();
        waiting[1]();
        await settle();
        // No debounce has run and nothing has been flushed: this is what a closed tab leaves.
        expect(storedDraft('2026-11-02')?.saved).toHaveLength(2);
        waiting[2]();
        waiting[3]();
        await settle();
      });
    });

    it('waits while the week is being read', async () => {
      TestBed.inject(SettingsService).updateSettings({ leaveIssueKey: 'LEAVE-1' });
      week.set(evidence({ github: { state: 'loading' } }));
      await openReview();
      expect(save().disabled).toBe(true);
    });
  });
});
