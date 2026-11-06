import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import type { CalendarEventInfo, JiraWorklog } from '../models/domain';
import { EvidenceService, type WeekEvidence } from '../services/evidence.service';
import { JiraIntegrationService } from '../services/jira-integration.service';
import { SettingsService } from '../services/settings.service';
import { draftStorageKey, freshDraft, saveDraft, storedDraft } from './wizard-draft';
import { SAVE_DELAY_MS, TICKET_CHECK_DELAY_MS, WizardStore } from './wizard-store';

const WEEK = new Date(2026, 10, 2);
const KEY = '2026-11-02';

const worklog: JiraWorklog = {
  id: '10001',
  issueKey: 'WEB-142',
  started: new Date(2026, 10, 3, 10),
  timeSpentSeconds: 5400,
  generated: false,
};

const friday: CalendarEventInfo = {
  id: 'evt-oof',
  subject: 'Out of office',
  start: new Date(2026, 10, 6, 13),
  end: new Date(2026, 10, 6, 17, 30),
  isAllDay: false,
  isCancelled: false,
  showAs: 'oof',
  response: 'organizer',
  organizerName: 'Sam Example',
};

function evidence(outlook: 'loading' | 'done'): WeekEvidence {
  return {
    worklogs: [worklog],
    summaries: new Map([['WEB-142', 'Checkout address validation']]),
    jiraEvidence: [],
    inProgress: [],
    githubEvidence: [],
    unlinkedPulls: [],
    events: outlook === 'done' ? [friday] : [],
    messages: [],
    status: {
      jira: { state: 'done' },
      github: { state: 'not-connected' },
      outlook: { state: outlook },
      teams: { state: 'not-connected' },
    },
  };
}

function setup(outlook: 'loading' | 'done' = 'done') {
  const week = signal(evidence(outlook));
  const evidenceService = { week: vi.fn(() => week), reload: vi.fn(), retry: vi.fn() };
  TestBed.configureTestingModule({
    providers: [WizardStore, { provide: EvidenceService, useValue: evidenceService }],
  });
  TestBed.inject(SettingsService).updateSettings({ leaveIssueKey: 'LEAVE-1' });
  const store = TestBed.inject(WizardStore);
  return { store, week, evidenceService };
}

describe('WizardStore', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers();
  });
  afterEach(() => vi.useRealTimers());

  it('opens a fresh draft on step 1 and saves changes after 300 ms', () => {
    const { store } = setup('loading');
    store.open(WEEK);
    expect(store.step()).toBe(1);
    expect(store.saved()).toBe(false);

    store.setTimeOff('2026-11-02', 'day');
    vi.advanceTimersByTime(SAVE_DELAY_MS - 1);
    expect(storedDraft(KEY)).toBeNull();
    vi.advanceTimersByTime(1);
    expect(storedDraft(KEY)?.timeOff).toEqual({ '2026-11-02': 'day' });
    expect(store.saved()).toBe(true);
  });

  it('moves between steps and remembers the ones visited', () => {
    const { store } = setup();
    store.open(WEEK);
    store.next();
    store.next();
    expect(store.step()).toBe(3);
    store.back();
    expect(store.step()).toBe(2);
    store.goTo(5);
    expect(store.step()).toBe(5);
    expect(store.doneSteps()).toEqual([1, 2, 3]);
    store.next();
    expect(store.step()).toBe(5);
  });

  it('reads the saved draft back when the week is opened again', () => {
    saveDraft({ ...freshDraft(KEY), step: 3, visited: [1, 2, 3], leaveComment: 'Sick leave' });
    const { store } = setup();
    store.open(WEEK);
    expect(store.step()).toBe(3);
    expect(store.draft().leaveComment).toBe('Sick leave');
    expect(store.saved()).toBe(true);
  });

  it('takes the out-of-office suggestion for a new draft once Outlook is read', () => {
    const { store, week } = setup('loading');
    store.open(WEEK);
    TestBed.tick();
    expect(store.draft().timeOff).toEqual({});

    week.set(evidence('done'));
    TestBed.tick();
    expect(store.draft().timeOff).toEqual({ '2026-11-06': 'afternoon' });
  });

  it('never applies suggestions to a draft read back from storage', () => {
    saveDraft(freshDraft(KEY));
    const { store } = setup('done');
    store.open(WEEK);
    TestBed.tick();
    expect(store.draft().timeOff).toEqual({});
  });

  it('shows existing worklogs and leave around them in the preview', () => {
    const { store } = setup('loading');
    store.open(WEEK);
    store.setTimeOff('2026-11-03', 'day');
    store.setLeaveComment('Other leave');

    const items = store.previewItems();
    expect(items.map((item) => item.id)).toEqual([
      'wl:10001',
      'leave:2026-11-03:0',
      'leave:2026-11-03:1',
      'leave:2026-11-03:2',
    ]);
    const leave = items.filter((item) => item.kind === 'leave');
    expect(leave.every((item) => item.issueKey === 'LEAVE-1')).toBe(true);
    expect(leave.every((item) => item.title === 'Other leave')).toBe(true);
    expect(items[0].title).toBe('Checkout address validation');
  });

  it('discards the draft and starts a fresh one', () => {
    const { store } = setup('loading');
    store.open(WEEK);
    store.setTimeOff('2026-11-02', 'day');
    store.next();
    vi.advanceTimersByTime(SAVE_DELAY_MS);
    expect(localStorage.getItem(draftStorageKey(KEY))).not.toBeNull();

    store.discard();
    vi.advanceTimersByTime(SAVE_DELAY_MS);
    expect(localStorage.getItem(draftStorageKey(KEY))).toBeNull();
    expect(store.draft()).toEqual(freshDraft(KEY));
    expect(store.saved()).toBe(false);
  });

  it('writes a pending change straight away when flushed', () => {
    const { store } = setup('loading');
    store.open(WEEK);
    store.setLeaveComment('Sick leave');
    store.flush();
    expect(storedDraft(KEY)?.leaveComment).toBe('Sick leave');
  });
});

describe('WizardStore meetings', () => {
  const meeting = (
    id: string,
    start: Date,
    end: Date,
    extra: Partial<CalendarEventInfo> = {},
  ): CalendarEventInfo => ({
    id,
    subject: `Meeting ${id}`,
    start,
    end,
    isAllDay: false,
    isCancelled: false,
    showAs: 'busy',
    response: 'accepted',
    organizerName: 'Sam Example',
    ...extra,
  });

  // Tuesday: the worklog is 10:00–11:30.
  const events = [
    meeting('standup', new Date(2026, 10, 3, 9, 30), new Date(2026, 10, 3, 9, 45), {
      subject: 'Daily stand-up',
      seriesId: 'series-standup',
    }),
    meeting('review', new Date(2026, 10, 3, 11), new Date(2026, 10, 3, 12), {
      subject: 'Design review',
    }),
    meeting('maybe', new Date(2026, 10, 4, 14), new Date(2026, 10, 4, 15), {
      response: 'tentativelyAccepted',
    }),
  ];

  function setupMeetings(known: Record<string, string> = { 'OPS-12': 'Team ceremonies' }) {
    const week = signal<WeekEvidence>({ ...evidence('done'), events });
    const evidenceService = { week: vi.fn(() => week), reload: vi.fn(), retry: vi.fn() };
    const jira = {
      fetchIssueSummaries: vi.fn(async (keys: string[]) => {
        return new Map(keys.filter((k) => k in known).map((k) => [k, known[k]] as const));
      }),
    };
    TestBed.configureTestingModule({
      providers: [
        WizardStore,
        { provide: EvidenceService, useValue: evidenceService },
        { provide: JiraIntegrationService, useValue: jira },
      ],
    });
    const settings = TestBed.inject(SettingsService);
    settings.updateSettings({ leaveIssueKey: 'LEAVE-1' });
    settings.setCredentials({ email: 'me@example.com', apiToken: 'x', host: 'example.test' });
    const store = TestBed.inject(WizardStore);
    store.open(WEEK);
    return { store, jira, settings, week };
  }

  const all = (store: WizardStore) => store.meetingStep().days.flatMap((day) => day.rows);

  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers();
  });
  afterEach(() => vi.useRealTimers());

  it('adds attended meetings to the preview from step 2, trimmed around worklogs', () => {
    const { store } = setupMeetings();
    expect(store.previewItems().some((item) => item.kind === 'meeting')).toBe(false);

    store.goTo(2);
    const meetings = store.previewItems().filter((item) => item.kind === 'meeting');
    expect(meetings.map((item) => [item.id, item.title])).toEqual([
      ['meeting:standup:0', 'Daily stand-up'],
      ['meeting:review:0', 'Design review'],
    ]);
    expect(meetings[1].start).toEqual(new Date(2026, 10, 3, 11, 30));
    expect(store.previewEditable()).toBe(true);
    // Only meetings can be edited in step 2.
    expect(
      store
        .previewItems()
        .filter((item) => item.editable)
        .map((item) => item.kind),
    ).toEqual(['meeting', 'meeting']);
  });

  it('keeps your answers in the draft', () => {
    const { store } = setupMeetings();
    store.goTo(2);
    store.setMeeting('maybe', { attended: true });
    store.setMeeting('review', { attended: false });
    expect(store.draft().meetings).toEqual({
      maybe: { attended: true, issueKey: '', remember: true },
      review: { attended: false, issueKey: '', remember: true },
    });
    expect(
      store
        .previewItems()
        .filter((item) => item.kind === 'meeting')
        .map((item) => item.id),
    ).toEqual(['meeting:standup:0', 'meeting:maybe:0']);
  });

  it('writes a dragged meeting as an override and unticks a deleted one', () => {
    const { store } = setupMeetings();
    store.moveItem({
      id: 'meeting:standup:0',
      start: new Date(2026, 10, 3, 9),
      end: new Date(2026, 10, 3, 9, 30),
    });
    expect(store.draft().overrides).toEqual({});

    store.goTo(2);
    store.moveItem({
      id: 'wl:10001',
      start: new Date(2026, 10, 3, 8),
      end: new Date(2026, 10, 3, 9),
    });
    store.moveItem({
      id: 'meeting:standup:0',
      start: new Date(2026, 10, 3, 9),
      end: new Date(2026, 10, 3, 9, 30),
    });
    expect(Object.keys(store.draft().overrides)).toEqual(['meeting:standup:0']);
    const standup = store.previewItems().find((item) => item.id === 'meeting:standup:0');
    expect(standup?.start).toEqual(new Date(2026, 10, 3, 9));

    store.deleteItem('meeting:review:0');
    expect(store.draft().meetings['review'].attended).toBe(false);
  });

  it('checks tickets with Jira 400 ms after the last change', async () => {
    const { store, jira } = setupMeetings();
    store.goTo(2);
    store.setMeeting('standup', { issueKey: 'OPS-12' });
    store.setMeeting('review', { issueKey: 'NOPE-9' });
    TestBed.tick();
    vi.advanceTimersByTime(TICKET_CHECK_DELAY_MS - 1);
    expect(jira.fetchIssueSummaries).not.toHaveBeenCalled();
    expect(store.meetingStep().missing).toBe(2);

    vi.advanceTimersByTime(1);
    expect(jira.fetchIssueSummaries).toHaveBeenCalledWith(['OPS-12', 'NOPE-9']);
    await vi.waitFor(() => expect(store.meetingStep().missing).toBe(1));
    expect(all(store).map((row) => [row.id, row.error])).toEqual([
      ['standup', null],
      ['review', 'No such ticket in Jira'],
      ['maybe', null],
    ]);
    expect(store.meetingTicketOptions()).toContainEqual({
      key: 'WEB-142',
      summary: 'Checkout address validation',
    });
  });

  it('remembers tickets on Next, and fills them the next week', async () => {
    const { store, settings, week } = setupMeetings({
      'OPS-12': 'Team ceremonies',
      'WEB-151': 'Saved cards list',
    });
    store.goTo(2);
    store.setMeeting('standup', { issueKey: 'OPS-12' });
    store.setMeeting('review', { issueKey: 'WEB-151', remember: false });
    TestBed.tick();
    vi.advanceTimersByTime(TICKET_CHECK_DELAY_MS);
    await vi.waitFor(() => expect(store.meetingStep().missing).toBe(0));

    store.next();
    expect(store.step()).toBe(3);
    expect(settings.settings().meetingMappings).toEqual([
      {
        id: 'series:series-standup',
        seriesId: 'series-standup',
        subject: 'Daily stand-up',
        issueKey: 'OPS-12',
        updatedAt: expect.any(String),
      },
    ]);
    expect(all(store)[0]).toMatchObject({ issueKey: 'OPS-12', remembered: true });

    // The next week: another stand-up in the series gets the remembered ticket.
    const nextWeek = new Date(2026, 10, 9);
    week.set({
      ...evidence('done'),
      events: [
        meeting('standup-2', new Date(2026, 10, 10, 9, 30), new Date(2026, 10, 10, 9, 45), {
          subject: 'Daily stand-up',
          seriesId: 'series-standup',
        }),
      ],
    });
    store.open(nextWeek);
    expect(all(store).map((row) => [row.id, row.issueKey, row.remembered])).toEqual([
      ['standup-2', 'OPS-12', true],
    ]);
  });
});
