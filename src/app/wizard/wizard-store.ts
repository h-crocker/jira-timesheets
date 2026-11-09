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
import { estimateTicketTime } from '../estimation/estimate';
import { buildChanges, itemPrint, printIssueKey, withSaved, worklogPrint } from './changes';
import type { WorklogChange } from '../services/save-queue';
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
import { reviewView } from './review';
import {
  ESTIMATE_ITEM,
  type TicketWorkView,
  PINNED_ITEM,
  buildEstimateInput,
  buildTicketCards,
  estimateItems,
  idleTickets,
  nextPinId,
  pinFromEstimate,
  pinnedItems,
  separatePinParts,
  testerKeys,
  ticketComment,
  ticketWorkSummary,
  unlinkedPullCards,
} from './ticket-work';
import { weekChecks } from './week-checks';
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

const WORKLOG_ITEM = 'wl:';
const LEAVE_ITEM = 'leave:';
const MEETING_ITEM = 'meeting:';
const TEAMS_ITEM = 'teams:';
const OTHER_ITEM = 'other:';
/** A saved item Jira's search hasn't returned yet: shown, but no longer the wizard's to change. */
const SAVED_ITEM = 'saved:';

/** From step 4 everything in the preview can be changed (D21 for existing worklogs). */
const EVERY_ITEM = [
  WORKLOG_ITEM,
  LEAVE_ITEM,
  MEETING_ITEM,
  TEAMS_ITEM,
  OTHER_ITEM,
  PINNED_ITEM,
  ESTIMATE_ITEM,
];

/** The preview items each step lets you drag, resize and delete, by id prefix. */
const EDITABLE_ITEMS: Record<number, string[]> = {
  2: [MEETING_ITEM],
  3: [TEAMS_ITEM, OTHER_ITEM],
  4: EVERY_ITEM,
  5: EVERY_ITEM,
};

const TICKET_ERRORS: Record<TicketState, string | null> = {
  empty: null,
  unknown: 'No such ticket in Jira',
  checking: null,
  valid: null,
};

const NOTHING_LOADED: WeekEvidence = {
  worklogs: null,
  summaries: new Map(),
  jiraEvidence: [],
  inProgress: [],
  githubEvidence: [],
  unlinkedPulls: [],
  pullTitles: new Map(),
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

  /** Fingerprints of the worklogs Jira returned that you haven't edited. */
  private readonly uneditedPrints = computed(() => {
    const edits = this.draft().existingEdits;
    return new Set(
      (this.evidence().worklogs ?? [])
        .filter((worklog) => edits[worklog.id] === undefined)
        .map(worklogPrint),
    );
  });

  /** What this wizard saved, unless you have since moved or deleted that worklog. */
  private readonly justSavedPrints = computed(() => {
    const edits = this.draft().existingEdits;
    const edited = new Set(
      (this.evidence().worklogs ?? [])
        .filter((worklog) => edits[worklog.id] !== undefined)
        .map(worklogPrint),
    );
    return new Set(this.draft().saved.filter((print) => !edited.has(print)));
  });

  /**
   * Worklogs that already exist. An item matching one is never shown or written: Jira has it.
   * Evidence counts too, for a write that landed after the tab closed, whose result was never
   * recorded; a worklog you have edited doesn't.
   */
  private readonly savedPrints = computed(
    () => new Set([...this.justSavedPrints(), ...this.uneditedPrints()]),
  );

  private unsaved(items: CalendarItem[]): CalendarItem[] {
    const saved = this.savedPrints();
    return items.filter((item) => !saved.has(itemPrint(item)));
  }

  /** Saved items Jira hasn't returned yet, shown as logged time so their slot isn't empty. */
  private savedSlots(items: CalendarItem[]): CalendarItem[] {
    const justSaved = this.justSavedPrints();
    const inJira = this.uneditedPrints();
    const summaries = this.evidence().summaries;
    return items
      .filter((item) => justSaved.has(itemPrint(item)) && !inJira.has(itemPrint(item)))
      .map((item) => ({
        id: `${SAVED_ITEM}${item.id}`,
        issueKey: item.issueKey,
        title: summaries.get(item.issueKey) ?? '',
        start: item.start,
        end: item.end,
        kind: 'logged',
        editable: false,
      }));
  }

  // ---- Preview layers (D13) ----

  /** 1. Existing worklogs, with the wizard's edits. */
  readonly existingItems = computed(() =>
    existingWorklogItems(
      this.evidence().worklogs ?? [],
      this.draft().existingEdits,
      this.evidence().summaries,
    ),
  );

  /**
   * Existing worklogs as far as layout goes. What this wizard saved stays in its own layer, so ids
   * (`leave:<date>:<n>`, `meeting:<row>:<n>`), and the unticks and overrides that use them, hold
   * whether or not Jira has returned it yet.
   */
  private readonly layoutExisting = computed(() => {
    const justSaved = this.justSavedPrints();
    return existingWorklogItems(
      (this.evidence().worklogs ?? []).filter((worklog) => !justSaved.has(worklogPrint(worklog))),
      this.draft().existingEdits,
      this.evidence().summaries,
    );
  });

  /** 2. Leave, in the free working time existing worklogs leave. */
  readonly leaveItems = computed<CalendarItem[]>(() => {
    const draft = this.draft();
    const blocks = buildLeaveBlocks(
      draft.timeOff,
      takenTime(this.layoutExisting()),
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
      [...takenTime(this.layoutExisting()), ...takenTime(this.leaveItems())],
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

  /**
   * Step 3's Teams bursts (D19), in the time existing worklogs, leave, meetings and other work
   * leave free. Other work comes straight from the draft, not `generalItems`, which depends on this.
   */
  readonly burstRows = computed(() => {
    const evidence = this.evidence();
    const draft = this.draft();
    const settings = this.settings();
    const otherWork = draft.otherWork.map((entry) => ({
      start: new Date(entry.start),
      end: new Date(entry.end),
    }));
    const taken = [
      ...takenTime(this.layoutExisting()),
      ...takenTime(this.leaveItems()),
      ...takenTime(this.meetingItems()),
    ];
    const bursts = buildBursts(
      evidence.messages,
      (key) => evidence.messageKeys.has(key),
      taken,
      settings,
      this.weekStart(),
      (id) => draft.bursts[id]?.include === true,
    );
    return burstRows(bursts, draft.bursts, settings.teamsIssueKey || settings.generalIssueKey, {
      overrides: draft.overrides,
      taken,
      otherWork,
    });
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
    return [...bursts, ...other];
  });

  /** Time the layers before ticket work take: what the estimate goes around (D13). */
  private readonly earlierTaken = computed(() => [
    ...takenTime(this.layoutExisting()),
    ...takenTime(this.leaveItems()),
    ...takenTime(this.meetingItems()),
    ...takenTime(this.generalItems()),
  ]);

  /** 5. Blocks you placed or dragged yourself. */
  readonly pinnedItems = computed(() => pinnedItems(this.draft().pinned, this.earlierTaken()));

  /** Pull request links worth using: not ones Jira says don't exist. */
  private readonly prLinks = computed(() => {
    const stateOf = this.ticketStateOf();
    return Object.fromEntries(
      Object.entries(this.draft().prLinks).filter(([, key]) => stateOf(key) !== 'unknown'),
    );
  });

  private readonly estimateInput = computed(() => {
    const evidence = this.evidence();
    const draft = this.draft();
    const settings = this.settings();
    return buildEstimateInput({
      weekStart: this.weekStart(),
      settings: {
        startTime: settings.startTime,
        hoursPerDay: settings.hoursPerDay,
        lunchMinutes: settings.lunchMinutes,
        workDays: settings.workDays,
        generalIssueKey: settings.generalIssueKey,
      },
      taken: this.earlierTaken(),
      pinned: draft.pinned,
      cleared: draft.cleared,
      jiraEvidence: evidence.jiraEvidence,
      githubEvidence: evidence.githubEvidence,
      unlinkedPulls: evidence.unlinkedPulls,
      prLinks: this.prLinks(),
      messages: evidence.messages,
      isValidKey: (key) => evidence.messageKeys.has(key),
      excludedIssueKeys: draft.excludedIssueKeys,
    });
  });

  /** What worklog comments (D24) are made from. */
  private readonly commentContext = computed(() => ({
    weekStart: this.weekStart(),
    evidence: this.estimateInput().evidence,
    testers: testerKeys(this.evidence().jiraEvidence),
    pullTitles: this.evidence().pullTitles,
  }));

  /** 6–8. Reviews and touches, estimates and no-evidence time (estimation.md). */
  readonly estimateItems = computed(() =>
    estimateItems(estimateTicketTime(this.estimateInput()), this.commentContext()),
  );

  /** Step 4's ticket cards. */
  readonly ticketCards = computed(() =>
    buildTicketCards({
      weekStart: this.weekStart(),
      evidence: this.estimateInput().evidence,
      blocks: this.unsaved([
        ...this.estimateItems().filter((item) => item.kind !== 'none'),
        ...this.pinnedItems(),
      ]),
      worklogs: this.evidence().worklogs ?? [],
      summaries: this.knownTickets(),
      testers: this.commentContext().testers,
      excludedIssueKeys: this.draft().excludedIssueKeys,
    }),
  );

  /** Step 4 as shown: the summary, ticket cards, unlinked pull requests and idle tickets. */
  readonly ticketWorkStep = computed<TicketWorkView>(() => {
    const cards = this.ticketCards();
    const noEvidence = this.unsaved(this.estimateItems())
      .filter((item) => item.kind === 'none')
      .reduce((sum, item) => sum + (item.end.getTime() - item.start.getTime()) / 60_000, 0);
    const stateOf = this.ticketStateOf();
    const evidence = this.evidence();
    return {
      summary: ticketWorkSummary(cards, noEvidence),
      cards,
      pulls: unlinkedPullCards(evidence.unlinkedPulls, this.draft().prLinks, this.weekStart()).map(
        (pull) => ({
          ...pull,
          error: pull.link === '' ? null : TICKET_ERRORS[stateOf(pull.link)],
        }),
      ),
      idle: idleTickets(
        evidence.inProgress,
        cards.map((card) => card.key),
      ),
      generalIssueKey: this.settings().generalIssueKey,
    };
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
    // Step 4 shows each ticket's summary, and checks the tickets you link pull requests to.
    const ticketWork =
      this.step() === 4
        ? [
            ...Object.values(this.draft().prLinks).filter(
              (key) => looksLikeIssueKey(key) && !known.has(key),
            ),
            ...this.ticketCards()
              .map((card) => card.key)
              .filter((key) => (known.get(key) ?? '') === ''),
          ]
        : [];
    return [...new Set([...keys, ...ticketWork])];
  });

  /** The preview: the layers up to the current step. */
  readonly previewItems = computed<CalendarItem[]>(() => {
    const step = this.step();
    const layers = [
      ...this.leaveItems(),
      ...(step >= 2 ? this.meetingItems() : []),
      ...(step >= 3 ? this.generalItems() : []),
      ...(step >= 4 ? [...this.pinnedItems(), ...this.estimateItems()] : []),
    ];
    const items = [...this.existingItems(), ...this.unsaved(layers), ...this.savedSlots(layers)];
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

  // ---- Step 5 ----

  private readonly layerItems = computed<CalendarItem[]>(() => [
    ...this.leaveItems(),
    ...this.meetingItems(),
    ...this.generalItems(),
    ...this.pinnedItems(),
    ...this.estimateItems(),
  ]);

  /** What is still to be written. */
  private readonly newItems = computed(() => this.unsaved(this.layerItems()));

  /** Every change, ticked or not. */
  private readonly allChanges = computed(() =>
    buildChanges({
      items: this.newItems(),
      worklogs: this.evidence().worklogs ?? [],
      edits: this.draft().existingEdits,
      unticked: [],
      saved: [...this.savedPrints()],
    }),
  );

  /** What Save writes: the ticked changes (D3). */
  readonly changes = computed(() => {
    const unticked = new Set(this.draft().unticked);
    return this.allChanges().filter((change) => !unticked.has(change.id));
  });

  /** The week as it will be once the ticked changes are saved. */
  private readonly itemsAfterSave = computed(() => {
    const draft = this.draft();
    const edits = Object.fromEntries(
      Object.entries(draft.existingEdits).filter(
        ([id]) => !draft.unticked.includes(`${WORKLOG_ITEM}${id}`),
      ),
    );
    const saved = new Set(this.changes().map((change) => change.id));
    return [
      ...existingWorklogItems(this.evidence().worklogs ?? [], edits, this.evidence().summaries),
      ...this.savedSlots(this.layerItems()),
      ...this.newItems().filter((item) => saved.has(item.id)),
    ].filter((item) => item.state !== 'deleted');
  });

  /** Step 5 as shown. */
  readonly reviewStep = computed(() => {
    const draft = this.draft();
    const settings = this.settings();
    const weekStart = this.weekStart();
    const itemsAfterSave = this.itemsAfterSave();
    return reviewView({
      weekStart,
      settings,
      checks: weekChecks({
        weekStart,
        settings,
        items: itemsAfterSave,
        timeOff: draft.timeOff,
        jiraEvidence: this.evidence().jiraEvidence,
        // Leave with no ticket has its own warning, and blocks Save altogether (D20).
        noTicket: this.newItems().filter(
          (item) => item.kind !== 'leave' && item.issueKey.trim() === '',
        ),
      }),
      leaveTicketMissing: this.leaveItems().length > 0 && settings.leaveIssueKey.trim() === '',
      changes: this.allChanges(),
      newItems: this.newItems(),
      worklogs: this.evidence().worklogs ?? [],
      edits: draft.existingEdits,
      unticked: draft.unticked,
      itemsAfterSave,
    });
  });

  /** Whether the preview can be edited on this step. */
  readonly previewEditable = computed(() => EDITABLE_ITEMS[this.step()] !== undefined);

  /** Whether drawing on the preview adds a block: other work in step 3, ticket time in step 4. */
  readonly previewCreatable = computed(() => this.step() === 3 || this.step() === 4);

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
    const saved = [...new Set(this.draft().saved.map(printIssueKey))];
    void this.evidenceService.reload(this.weekStart(), saved);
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
   * A preview item dragged or resized: meetings in step 2, general work in step 3, anything from
   * step 4. Other work and pinned blocks move themselves; an estimate block becomes a pinned block
   * at the new time; existing worklogs keep the new times in `existingEdits` (D21); the rest in
   * `overrides`.
   */
  moveItem(change: CalendarItemChange): void {
    if (!this.canEdit(change.id)) return;
    const start = change.start.toISOString();
    const end = change.end.toISOString();
    if (change.id.startsWith(ESTIMATE_ITEM)) {
      const item = this.estimateItems().find((i) => i.id === change.id);
      if (item === undefined) return;
      this.change((draft) => ({
        ...draft,
        pinned: [...draft.pinned, pinFromEstimate(item, change, nextPinId(draft.pinned))],
      }));
      return;
    }
    if (change.id.startsWith(PINNED_ITEM)) {
      this.change((draft) => {
        const { pinned, id } = separatePinParts(draft.pinned, this.pinnedItems(), change.id);
        return {
          ...draft,
          pinned: pinned.map((block) => (block.id === id ? { ...block, start, end } : block)),
        };
      });
      return;
    }
    if (change.id.startsWith(WORKLOG_ITEM)) {
      const id = change.id.slice(WORKLOG_ITEM.length);
      this.change((draft) => ({
        ...draft,
        existingEdits: { ...draft.existingEdits, [id]: { start, end } },
      }));
      return;
    }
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
      overrides: {
        ...draft.overrides,
        ...this.burstPartTimes(change.id),
        [change.id]: { start, end },
      },
    }));
  }

  /**
   * A preview item deleted: a meeting is unticked, a Teams burst unticked, other work removed.
   * From step 4: an estimate or pinned block leaves its time empty (`cleared`), an existing
   * worklog is marked for deletion (D21) and leave is removed.
   */
  deleteItem(id: string): void {
    if (!this.canEdit(id)) return;
    const owner = id.slice(id.indexOf(':') + 1, id.lastIndexOf(':'));
    if (id.startsWith(MEETING_ITEM)) this.setMeeting(owner, { attended: false });
    else if (id.startsWith(TEAMS_ITEM)) this.setBurst(owner, { include: false });
    else if (id.startsWith(OTHER_ITEM)) this.removeOtherWork(id.slice(OTHER_ITEM.length));
    else if (id.startsWith(ESTIMATE_ITEM) || id.startsWith(PINNED_ITEM)) this.clearItem(id);
    else if (id.startsWith(WORKLOG_ITEM)) {
      const worklogId = id.slice(WORKLOG_ITEM.length);
      this.change((draft) => ({
        ...draft,
        existingEdits: { ...draft.existingEdits, [worklogId]: 'deleted' },
      }));
    } else if (id.startsWith(LEAVE_ITEM)) {
      this.change((draft) => ({ ...draft, overrides: { ...draft.overrides, [id]: 'deleted' } }));
    }
  }

  /** Empties an estimate or pinned block's time, so nothing is estimated there. */
  private clearItem(id: string): void {
    const item = [...this.estimateItems(), ...this.pinnedItems()].find((i) => i.id === id);
    if (item === undefined) return;
    this.change((draft) => {
      const pin = id.startsWith(PINNED_ITEM)
        ? separatePinParts(draft.pinned, this.pinnedItems(), id)
        : { pinned: draft.pinned, id: null };
      return {
        ...draft,
        pinned: pin.pinned.filter((block) => block.id !== pin.id),
        cleared: [
          ...draft.cleared,
          { start: item.start.toISOString(), end: item.end.toISOString() },
        ],
      };
    });
  }

  /** The other parts of a burst piece cut in two stay where they are when one part is moved. */
  private burstPartTimes(id: string): WizardDraft['overrides'] {
    if (!id.startsWith(TEAMS_ITEM)) return {};
    const root = id.split('~')[0];
    const parts = this.generalItems().filter(
      (item) => item.id === root || item.id.startsWith(`${root}~`),
    );
    if (parts.length <= 1) return {};
    return Object.fromEntries(
      parts.map((item) => [
        item.id,
        { start: item.start.toISOString(), end: item.end.toISOString() },
      ]),
    );
  }

  /** Ticks or unticks a ticket in step 4: an unticked one's evidence is ignored. */
  setIncluded(issueKey: string, include: boolean): void {
    this.change((draft) => {
      const others = draft.excludedIssueKeys.filter((key) => key !== issueKey);
      return { ...draft, excludedIssueKeys: include ? others : [...others, issueKey] };
    });
  }

  /** Links a pull request with no ticket ("owner/repo#123") to one; '' removes the link. */
  linkPull(name: string, issueKey: string): void {
    this.change((draft) => {
      const rest = Object.fromEntries(Object.entries(draft.prLinks).filter(([n]) => n !== name));
      return { ...draft, prLinks: issueKey === '' ? rest : { ...rest, [name]: issueKey } };
    });
  }

  /**
   * Adds time from the work form in step 4 as a pinned block. Returns why it wasn't, when it
   * overlaps time already taken. Ticket work takes the ticket-work comment (D24); time on the
   * general ticket is general work, "Kind: description".
   */
  saveTicketTime(value: WorkFormValue): string | null {
    const taken: TakenBlock[] = [
      ...this.existingItems().filter((item) => item.state !== 'deleted'),
      ...this.leaveItems(),
      ...this.meetingItems(),
      ...this.generalItems(),
      ...this.pinnedItems(),
    ].map((item) => ({
      title:
        item.kind === 'logged'
          ? `${item.issueKey} ${item.title}`.trim()
          : item.title || item.issueKey,
      start: item.start,
      end: item.end,
    }));
    const interval = workInterval(value);
    const overlap = overlapMessage(interval, taken);
    if (overlap !== null) return overlap;
    const general = value.issueKey === this.settings().generalIssueKey;
    const comment = general
      ? workComment(value.kind, value.description)
      : ticketComment(value.issueKey, this.commentContext());
    this.change((draft) => ({
      ...draft,
      pinned: [
        ...draft.pinned,
        {
          id: nextPinId(draft.pinned),
          issueKey: value.issueKey,
          start: interval.start.toISOString(),
          end: interval.end.toISOString(),
          kind: general ? 'general' : 'ticket',
          comment,
        },
      ],
    }));
    return null;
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
   * time already taken: existing worklogs, leave, meetings or other entries. Ticked bursts give
   * way to it (D19).
   */
  saveOtherWork(value: WorkFormValue): string | null {
    const ownId = value.id === null ? null : `${OTHER_ITEM}${value.id}`;
    const taken: TakenBlock[] = [
      ...this.existingItems().filter((item) => item.state !== 'deleted'),
      ...this.leaveItems(),
      ...this.meetingItems(),
      ...this.generalItems().filter((item) => item.id !== ownId && !item.id.startsWith(TEAMS_ITEM)),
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

  /** Ticks or unticks changes in step 5. */
  setTicked(ids: string[], ticked: boolean): void {
    this.change((draft) => {
      const others = draft.unticked.filter((id) => !ids.includes(id));
      return { ...draft, unticked: ticked ? others : [...others, ...ids] };
    });
  }

  /**
   * Records changes Jira has accepted so saving again can't repeat them. Stored at once, not after
   * the usual delay: closing the tab mid-save mustn't forget what was written.
   */
  markSaved(changes: WorklogChange[]): void {
    this.cancelSave();
    this.draft.update((draft) => withSaved(draft, changes, this.evidence().worklogs ?? []));
    this.write();
  }

  /** Everything was saved: the draft is finished with (D4). */
  clearSavedDraft(): void {
    this.cancelSave();
    clearDraft(this.draft().weekKey);
    this.saved.set(false);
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
