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
import { buildBursts, burstBlocks, burstRows, burstStepRows } from './bursts';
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
import {
  type TakenBlock,
  type WorkFormValue,
  entryFromForm,
  nextWorkId,
  otherWorkRows,
  overlapMessage,
  workComment,
  workDays,
  workInterval,
} from './other-work';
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
const TEAMS_ITEM = 'teams:';
const OTHER_ITEM = 'other:';

/** The preview items each step lets you drag, resize and delete, by id prefix. */
const EDITABLE_ITEMS: Record<number, string[]> = {
  2: [MEETING_ITEM],
  3: [TEAMS_ITEM, OTHER_ITEM],
};

const NOTHING_LOADED: WeekEvidence = {
  worklogs: null,
  summaries: new Map(),
  jiraEvidence: [],
  inProgress: [],
  githubEvidence: [],
  unlinkedPulls: [],
  events: [],
  messages: [],
  messageKeys: new Set(),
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

  /** Step 3's Teams bursts (D19), in the time existing worklogs, leave and meetings leave free. */
  readonly burstRows = computed(() => {
    const evidence = this.evidence();
    const bursts = buildBursts(
      evidence.messages,
      (key) => evidence.messageKeys.has(key),
      [
        ...takenTime(this.existingItems()),
        ...takenTime(this.leaveItems()),
        ...takenTime(this.meetingItems()),
      ],
      this.settings(),
      this.weekStart(),
    );
    return burstRows(bursts, this.draft().bursts, this.settings().generalIssueKey);
  });

  /** Step 3's bursts as shown, with ticket errors. */
  readonly burstStep = computed(() => burstStepRows(this.burstRows(), this.ticketStateOf()));

  /** Step 3's "Other work" list. */
  readonly otherWorkRows = computed(() => otherWorkRows(this.draft().otherWork));

  /** The days other work can be added on. */
  readonly workDays = computed(() => workDays(this.weekStart(), this.settings().workDays));

  /** 4. General work: ticked bursts and other work you added. */
  readonly generalItems = computed<CalendarItem[]>(() => {
    const draft = this.draft();
    const bursts = burstBlocks(this.burstRows()).map((block): CalendarItem => ({
      id: block.id,
      issueKey: block.issueKey,
      title: block.comment,
      start: block.start,
      end: block.end,
      kind: 'general',
      state: 'new',
      editable: true,
    }));
    const other = draft.otherWork.map((entry): CalendarItem => ({
      id: `${OTHER_ITEM}${entry.id}`,
      issueKey: entry.issueKey,
      title: workComment(entry.kind, entry.description),
      start: new Date(entry.start),
      end: new Date(entry.end),
      kind: 'general',
      state: 'new',
      editable: true,
    }));
    return [...applyOverrides(bursts, draft.overrides), ...other];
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

  /** Tickets offered for general work: the general work ticket first, then those for meetings. */
  readonly generalTicketOptions = computed(() => {
    const general = this.settings().generalIssueKey;
    const others = this.meetingTicketOptions().filter((option) => option.key !== general);
    if (general === '') return others;
    return [{ key: general, summary: this.knownTickets().get(general) ?? '' }, ...others];
  });

  /** Tickets of ticked meetings and bursts to ask Jira about. */
  private readonly ticketsToCheck = computed(() => {
    if (!this.canCheckTickets()) return [];
    const known = this.knownTickets();
    const logged = this.meetingBlocks().alreadyLogged;
    const keys = [
      ...this.meetingRows()
        .days.flatMap((day) => day.rows)
        .filter((row) => row.attended && !logged.has(row.id))
        .map((row) => row.issueKey),
      ...this.burstRows()
        .filter((row) => row.ticked)
        .map((row) => row.issueKey),
    ].filter((key) => looksLikeIssueKey(key) && !known.has(key));
    return [...new Set(keys)];
  });

  /** The preview: the layers up to the current step. */
  readonly previewItems = computed<CalendarItem[]>(() => {
    const step = this.step();
    const items = [
      ...this.existingItems(),
      ...this.leaveItems(),
      ...(step >= 2 ? this.meetingItems() : []),
      ...(step >= 3 ? this.generalItems() : []),
    ];
    // In steps 2 and 3 only that step's items can be dragged, resized or deleted.
    const prefixes = EDITABLE_ITEMS[step];
    return prefixes === undefined
      ? items
      : items.map((item) =>
          prefixes.some((prefix) => item.id.startsWith(prefix))
            ? item
            : { ...item, editable: false },
        );
  });

  /** Whether the preview can be edited on this step. */
  readonly previewEditable = computed(() => EDITABLE_ITEMS[this.step()] !== undefined);

  /** Whether drawing on the preview adds a block: other work, in step 3. */
  readonly previewCreatable = computed(() => this.step() === 3);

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

  /**
   * A preview item dragged or resized: meetings in step 2, general work in step 3. Other work
   * moves the entry itself; the rest keep the new times in `overrides`.
   */
  moveItem(change: CalendarItemChange): void {
    if (!this.canEdit(change.id)) return;
    const start = change.start.toISOString();
    const end = change.end.toISOString();
    if (change.id.startsWith(OTHER_ITEM)) {
      const id = change.id.slice(OTHER_ITEM.length);
      this.change((draft) => ({
        ...draft,
        otherWork: draft.otherWork.map((entry) =>
          entry.id === id ? { ...entry, start, end } : entry,
        ),
      }));
      return;
    }
    this.change((draft) => ({
      ...draft,
      overrides: { ...draft.overrides, [change.id]: { start, end } },
    }));
  }

  /**
   * A preview item deleted: a meeting (step 2) or a Teams burst (step 3) is unticked, other work
   * (step 3) removed.
   */
  deleteItem(id: string): void {
    if (!this.canEdit(id)) return;
    const owner = id.slice(id.indexOf(':') + 1, id.lastIndexOf(':'));
    if (id.startsWith(MEETING_ITEM)) this.setMeeting(owner, { attended: false });
    else if (id.startsWith(TEAMS_ITEM)) this.setBurst(owner, { include: false });
    else if (id.startsWith(OTHER_ITEM)) this.removeOtherWork(id.slice(OTHER_ITEM.length));
  }

  /** Your answer for one Teams burst; the rest of it stays as shown. */
  setBurst(burstId: string, change: Partial<WizardDraft['bursts'][string]>): void {
    const row = this.burstRows().find((r) => r.id === burstId);
    if (row === undefined) return;
    const answer = { include: row.ticked, issueKey: row.issueKey, ...change };
    this.change((draft) => ({ ...draft, bursts: { ...draft.bursts, [burstId]: answer } }));
  }

  /**
   * Adds other work, or saves the entry being edited. Returns why it wasn't, when it overlaps
   * time already taken: existing worklogs, leave, meetings, ticked bursts or other entries.
   */
  saveOtherWork(value: WorkFormValue): string | null {
    const ownId = value.id === null ? null : `${OTHER_ITEM}${value.id}`;
    const taken: TakenBlock[] = [
      ...this.existingItems().filter((item) => item.state !== 'deleted'),
      ...this.leaveItems(),
      ...this.meetingItems(),
      ...this.generalItems().filter((item) => item.id !== ownId),
    ].map((item) => ({
      title:
        item.kind === 'logged'
          ? `${item.issueKey} ${item.title}`.trim()
          : item.title || item.issueKey,
      start: item.start,
      end: item.end,
    }));
    const overlap = overlapMessage(workInterval(value), taken);
    if (overlap !== null) return overlap;
    this.change((draft) => {
      const entry = entryFromForm(value, value.id ?? nextWorkId(draft.otherWork));
      const exists = draft.otherWork.some((e) => e.id === entry.id);
      return {
        ...draft,
        otherWork: exists
          ? draft.otherWork.map((e) => (e.id === entry.id ? entry : e))
          : [...draft.otherWork, entry],
      };
    });
    return null;
  }

  removeOtherWork(id: string): void {
    this.change((draft) => ({
      ...draft,
      otherWork: draft.otherWork.filter((entry) => entry.id !== id),
    }));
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

  /** Whether a preview item can be changed on this step. */
  private canEdit(id: string): boolean {
    return (EDITABLE_ITEMS[this.step()] ?? []).some((prefix) => id.startsWith(prefix));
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
