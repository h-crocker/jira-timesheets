import { DestroyRef, Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import type { CalendarItem } from '../components/week-calendar/calendar-types';
import type { CalendarItemChange } from '../components/week-calendar/week-calendar';
import {
  EVIDENCE_SOURCES,
  EvidenceService,
  type EvidenceSource,
  type WeekEvidence,
} from '../services/evidence.service';
import { JiraIntegrationService } from '../services/jira-integration.service';
import { rememberMapping } from '../services/meeting-mappings';
import { weekKey } from '../services/schedule-time';
import { SettingsService } from '../services/settings.service';
import { existingWorklogItems, takenTime } from './existing-worklogs';
import { buildLeaveBlocks, outOfOfficeSuggestions } from './leave';
import {
  type MeetingAnswer,
  type TicketState,
  buildMeetingBlocks,
  buildMeetingRows,
  looksLikeIssueKey,
  meetingStep,
  meetingTicketOptions,
  ticketState,
} from './meetings';
import { applyOverrides } from './overrides';
import {
  type LeaveComment,
  type TimeOffChoice,
  type WizardDraft,
  type WizardStep,
  clearDraft,
  freshDraft,
  saveDraft,
  storedDraft,
} from './wizard-draft';

/** Changes are written to localStorage this long after the last one. */
export const SAVE_DELAY_MS = 300;

/** Tickets typed for meetings are checked against Jira this long after the last change. */
export const TICKET_CHECK_DELAY_MS = 400;

const MEETING_ITEM = 'meeting:';

const NOTHING_LOADED: WeekEvidence = {
  worklogs: null,
  summaries: new Map(),
  jiraEvidence: [],
  inProgress: [],
  githubEvidence: [],
  unlinkedPulls: [],
  events: [],
  messages: [],
  status: {
    jira: { state: 'loading' },
    github: { state: 'loading' },
    outlook: { state: 'loading' },
    teams: { state: 'loading' },
  },
};

/**
 * The wizard's state for one week: the draft (saved as you go), what has been loaded, and the
 * preview's layers in the order of D13, each from a pure function in `src/app/wizard/`.
 */
@Injectable()
export class WizardStore {
  private readonly evidenceService = inject(EvidenceService);
  private readonly settingsService = inject(SettingsService);
  private readonly jira = inject(JiraIntegrationService);

  readonly settings = this.settingsService.settings;

  private readonly week = signal<Date | null>(null);
  private readonly evidenceSource = signal<(() => WeekEvidence) | null>(null);

  readonly draft = signal<WizardDraft>(freshDraft(''));
  /** Whether the draft as it is now is in localStorage. */
  readonly saved = signal(false);
  /** A new draft takes Outlook's out-of-office suggestions once they are known (D18). */
  private readonly suggestionsPending = signal(false);
  private saveTimer: ReturnType<typeof setTimeout> | null = null;

  /** What Jira said about tickets typed for meetings: their summary, or null when unknown. */
  private readonly lookups = signal<ReadonlyMap<string, string | null>>(new Map());
  /** Tickets asked about, or being asked about, so each is asked once. */
  private readonly requested = new Set<string>();
  private lookupTimer: ReturnType<typeof setTimeout> | null = null;

  readonly weekStart = computed(() => this.week() ?? new Date(0));
  readonly evidence = computed(() => this.evidenceSource()?.() ?? NOTHING_LOADED);
  readonly status = computed(() => this.evidence().status);
  /** Whether any source is still being read. */
  readonly loading = computed(() =>
    EVIDENCE_SOURCES.some((source) => this.status()[source].state === 'loading'),
  );

  readonly step = computed(() => this.draft().step);
  /** Steps you have been on, other than the current one. */
  readonly doneSteps = computed(() => this.draft().visited.filter((step) => step !== this.step()));

  readonly outOfOffice = computed(() =>
    outOfOfficeSuggestions(this.evidence().events, this.settings(), this.weekStart()),
  );

  // ---- Preview layers (D13) ----

  /** 1. Existing worklogs, with the wizard's edits. */
  readonly existingItems = computed(() =>
    existingWorklogItems(
      this.evidence().worklogs ?? [],
      this.draft().existingEdits,
      this.evidence().summaries,
    ),
  );

  /** 2. Leave, in the free working time existing worklogs leave. */
  readonly leaveItems = computed<CalendarItem[]>(() => {
    const draft = this.draft();
    const blocks = buildLeaveBlocks(
      draft.timeOff,
      takenTime(this.existingItems()),
      this.settings(),
      this.weekStart(),
    );
    const items = blocks.map((block): CalendarItem => ({
      id: block.id,
      issueKey: block.issueKey,
      title: draft.leaveComment,
      start: block.start,
      end: block.end,
      kind: 'leave',
      state: 'new',
      editable: true,
    }));
    return applyOverrides(items, draft.overrides);
  });

  /** Step 2's meetings, with your answers or their defaults. */
  readonly meetingRows = computed(() =>
    buildMeetingRows(
      this.evidence().events,
      this.draft().meetings,
      this.settings().meetingMappings,
      this.settings(),
      this.weekStart(),
    ),
  );

  private readonly allMeetingRows = computed(() => [
    ...this.meetingRows().days.flatMap((day) => day.rows),
    ...this.meetingRows().declined,
  ]);

  /** 3. Attended meetings, in the time existing worklogs and leave leave free. */
  readonly meetingBlocks = computed(() =>
    buildMeetingBlocks(
      this.meetingRows().days.flatMap((day) => day.rows),
      [...takenTime(this.existingItems()), ...takenTime(this.leaveItems())],
    ),
  );

  readonly meetingItems = computed<CalendarItem[]>(() => {
    const items = this.meetingBlocks().blocks.map((block): CalendarItem => ({
      id: block.id,
      issueKey: block.issueKey,
      title: block.comment,
      start: block.start,
      end: block.end,
      kind: 'meeting',
      state: 'new',
      editable: true,
    }));
    return applyOverrides(items, this.draft().overrides);
  });

  /** Tickets Jira knows (a summary, '' when not read) or doesn't (null). */
  private readonly knownTickets = computed<ReadonlyMap<string, string | null>>(() => {
    const evidence = this.evidence();
    const known = new Map<string, string | null>();
    // Evidence only names tickets Jira knows.
    for (const item of [...evidence.jiraEvidence, ...evidence.githubEvidence]) {
      known.set(item.issueKey, '');
    }
    for (const [key, summary] of evidence.summaries) known.set(key, summary);
    for (const [key, summary] of this.lookups()) {
      if (summary !== null || !known.has(key)) known.set(key, summary);
    }
    return known;
  });

  private readonly canCheckTickets = computed(() => this.settingsService.credentials() !== null);

  private readonly ticketStateOf = computed(() => {
    const known = this.knownTickets();
    const canCheck = this.canCheckTickets();
    return (key: string): TicketState => ticketState(key, known, canCheck);
  });

  /** Step 2 as shown, with ticket errors and how many meetings still need a ticket. */
  readonly meetingStep = computed(() =>
    meetingStep(this.meetingRows(), this.meetingBlocks().alreadyLogged, this.ticketStateOf()),
  );

  /** Tickets offered for meetings. */
  readonly meetingTicketOptions = computed(() => {
    const evidence = this.evidence();
    return meetingTicketOptions(
      this.settings().meetingMappings,
      [...evidence.jiraEvidence, ...evidence.githubEvidence],
      (evidence.worklogs ?? []).map((worklog) => worklog.issueKey),
      this.knownTickets(),
      this.weekStart(),
    );
  });

  /** Tickets of ticked meetings to ask Jira about. */
  private readonly ticketsToCheck = computed(() => {
    if (!this.canCheckTickets()) return [];
    const known = this.knownTickets();
    const logged = this.meetingBlocks().alreadyLogged;
    const keys = this.meetingRows()
      .days.flatMap((day) => day.rows)
      .filter((row) => row.attended && !logged.has(row.id))
      .map((row) => row.issueKey)
      .filter((key) => looksLikeIssueKey(key) && !known.has(key));
    return [...new Set(keys)];
  });

  /** The preview: the layers up to the current step. */
  readonly previewItems = computed<CalendarItem[]>(() => {
    const step = this.step();
    const items = [
      ...this.existingItems(),
      ...this.leaveItems(),
      ...(step >= 2 ? this.meetingItems() : []),
    ];
    // In step 2 only meetings can be dragged, resized or deleted.
    return step === 2
      ? items.map((item) => (item.kind === 'meeting' ? item : { ...item, editable: false }))
      : items;
  });

  /** Whether the preview can be edited on this step. */
  readonly previewEditable = computed(() => this.step() === 2);

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.flush();
      if (this.lookupTimer !== null) clearTimeout(this.lookupTimer);
    });

    // Tickets typed for meetings are checked against Jira once you stop typing.
    effect(() => {
      const keys = this.ticketsToCheck();
      untracked(() => this.scheduleTicketCheck(keys));
    });

    // A new draft takes Outlook's suggestions once the week's events are in (D18), only on days
    // you haven't answered yet. A draft read back from storage never does.
    effect(() => {
      if (!this.suggestionsPending()) return;
      const outlook = this.status().outlook.state;
      if (outlook === 'loading') return;
      untracked(() => {
        this.suggestionsPending.set(false);
        if (outlook !== 'done') return;
        const suggested = Object.entries(this.outOfOffice());
        const answered = this.draft().timeOff;
        const fresh = suggested.filter(([date]) => answered[date] === undefined);
        if (fresh.length === 0) return;
        this.change((draft) => ({
          ...draft,
          timeOff: {
            ...draft.timeOff,
            ...Object.fromEntries(fresh.map(([date, s]) => [date, s.choice])),
          },
        }));
      });
    });
  }

  /** Opens the week: its saved draft, or a fresh one, and starts loading its data. */
  open(weekStart: Date): void {
    this.flush();
    const key = weekKey(weekStart);
    const stored = storedDraft(key);
    this.week.set(weekStart);
    this.evidenceSource.set(this.evidenceService.week(weekStart));
    this.draft.set(stored ?? freshDraft(key));
    this.saved.set(stored !== null);
    this.suggestionsPending.set(stored === null);
  }

  /** Reads everything again (the header's refresh button). */
  reload(): void {
    void this.evidenceService.reload(this.weekStart());
  }

  retry(source: EvidenceSource): void {
    void this.evidenceService.retry(this.weekStart(), source);
  }

  goTo(step: WizardStep): void {
    this.change((draft) => ({
      ...draft,
      step,
      visited: draft.visited.includes(step) ? draft.visited : [...draft.visited, step],
    }));
  }

  next(): void {
    const step = this.step();
    if (step === 2) this.rememberMeetingTickets();
    if (step < 5) this.goTo((step + 1) as WizardStep);
  }

  back(): void {
    const step = this.step();
    if (step > 1) this.goTo((step - 1) as WizardStep);
  }

  setTimeOff(date: string, choice: TimeOffChoice): void {
    this.change((draft) => ({ ...draft, timeOff: { ...draft.timeOff, [date]: choice } }));
  }

  setLeaveComment(leaveComment: LeaveComment): void {
    this.change((draft) => ({ ...draft, leaveComment }));
  }

  /** Your answer for one meeting; the rest of it stays as shown. */
  setMeeting(eventId: string, change: Partial<MeetingAnswer>): void {
    const row = this.allMeetingRows().find((r) => r.id === eventId);
    if (row === undefined) return;
    const answer: MeetingAnswer = {
      attended: row.attended,
      issueKey: row.issueKey,
      remember: row.remember,
      ...change,
    };
    this.change((draft) => ({ ...draft, meetings: { ...draft.meetings, [eventId]: answer } }));
  }

  /** A preview item dragged or resized: only meetings, in step 2. */
  moveItem(change: CalendarItemChange): void {
    if (!this.previewEditable() || !change.id.startsWith(MEETING_ITEM)) return;
    const times = { start: change.start.toISOString(), end: change.end.toISOString() };
    this.change((draft) => ({ ...draft, overrides: { ...draft.overrides, [change.id]: times } }));
  }

  /** A preview item deleted: for a meeting, in step 2, unticks the meeting. */
  deleteItem(id: string): void {
    if (!this.previewEditable() || !id.startsWith(MEETING_ITEM)) return;
    this.setMeeting(id.slice(MEETING_ITEM.length, id.lastIndexOf(':')), { attended: false });
  }

  /** Forgets the week's answers and starts again. */
  discard(): void {
    this.cancelSave();
    const key = this.draft().weekKey;
    clearDraft(key);
    this.draft.set(freshDraft(key));
    this.saved.set(false);
    this.suggestionsPending.set(true);
  }

  /** Writes a pending change now. */
  flush(): void {
    if (this.saveTimer === null) return;
    this.cancelSave();
    this.write();
  }

  /**
   * Remembers the tickets of ticked meetings with Remember ticked (D17), unless it is already
   * the remembered one.
   */
  private rememberMeetingTickets(): void {
    const stateOf = this.ticketStateOf();
    const rows = this.meetingStep()
      .days.flatMap((day) => day.rows)
      .filter((row) => row.ticked && row.remember && !row.remembered)
      .filter((row) => stateOf(row.issueKey) === 'valid');
    if (rows.length === 0) return;
    const now = new Date().toISOString();
    const mappings = rows.reduce(
      (all, row) =>
        rememberMapping(
          all,
          { seriesId: row.seriesId, subject: row.subject, issueKey: row.issueKey },
          now,
        ),
      this.settings().meetingMappings,
    );
    this.settingsService.updateSettings({ meetingMappings: mappings });
  }

  /** Asks Jira about `keys` once nothing has changed for a moment. */
  private scheduleTicketCheck(keys: string[]): void {
    if (this.lookupTimer !== null) clearTimeout(this.lookupTimer);
    this.lookupTimer = null;
    const fresh = keys.filter((key) => !this.requested.has(key));
    if (fresh.length === 0) return;
    this.lookupTimer = setTimeout(() => {
      this.lookupTimer = null;
      fresh.forEach((key) => this.requested.add(key));
      this.jira
        .fetchIssueSummaries(fresh)
        .then((found) =>
          this.lookups.update(
            (known) =>
              new Map([...known, ...fresh.map((key) => [key, found.get(key) ?? null] as const)]),
          ),
        )
        // Jira couldn't be asked: ask again when the ticket next changes.
        .catch(() => fresh.forEach((key) => this.requested.delete(key)));
    }, TICKET_CHECK_DELAY_MS);
  }

  private change(update: (draft: WizardDraft) => WizardDraft): void {
    this.draft.update(update);
    this.cancelSave();
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.write();
    }, SAVE_DELAY_MS);
  }

  private write(): void {
    try {
      saveDraft(this.draft());
      this.saved.set(true);
    } catch {
      // Storage full or blocked: the answers stay on screen, just not saved.
      this.saved.set(false);
    }
  }

  private cancelSave(): void {
    if (this.saveTimer !== null) clearTimeout(this.saveTimer);
    this.saveTimer = null;
  }
}
