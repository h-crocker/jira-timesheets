import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import type { CalendarEventInfo, JiraWorklog } from '../models/domain';
import { EvidenceService, type WeekEvidence } from '../services/evidence.service';
import { SettingsService } from '../services/settings.service';
import { draftStorageKey, freshDraft, saveDraft, storedDraft } from './wizard-draft';
import { SAVE_DELAY_MS, WizardStore } from './wizard-store';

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
