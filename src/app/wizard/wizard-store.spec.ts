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
    messageKeys: new Set(),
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

describe('WizardStore general work', () => {
  const at = (day: number, h: number, m = 0) => new Date(2026, 10, day, h, m);
  const msg = (id: string, time: Date, chatId = 'c1', issueKeys: string[] = []) => ({
    id,
    chatId,
    at: time,
    issueKeys,
  });

  // Tuesday: the worklog is 10:00–11:30 and stand-up 09:30–09:45.
  const standup: CalendarEventInfo = {
    ...friday,
    id: 'standup',
    subject: 'Daily stand-up',
    start: at(3, 9, 30),
    end: at(3, 9, 45),
    showAs: 'busy',
    response: 'accepted',
  };
  const messages = [
    msg('m1', at(4, 14, 2), 'c1'),
    msg('m2', at(4, 14, 11), 'c2'),
    msg('m3', at(3, 10, 5), 'c1', ['WEB-142']),
    msg('m4', at(3, 10, 10), 'c1'),
  ];

  function setupGeneral() {
    const week = signal<WeekEvidence>({
      ...evidence('done'),
      events: [standup],
      messages,
      messageKeys: new Set(['WEB-142']),
      status: { ...evidence('done').status, teams: { state: 'done' } },
    });
    const evidenceService = { week: vi.fn(() => week), reload: vi.fn(), retry: vi.fn() };
    TestBed.configureTestingModule({
      providers: [WizardStore, { provide: EvidenceService, useValue: evidenceService }],
    });
    TestBed.inject(SettingsService).updateSettings({ generalIssueKey: 'GEN-1' });
    const store = TestBed.inject(WizardStore);
    store.open(WEEK);
    return { store };
  }

  const general = (store: WizardStore) =>
    store.previewItems().filter((item) => item.kind === 'general');
  const form = (extra = {}) => ({
    id: null,
    kind: 'Training' as const,
    date: '2026-11-03',
    from: '15:00',
    to: '16:00',
    issueKey: 'TRAIN-3',
    description: 'Security training',
    ...extra,
  });

  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers();
  });
  afterEach(() => vi.useRealTimers());

  it('lists Teams bursts unticked, leaving out messages naming a ticket', () => {
    const { store } = setupGeneral();
    expect(
      store.burstStep().map((row) => [row.id, row.title, row.meta, row.ticked, row.issueKey]),
    ).toEqual([
      ['b-m4', 'Tue 10:00–10:15', '1 message in 1 chat · overlaps logged work', false, 'GEN-1'],
      ['b-m1', 'Wed 13:45–14:30', '2 messages in 2 chats, no ticket mentioned', false, 'GEN-1'],
    ]);
  });

  it('logs a ticked burst as general work from step 3, and keeps only the answer', () => {
    const { store } = setupGeneral();
    store.goTo(3);
    expect(general(store)).toEqual([]);
    store.setBurst('b-m1', { include: true });
    expect(general(store).map((item) => [item.id, item.issueKey, item.title])).toEqual([
      ['teams:b-m1:0', 'GEN-1', 'Teams chats'],
    ]);
    store.setBurst('b-m4', { include: true });
    expect(general(store)).toHaveLength(1);

    vi.advanceTimersByTime(SAVE_DELAY_MS);
    const saved = localStorage.getItem(draftStorageKey(KEY)) ?? '';
    expect(JSON.parse(saved).bursts['b-m1']).toEqual({ include: true, issueKey: 'GEN-1' });
    // Only times and counts: nothing about the messages is stored.
    expect(saved).not.toContain('m2');
    expect(saved).not.toContain('c2');
  });

  it('adds, edits and removes other work, refusing overlaps', () => {
    const { store } = setupGeneral();
    store.goTo(3);
    expect(store.saveOtherWork(form({ from: '09:00', to: '10:00' }))).toBe(
      'Overlaps Daily stand-up at 09:30–09:45',
    );
    expect(store.saveOtherWork(form({ from: '11:00', to: '12:00' }))).toBe(
      'Overlaps WEB-142 Checkout address validation at 10:00–11:30',
    );
    expect(store.draft().otherWork).toEqual([]);

    expect(store.saveOtherWork(form())).toBeNull();
    expect(store.otherWorkRows()).toEqual([
      { id: 'w1', title: 'Security training', time: 'Tue 15:00–16:00', issueKey: 'TRAIN-3' },
    ]);
    expect(general(store).map((item) => [item.id, item.title])).toEqual([
      ['other:w1', 'Training: Security training'],
    ]);
    // Another entry can't overlap it; the entry itself can be edited where it is.
    expect(store.saveOtherWork(form({ from: '15:30', to: '16:30', description: '' }))).toBe(
      'Overlaps Training: Security training at 15:00–16:00',
    );
    expect(store.saveOtherWork(form({ id: 'w1', to: '16:30', kind: 'Admin' }))).toBeNull();
    expect(store.otherWorkRows()[0].time).toBe('Tue 15:00–16:30');
    expect(store.draft().otherWork[0].kind).toBe('Admin');

    // A ticked burst is taken time too.
    store.setBurst('b-m1', { include: true });
    expect(store.saveOtherWork(form({ date: '2026-11-04', from: '14:00', to: '15:00' }))).toBe(
      'Overlaps Teams chats at 13:45–14:30',
    );

    store.removeOtherWork('w1');
    expect(store.draft().otherWork).toEqual([]);
  });

  it('lets you draw, drag and delete general work in step 3 only', () => {
    const { store } = setupGeneral();
    store.setBurst('b-m1', { include: true });
    store.saveOtherWork(form());
    store.goTo(2);
    expect(store.previewCreatable()).toBe(false);
    expect(general(store)).toEqual([]);

    store.goTo(3);
    expect(store.previewEditable()).toBe(true);
    expect(store.previewCreatable()).toBe(true);
    expect(
      store
        .previewItems()
        .filter((item) => item.editable)
        .map((item) => item.id),
    ).toEqual(['teams:b-m1:0', 'other:w1']);

    store.moveItem({ id: 'teams:b-m1:0', start: at(4, 15), end: at(4, 15, 30) });
    store.moveItem({ id: 'other:w1', start: at(3, 16), end: at(3, 17) });
    store.moveItem({ id: 'meeting:standup:0', start: at(3, 8), end: at(3, 9) });
    expect(Object.keys(store.draft().overrides)).toEqual(['teams:b-m1:0']);
    expect(store.otherWorkRows()[0].time).toBe('Tue 16:00–17:00');
    expect(general(store).find((item) => item.id === 'teams:b-m1:0')?.start).toEqual(at(4, 15));

    store.deleteItem('teams:b-m1:0');
    expect(store.draft().bursts['b-m1'].include).toBe(false);
    store.deleteItem('other:w1');
    expect(store.draft().otherWork).toEqual([]);
    expect(general(store)).toEqual([]);
  });
});
