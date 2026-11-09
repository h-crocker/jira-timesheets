import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import type { CalendarEventInfo, JiraWorklog } from '../models/domain';
import type { WorklogChange } from '../services/save-queue';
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
    pullTitles: new Map(),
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
  const hhmm = (d: Date) =>
    `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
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

    store.removeOtherWork('w1');
    expect(store.draft().otherWork).toEqual([]);
  });

  it('trims a ticked burst around other work added over it (D19)', () => {
    const { store } = setupGeneral();
    store.goTo(3);
    store.setBurst('b-m1', { include: true });
    expect(
      store.saveOtherWork(form({ date: '2026-11-04', from: '14:00', to: '15:00' })),
    ).toBeNull();
    expect(general(store).map((item) => [item.id, hhmm(item.start), hhmm(item.end)])).toEqual([
      ['teams:b-m1:0', '13:45', '14:00'],
      ['other:w1', '14:00', '15:00'],
    ]);

    store.removeOtherWork('w1');
    expect(general(store).map((item) => [hhmm(item.start), hhmm(item.end)])).toEqual([
      ['13:45', '14:30'],
    ]);
  });

  it('disables a burst when other work leaves it under 15 minutes (D19)', () => {
    const { store } = setupGeneral();
    store.goTo(3);
    store.setBurst('b-m1', { include: true });
    expect(
      store.saveOtherWork(form({ date: '2026-11-04', from: '13:30', to: '14:30' })),
    ).toBeNull();
    const row = store.burstStep().find((r) => r.id === 'b-m1')!;
    expect(row.overlapsLogged).toBe(true);
    expect(row.ticked).toBe(false);
  });

  it('puts bursts on the Teams chats ticket, else the general work ticket (D19)', () => {
    const { store } = setupGeneral();
    const ticket = () => store.burstRows().find((row) => row.id === 'b-m1')?.issueKey;
    expect(ticket()).toBe('GEN-1');
    TestBed.inject(SettingsService).updateSettings({ teamsIssueKey: 'CHAT-1' });
    expect(ticket()).toBe('CHAT-1');
    store.setBurst('b-m1', { issueKey: 'OPS-12' });
    expect(ticket()).toBe('OPS-12');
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

  it('keeps a moved burst when other work fills the slot it left', () => {
    const { store } = setupGeneral();
    store.setBurst('b-m1', { include: true });
    store.goTo(3);
    store.moveItem({ id: 'teams:b-m1:0', start: at(4, 15), end: at(4, 15, 45) });
    const filled = form({ date: '2026-11-04', from: '13:45', to: '14:30' });
    expect(store.saveOtherWork(filled)).toBeNull();
    expect(store.burstRows().find((row) => row.id === 'b-m1')?.ticked).toBe(true);
    expect(general(store).map((item) => [item.id, hhmm(item.start), hhmm(item.end)])).toEqual([
      ['teams:b-m1:0', '15:00', '15:45'],
      ['other:w1', '13:45', '14:30'],
    ]);
    store.flush(); // Nothing pending to reach the next test's storage.
  });

  it('trims a moved burst when other work is drawn over it', () => {
    const { store } = setupGeneral();
    store.setBurst('b-m1', { include: true });
    store.goTo(3);
    store.moveItem({ id: 'teams:b-m1:0', start: at(4, 15), end: at(4, 16) });
    const over = form({ date: '2026-11-04', from: '15:15', to: '15:30' });
    expect(store.saveOtherWork(over)).toBeNull();
    expect(
      general(store)
        .filter((item) => item.id.startsWith('teams:'))
        .map((item) => [item.id, hhmm(item.start), hhmm(item.end)]),
    ).toEqual([
      ['teams:b-m1:0', '15:00', '15:15'],
      ['teams:b-m1:0~30', '15:30', '16:00'],
    ]);
    store.flush(); // Nothing pending to reach the next test's storage.
  });

  it('moving one part of a split burst keeps the other part where it is', () => {
    const { store } = setupGeneral();
    store.setBurst('b-m1', { include: true });
    store.goTo(3);
    expect(
      store.saveOtherWork(form({ date: '2026-11-04', from: '14:00', to: '14:15' })),
    ).toBeNull();
    store.moveItem({ id: 'teams:b-m1:0~30', start: at(4, 16), end: at(4, 16, 15) });
    expect(
      general(store)
        .filter((item) => item.id.startsWith('teams:'))
        .map((item) => [hhmm(item.start), hhmm(item.end)]),
    ).toEqual([
      ['13:45', '14:00'],
      ['16:00', '16:15'],
    ]);
    store.flush(); // Nothing pending to reach the next test's storage.
  });
});

describe('WizardStore ticket work (step 4)', () => {
  const at = (day: number, hour: number, minute = 0) => new Date(2026, 10, 2 + day, hour, minute);

  const commit = {
    id: 'gh:acme/web#1:commit:a',
    issueKey: 'WEB-1',
    at: at(0, 11),
    kind: 'commit' as const,
    label: 'Commit · card list',
  };
  const infra = {
    repo: 'acme/infra',
    number: 40,
    title: 'Bump node image',
    body: '',
    branch: 'bump-node',
    url: 'https://github.example.com/acme/infra/pull/40',
    actions: [
      { id: 'gh:acme/infra#40:commit:b', kind: 'commit' as const, at: at(2, 15), message: 'Bump' },
    ],
  };

  function setupTickets() {
    const week = signal<WeekEvidence>({
      ...evidence('done'),
      events: [],
      githubEvidence: [commit],
      unlinkedPulls: [infra],
      pullTitles: new Map([
        ['acme/web#1', 'Card list'],
        ['acme/infra#40', 'Bump node image'],
      ]),
      inProgress: [{ key: 'WEB-160', summary: 'Address autocomplete' }],
    });
    const evidenceService = { week: vi.fn(() => week), reload: vi.fn(), retry: vi.fn() };
    TestBed.configureTestingModule({
      providers: [WizardStore, { provide: EvidenceService, useValue: evidenceService }],
    });
    TestBed.inject(SettingsService).updateSettings({
      generalIssueKey: 'GEN-1',
      startTime: '09:00',
      hoursPerDay: 7.5,
      lunchMinutes: 60,
      workDays: [1, 2, 3, 4, 5],
    });
    const store = TestBed.inject(WizardStore);
    store.open(WEEK);
    store.goTo(4);
    return { store, week };
  }

  const ofKey = (store: WizardStore, key: string) =>
    store.estimateItems().filter((item) => item.issueKey === key);

  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers();
  });
  afterEach(() => vi.useRealTimers());

  it('estimates the free time and makes the whole preview editable and drawable', () => {
    const { store } = setupTickets();
    expect(store.previewEditable()).toBe(true);
    expect(store.previewCreatable()).toBe(true);
    const preview = store.previewItems();
    expect(preview.every((item) => item.editable)).toBe(true);
    expect(ofKey(store, 'WEB-1')[0]).toMatchObject({
      start: at(0, 9),
      kind: 'ticket',
      title: 'Card list',
    });
    // Nothing estimated over the existing worklog.
    const logged = { start: at(1, 10), end: at(1, 11, 30) };
    expect(
      store.estimateItems().some((item) => item.start < logged.end && item.end > logged.start),
    ).toBe(false);

    const step = store.ticketWorkStep();
    expect(step.cards.map((card) => card.key)).toEqual(['GEN-1', 'WEB-1']);
    expect(step.pulls).toEqual([
      {
        name: 'acme/infra#40',
        title: 'acme/infra#40 Bump node image',
        link: '',
        error: null,
      },
    ]);
    expect(step.idle.map((ticket) => ticket.key)).toEqual(['WEB-160']);
  });

  it('turns a dragged estimate block into a pinned block and estimates around it', () => {
    const { store } = setupTickets();
    const [first] = ofKey(store, 'WEB-1');
    store.moveItem({ id: first.id, start: at(3, 9), end: at(3, 10) });
    expect(store.draft().pinned).toEqual([
      {
        id: 'p1',
        issueKey: 'WEB-1',
        start: at(3, 9).toISOString(),
        end: at(3, 10).toISOString(),
        kind: 'ticket',
        comment: 'Card list',
      },
    ]);
    expect(store.previewItems().some((item) => item.id === 'pin:p1')).toBe(true);
    const pinned = { start: at(3, 9), end: at(3, 10) };
    expect(
      store.estimateItems().some((item) => item.start < pinned.end && item.end > pinned.start),
    ).toBe(false);

    store.moveItem({ id: 'pin:p1', start: at(3, 10), end: at(3, 11) });
    expect(store.draft().pinned[0].start).toBe(at(3, 10).toISOString());
  });

  it('pins a dragged no-evidence block as general work', () => {
    const { store } = setupTickets();
    const none = store.estimateItems().find((item) => item.kind === 'none')!;
    store.moveItem({ id: none.id, start: none.start, end: none.end });
    expect(store.draft().pinned[0]).toMatchObject({
      issueKey: 'GEN-1',
      kind: 'general',
      comment: 'General work',
    });
  });

  it('leaves the time of a deleted estimate block empty', () => {
    const { store } = setupTickets();
    const [first] = ofKey(store, 'WEB-1');
    store.deleteItem(first.id);
    expect(store.draft().cleared).toEqual([
      { start: first.start.toISOString(), end: first.end.toISOString() },
    ]);
    expect(
      store.estimateItems().some((item) => item.start < first.end && item.end > first.start),
    ).toBe(false);
  });

  it('marks a moved existing worklog edited and a deleted one deleted (D21)', () => {
    const { store } = setupTickets();
    store.moveItem({ id: 'wl:10001', start: at(1, 14), end: at(1, 15, 30) });
    expect(store.draft().existingEdits).toEqual({
      '10001': { start: at(1, 14).toISOString(), end: at(1, 15, 30).toISOString() },
    });
    expect(store.existingItems()[0]).toMatchObject({ state: 'edited', start: at(1, 14) });

    store.deleteItem('wl:10001');
    expect(store.existingItems()[0].state).toBe('deleted');
    // Its time is free for the estimate again.
    expect(
      store.estimateItems().some((item) => item.start <= at(1, 14) && item.end > at(1, 14)),
    ).toBe(true);
  });

  it('overrides leave, meetings and general work as in the earlier steps', () => {
    const { store, week } = setupTickets();
    TestBed.inject(SettingsService).updateSettings({ leaveIssueKey: 'LEAVE-1' });
    week.update((loaded) => ({
      ...loaded,
      events: [
        {
          id: 'standup',
          subject: 'Daily stand-up',
          start: at(2, 9, 30),
          end: at(2, 9, 45),
          isAllDay: false,
          isCancelled: false,
          showAs: 'busy',
          response: 'accepted',
          organizerName: 'Sam Example',
        },
      ],
    }));
    store.setMeeting('standup', { issueKey: 'OPS-12' });
    store.setTimeOff('2026-11-06', 'day');
    store.saveOtherWork({
      id: null,
      kind: 'Training',
      date: '2026-11-05',
      from: '09:00',
      to: '10:00',
      issueKey: 'GEN-1',
      description: '',
    });

    store.moveItem({ id: 'meeting:standup:0', start: at(2, 10), end: at(2, 10, 15) });
    expect(store.meetingItems()[0].start).toEqual(at(2, 10));
    store.moveItem({ id: 'other:w1', start: at(3, 11), end: at(3, 12) });
    expect(store.draft().otherWork[0].start).toBe(at(3, 11).toISOString());

    const leave = store.leaveItems()[0];
    store.moveItem({ id: leave.id, start: at(4, 10), end: leave.end });
    expect(store.leaveItems()[0].start).toEqual(at(4, 10));
    const count = store.leaveItems().length;
    store.deleteItem(leave.id);
    expect(store.draft().overrides[leave.id]).toBe('deleted');
    expect(store.leaveItems()).toHaveLength(count - 1);

    store.deleteItem('meeting:standup:0');
    expect(store.draft().meetings['standup'].attended).toBe(false);
  });

  it('accounts for every free slot of the week: estimated, no evidence or cleared', () => {
    const { store } = setupTickets();
    const [first] = ofKey(store, 'WEB-1');
    store.deleteItem(first.id);
    store.moveItem({
      id: store.estimateItems().find((item) => item.kind === 'none')!.id,
      start: at(4, 9),
      end: at(4, 10),
    });
    const cleared = store.draft().cleared.map((c) => ({
      start: new Date(c.start),
      end: new Date(c.end),
    }));
    const covered = [...store.previewItems(), ...cleared];
    const days = [0, 1, 2, 3, 4];
    const slots = days.flatMap((day) =>
      [...Array(15).keys()].flatMap((n) => [
        new Date(2026, 10, 2 + day, 9, n * 15),
        new Date(2026, 10, 2 + day, 13, 45 + n * 15),
      ]),
    );
    expect(slots).toHaveLength(150);
    const gaps = slots.filter(
      (slot) => !covered.some((block) => block.start <= slot && block.end > slot),
    );
    expect(gaps).toEqual([]);
  });

  it('drops an unticked ticket’s blocks and keeps its card', () => {
    const { store } = setupTickets();
    store.setIncluded('WEB-1', false);
    expect(store.draft().excludedIssueKeys).toEqual(['WEB-1']);
    expect(ofKey(store, 'WEB-1')).toEqual([]);
    expect(store.ticketCards().find((card) => card.key === 'WEB-1')?.included).toBe(false);
    store.setIncluded('WEB-1', true);
    expect(store.draft().excludedIssueKeys).toEqual([]);
  });

  it('gives a linked pull request’s time to its ticket', () => {
    const { store } = setupTickets();
    expect(ofKey(store, 'OPS-3')).toEqual([]);
    store.linkPull('acme/infra#40', 'OPS-3');
    expect(store.draft().prLinks).toEqual({ 'acme/infra#40': 'OPS-3' });
    expect(ofKey(store, 'OPS-3').length).toBeGreaterThan(0);
    store.linkPull('acme/infra#40', '');
    expect(store.draft().prLinks).toEqual({});
  });

  it('adds time from the form as a pinned block, refusing overlaps', () => {
    const { store } = setupTickets();
    const value = {
      id: null,
      kind: 'Training' as const,
      date: '2026-11-03',
      from: '10:00',
      to: '11:00',
      issueKey: 'WEB-160',
      description: '',
    };
    expect(store.saveTicketTime(value)).toBe(
      'Overlaps WEB-142 Checkout address validation at 10:00–11:30',
    );
    expect(store.saveTicketTime({ ...value, from: '14:00', to: '15:00' })).toBeNull();
    expect(store.draft().pinned).toEqual([
      {
        id: 'p1',
        issueKey: 'WEB-160',
        start: at(1, 14).toISOString(),
        end: at(1, 15).toISOString(),
        kind: 'ticket',
        comment: 'Development',
      },
    ]);
    expect(store.ticketWorkStep().idle).toEqual([]);

    store.deleteItem('pin:p1');
    expect(store.draft().pinned).toEqual([]);
    expect(store.draft().cleared).toHaveLength(1);
  });

  const pinAt = (store: WizardStore) => {
    const value = {
      id: null,
      kind: 'Training' as const,
      date: '2026-11-02',
      from: '14:00',
      to: '16:00',
      issueKey: 'WEB-160',
      description: '',
    };
    expect(store.saveTicketTime(value)).toBeNull();
    return value;
  };
  const pins = (store: WizardStore) =>
    store
      .previewItems()
      .filter((item) => item.id.startsWith('pin:'))
      .map((item) => [item.id, item.start, item.end]);

  it('trims a pinned block around other work added there later (D13)', () => {
    const { store } = setupTickets();
    const value = pinAt(store);
    expect(store.saveOtherWork({ ...value, from: '14:30', to: '15:00' })).toBeNull();
    expect(pins(store)).toEqual([
      ['pin:p1', at(0, 14), at(0, 14, 30)],
      ['pin:p1~60', at(0, 15), at(0, 16)],
    ]);
    const lengths = store
      .ticketWorkStep()
      .cards.filter((card) => card.key === 'WEB-160')
      .map((card) => card.total);
    expect(lengths).toEqual(['1h 30m']);
    store.flush(); // Nothing pending to reach the next test's storage.
  });

  it('drops a pinned block when leave covers it (D13)', () => {
    const { store } = setupTickets();
    pinAt(store);
    store.setTimeOff('2026-11-02', 'afternoon');
    expect(pins(store)).toEqual([]);
    expect(store.draft().pinned).toHaveLength(1);
    store.flush(); // Nothing pending to reach the next test's storage.
  });

  it('moves or removes one part of a trimmed pin and keeps the rest', () => {
    const { store } = setupTickets();
    const value = pinAt(store);
    store.saveOtherWork({ ...value, from: '14:30', to: '15:00' });
    store.moveItem({ id: 'pin:p1~60', start: at(1, 14), end: at(1, 15) });
    expect(pins(store)).toEqual([
      ['pin:p1', at(0, 14), at(0, 14, 30)],
      ['pin:p2', at(1, 14), at(1, 15)],
    ]);
    store.deleteItem('pin:p2');
    expect(pins(store)).toEqual([['pin:p1', at(0, 14), at(0, 14, 30)]]);
    store.flush(); // Nothing pending to reach the next test's storage.
  });
});

describe('WizardStore step 5', () => {
  function setupLeave(leaveIssueKey: string) {
    const made = setup();
    TestBed.inject(SettingsService).updateSettings({ leaveIssueKey });
    made.store.open(WEEK);
    made.store.setTimeOff('2026-11-04', 'day');
    return made.store;
  }

  it('builds a change for each piece of leave, and unticking takes it out', () => {
    const store = setupLeave('LEAVE-1');
    const ids = store.changes().map((change) => change.id);
    expect(ids.length).toBeGreaterThan(0);
    store.setTicked([ids[0]], false);
    expect(store.changes().map((change) => change.id)).toEqual(ids.slice(1));
    expect(store.reviewStep().ticked).toBe(ids.length - 1);
    store.setTicked([ids[0]], true);
    expect(store.changes()).toHaveLength(ids.length);
  });

  it('never builds a change for leave with no ticket, and flags it', () => {
    const store = setupLeave('');
    expect(store.changes().filter((change) => change.issueKey === '')).toEqual([]);
    expect(store.changes().some((change) => change.id.startsWith('leave:'))).toBe(false);
    expect(store.reviewStep().leaveTicketMissing).toBe(true);
  });

  it('does not write saved changes twice after a partial save', () => {
    const store = setupLeave('LEAVE-1');
    const ids = store.changes().map((change) => change.id);
    store.markSaved([store.changes()[0]]);
    expect(store.changes().map((change) => change.id)).not.toContain(ids[0]);
  });

  it('clears the stored draft once everything is saved', () => {
    const store = setupLeave('LEAVE-1');
    store.flush();
    expect(storedDraft(KEY)).not.toBeNull();
    store.clearSavedDraft();
    expect(storedDraft(KEY)).toBeNull();
  });

  describe('after a partial save', () => {
    type Create = Extract<WorklogChange, { kind: 'create' }>;
    const written = (change: WorklogChange, id: string): JiraWorklog => {
      const { issueKey, started, timeSpentSeconds } = change as Create;
      return { id, issueKey, started, timeSpentSeconds, generated: true };
    };
    /** Ids of the changes of one kind of item: the estimate fills the rest of the week. */
    const ids = (store: WizardStore, prefix: string) =>
      store
        .changes()
        .map((change) => change.id)
        .filter((id) => id.startsWith(prefix));
    const atTime = (store: WizardStore, change: WorklogChange) =>
      store
        .previewItems()
        .filter((item) => item.start.getTime() === (change as Create).started.getTime());

    function evidenceWith(extra: JiraWorklog[]): WeekEvidence {
      return { ...evidence('done'), worklogs: [worklog, ...extra] };
    }

    it('keeps a saved change out of the list, the counts and unticked, and it can not be ticked', () => {
      const store = setupLeave('LEAVE-1');
      const [first, ...rest] = store.changes();
      const leaveLeft = rest.filter((c) => c.id.startsWith('leave:')).map((c) => c.id);
      store.markSaved([first]);
      expect(store.draft().unticked).toEqual([]);
      const rows = store.reviewStep().added.map((row) => row.id);
      expect(rows.filter((id) => id.startsWith('leave:'))).toEqual(leaveLeft);
      expect(store.reviewStep().ticked).toBe(store.changes().length);
      store.setTicked([first.id], true);
      expect(ids(store, 'leave:')).toEqual(leaveLeft);
      expect(store.previewItems().map((item) => item.id)).not.toContain(first.id);
    });

    it('writes only the unsaved other work once evidence has the saved worklog', () => {
      const entry = (id: string, hour: number) => ({
        id,
        kind: 'Admin' as const,
        issueKey: 'GEN-1',
        start: new Date(2026, 10, 4, hour).toISOString(),
        end: new Date(2026, 10, 4, hour + 1).toISOString(),
        description: id,
      });
      saveDraft({ ...freshDraft(KEY), step: 5, otherWork: [entry('a', 9), entry('b', 10)] });
      const { store, week } = setup();
      store.open(WEEK);
      const [saved, unsaved] = store.changes();
      store.markSaved([saved]);

      week.set(evidenceWith([written(saved, '20001')]));
      store.open(WEEK);

      expect(ids(store, 'other:')).toEqual([unsaved.id]);
      expect(atTime(store, saved).map((item) => item.id)).toEqual(['wl:20001']);
    });

    it('writes only the unsaved meeting after a moved one saved', () => {
      const event = (id: string, hour: number): CalendarEventInfo => ({
        ...friday,
        id,
        subject: id,
        showAs: 'busy',
        response: 'accepted',
        start: new Date(2026, 10, 4, hour),
        end: new Date(2026, 10, 4, hour + 1),
      });
      const answer = { attended: true, issueKey: 'OPS-12', remember: false };
      saveDraft({
        ...freshDraft(KEY),
        step: 5,
        meetings: { one: answer, two: answer },
        overrides: {
          'meeting:one:0': {
            start: new Date(2026, 10, 4, 15).toISOString(),
            end: new Date(2026, 10, 4, 16).toISOString(),
          },
        },
      });
      const { store, week } = setup();
      week.set({ ...evidence('done'), events: [event('one', 9), event('two', 11)] });
      store.open(WEEK);
      const moved = store.changes().find((change) => change.id === 'meeting:one:0') as Create;
      const other = store.changes().find((change) => change.id !== moved.id) as Create;
      expect(moved.started).toEqual(new Date(2026, 10, 4, 15));
      store.markSaved([moved]);

      week.set({
        ...evidenceWith([written(moved, '20002')]),
        events: [event('one', 9), event('two', 11)],
      });
      store.open(WEEK);

      expect(ids(store, 'meeting:')).toEqual([other.id]);
      expect(atTime(store, moved).map((item) => item.id)).toEqual(['wl:20002']);
    });

    it('keeps the afternoon of a leave day ticked when only the morning saved', () => {
      const made = setup();
      made.store.open(WEEK);
      made.store.setTimeOff('2026-11-04', 'day');
      const leave = (made.store.changes() as Create[]).filter((c) => c.id.startsWith('leave:'));
      expect(leave).toHaveLength(2);
      const [morning, afternoon] = leave;
      made.store.markSaved([morning]);
      made.store.flush();

      made.week.set(evidenceWith([written(morning, '20003')]));
      made.store.open(WEEK);

      const left = (made.store.changes() as Create[]).filter((c) => c.id.startsWith('leave:'));
      expect(left.map((c) => c.started)).toEqual([afternoon.started]);
      expect(made.store.draft().unticked).toEqual([]);
      const row = made.store.reviewStep().added.find((r) => r.id === left[0].id);
      expect(row?.ticked).toBe(true);
    });

    it('does not repeat an update or delete that saved', () => {
      const edit = {
        start: new Date(2026, 10, 3, 14).toISOString(),
        end: new Date(2026, 10, 3, 15).toISOString(),
      };
      saveDraft({ ...freshDraft(KEY), step: 5, existingEdits: { '10001': 'deleted' } });
      const { store } = setup();
      store.open(WEEK);
      store.markSaved(store.changes().filter((c) => c.id === 'wl:10001'));
      expect(store.draft().existingEdits).toEqual({});
      expect(ids(store, 'wl:')).toEqual([]);

      saveDraft({ ...freshDraft(KEY), step: 5, existingEdits: { '10001': edit } });
      store.open(WEEK);
      store.markSaved(store.changes().filter((c) => c.id === 'wl:10001'));
      expect(ids(store, 'wl:')).toEqual([]);
    });

    it('does not create what Jira already has, when the tab closed before the result came', () => {
      const entry = {
        id: 'a',
        kind: 'Admin' as const,
        issueKey: 'GEN-1',
        start: new Date(2026, 10, 4, 9).toISOString(),
        end: new Date(2026, 10, 4, 10).toISOString(),
        description: 'a',
      };
      saveDraft({ ...freshDraft(KEY), step: 5, otherWork: [entry] });
      const { store, week } = setup();
      store.open(WEEK);
      const [change] = store.changes();
      week.set(evidenceWith([written(change, '20004')]));
      expect(ids(store, 'other:')).toEqual([]);
    });

    describe('keeps saved items in their layers', () => {
      beforeEach(() => localStorage.clear());
      afterEach(() => localStorage.clear());

      const TUESDAY = '2026-11-03';
      const leaveOf = (store: WizardStore) =>
        (store.changes() as Create[]).filter((c) => c.id.startsWith('leave:'));
      const overlaps = (a: Create, start: Date, end: Date) =>
        a.started < end && new Date(a.started.getTime() + a.timeSpentSeconds * 1000) > start;
      const endOf = (c: Create) => new Date(c.started.getTime() + c.timeSpentSeconds * 1000);

      /** Tuesday off, around the existing worklog at 10:00: three runs of leave. */
      function threeLeaveRuns() {
        saveDraft({ ...freshDraft(KEY), step: 5, timeOff: { [TUESDAY]: 'day' } });
        const made = setup();
        made.store.open(WEEK);
        const pieces = leaveOf(made.store);
        expect(pieces).toHaveLength(3);
        return { ...made, pieces };
      }

      it('keeps an untick on its own piece once an earlier piece is in evidence', () => {
        const { store, week, pieces } = threeLeaveRuns();
        const [first, second, third] = pieces;
        store.setTicked([second.id], false);
        store.markSaved([first]);

        week.set(evidenceWith([written(first, '20010')]));
        store.open(WEEK);

        expect(store.draft().unticked).toEqual([second.id]);
        expect(leaveOf(store).map((c) => [c.id, c.started])).toEqual([[third.id, third.started]]);
        const rows = store.reviewStep().added.filter((row) => row.id.startsWith('leave:'));
        expect(rows.map((row) => [row.id, row.ticked])).toEqual([
          [second.id, false],
          [third.id, true],
        ]);
      });

      it('writes a failed piece at its own times when the overridden piece before it saved', () => {
        const made = setup();
        made.store.open(WEEK);
        made.store.setTimeOff('2026-11-04', 'day');
        made.store.goTo(5);
        const [morning, afternoon] = leaveOf(made.store);
        made.store.moveItem({
          id: morning.id,
          start: new Date(2026, 10, 4, 9, 30),
          end: new Date(2026, 10, 4, 10, 30),
        });
        const moved = leaveOf(made.store)[0];
        expect(moved.id).toBe(morning.id);
        expect(moved.started).toEqual(new Date(2026, 10, 4, 9, 30));
        made.store.markSaved([moved]);

        made.week.set(evidenceWith([written(moved, '20011')]));
        made.store.open(WEEK);

        const left = leaveOf(made.store);
        expect(left.map((c) => c.id)).toEqual([afternoon.id]);
        expect(left[0].started).toEqual(afternoon.started);
        expect(left[0].timeSpentSeconds).toBe(afternoon.timeSpentSeconds);
      });

      it('keeps a move on its own meeting piece once an earlier piece is in evidence', () => {
        const event: CalendarEventInfo = {
          ...friday,
          id: 'long',
          subject: 'Workshop',
          showAs: 'busy',
          response: 'accepted',
          start: new Date(2026, 10, 3, 9),
          end: new Date(2026, 10, 3, 15),
        };
        const extra: JiraWorklog = {
          ...worklog,
          id: '10002',
          started: new Date(2026, 10, 3, 13),
          timeSpentSeconds: 1800,
        };
        const answer = { attended: true, issueKey: 'OPS-12', remember: false };
        const moved = {
          start: new Date(2026, 10, 5, 14).toISOString(),
          end: new Date(2026, 10, 5, 15).toISOString(),
        };
        saveDraft({
          ...freshDraft(KEY),
          step: 5,
          meetings: { long: answer },
          overrides: { 'meeting:long:1': moved },
        });
        const { store, week } = setup();
        const events = [event];
        week.set({ ...evidenceWith([extra]), events });
        store.open(WEEK);
        const meetings = () =>
          (store.changes() as Create[]).filter((c) => c.id.startsWith('meeting:'));
        const [first, second, third] = meetings();
        expect(meetings()).toHaveLength(3);
        expect(second.started).toEqual(new Date(moved.start));
        store.markSaved([first]);

        week.set({ ...evidenceWith([extra, written(first, '20012')]), events });
        store.open(WEEK);

        expect(meetings().map((c) => [c.id, c.started, c.timeSpentSeconds])).toEqual([
          [second.id, second.started, second.timeSpentSeconds],
          [third.id, third.started, third.timeSpentSeconds],
        ]);
      });

      it('holds a saved slot when the reload does not have the worklog yet', () => {
        const made = setup();
        made.store.open(WEEK);
        made.store.setTimeOff('2026-11-04', 'day');
        made.store.goTo(5);
        const [morning, afternoon] = leaveOf(made.store);
        const allIds = made.store.changes().map((c) => c.id);
        made.store.markSaved([morning]);

        made.week.set(evidenceWith([]));
        made.store.open(WEEK);

        const end = endOf(morning);
        expect(leaveOf(made.store).map((c) => c.id)).toEqual([afternoon.id]);
        expect(made.store.changes().map((c) => c.id)).toEqual(
          allIds.filter((id) => id !== morning.id),
        );
        const writes = (made.store.changes() as Create[]).filter((c) => c.kind === 'create');
        expect(writes.filter((c) => overlaps(c, morning.started, end))).toEqual([]);
        expect(
          made.store.estimateItems().filter((i) => i.start < end && i.end > morning.started),
        ).toEqual([]);
      });

      it('shows a saved slot once, as saved and not changeable, until evidence has it', () => {
        const made = setup();
        made.store.open(WEEK);
        made.store.setTimeOff('2026-11-04', 'day');
        made.store.goTo(5);
        const [morning] = leaveOf(made.store);
        made.store.markSaved([morning]);

        const slot = atTime(made.store, morning);
        expect(slot).toHaveLength(1);
        expect(slot[0]).toMatchObject({ kind: 'logged', editable: false });
        expect(slot[0].state).toBeUndefined();
        const review = made.store.reviewStep();
        expect(
          [...review.added, ...review.changed, ...review.deleted].map((r) => r.id),
        ).not.toContain(morning.id);

        made.week.set(evidenceWith([written(morning, '20013')]));
        expect(atTime(made.store, morning).map((item) => item.id)).toEqual(['wl:20013']);
      });

      describe('a saved worklog you then edit', () => {
        const entry = {
          id: 'a',
          kind: 'Admin' as const,
          issueKey: 'GEN-1',
          start: new Date(2026, 10, 4, 9).toISOString(),
          end: new Date(2026, 10, 4, 10).toISOString(),
          description: 'a',
        };
        const print = `GEN-1|${entry.start}|3600`;
        const logged: JiraWorklog = {
          id: '20014',
          issueKey: 'GEN-1',
          started: new Date(entry.start),
          timeSpentSeconds: 3600,
          generated: true,
        };

        it('no longer hides an identical block', () => {
          saveDraft({
            ...freshDraft(KEY),
            step: 5,
            otherWork: [entry],
            saved: [print],
            existingEdits: { '20014': 'deleted' },
          });
          const { store, week } = setup();
          week.set(evidenceWith([logged]));
          store.open(WEEK);
          expect(ids(store, 'other:')).toEqual(['other:a']);
        });

        it('forgets the print once the edit is saved', () => {
          saveDraft({
            ...freshDraft(KEY),
            step: 5,
            saved: [print],
            existingEdits: { '20014': 'deleted' },
          });
          const { store, week } = setup();
          week.set(evidenceWith([logged]));
          store.open(WEEK);
          store.markSaved(store.changes().filter((c) => c.id === 'wl:20014'));
          expect(store.draft().saved).toEqual([]);
        });
      });

      it('asks the reload to read the tickets just saved to', () => {
        const made = setup();
        made.store.open(WEEK);
        made.store.setTimeOff('2026-11-04', 'day');
        made.store.markSaved([made.store.changes()[0]]);
        made.store.reload();
        expect(made.evidenceService.reload).toHaveBeenCalledWith(WEEK, ['LEAVE-1']);
      });
    });

    it('stores a result straight away, not after the delay', () => {
      const store = setupLeave('LEAVE-1');
      const [first] = store.changes() as Create[];
      store.markSaved([first]);
      expect(storedDraft(KEY)?.saved).toEqual([
        `${first.issueKey}|${first.started.toISOString()}|${first.timeSpentSeconds}`,
      ]);
    });
  });

  it('warns about a block with no ticket, by its time', () => {
    const entry = {
      id: 'a',
      kind: 'Admin' as const,
      issueKey: '',
      start: new Date(2026, 10, 6, 16).toISOString(),
      end: new Date(2026, 10, 6, 17).toISOString(),
      description: 'a',
    };
    saveDraft({ ...freshDraft(KEY), step: 5, otherWork: [entry] });
    const { store } = setup();
    store.open(WEEK);
    expect(store.changes().map((change) => change.id)).not.toContain('other:a');
    expect(store.reviewStep().checks.map((check) => check.message)).toContain(
      "Fri 16:00–17:00 has no ticket and won't be saved",
    );
  });

  it('leaves leave with no ticket to the leave ticket warning', () => {
    const store = setupLeave('');
    const onLeaveDay = store.reviewStep().checks.filter((check) => check.day.getDate() === 4);
    expect(onLeaveDay.filter((check) => check.message.includes('has no ticket'))).toEqual([]);
  });
});
