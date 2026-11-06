import { DestroyRef, Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import type { CalendarItem } from '../components/week-calendar/calendar-types';
import {
  EVIDENCE_SOURCES,
  EvidenceService,
  type EvidenceSource,
  type WeekEvidence,
} from '../services/evidence.service';
import { weekKey } from '../services/schedule-time';
import { SettingsService } from '../services/settings.service';
import { existingWorklogItems, takenTime } from './existing-worklogs';
import { buildLeaveBlocks, outOfOfficeSuggestions } from './leave';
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

  readonly settings = this.settingsService.settings;

  private readonly week = signal<Date | null>(null);
  private readonly evidenceSource = signal<(() => WeekEvidence) | null>(null);

  readonly draft = signal<WizardDraft>(freshDraft(''));
  /** Whether the draft as it is now is in localStorage. */
  readonly saved = signal(false);
  /** A new draft takes Outlook's out-of-office suggestions once they are known (D18). */
  private readonly suggestionsPending = signal(false);
  private saveTimer: ReturnType<typeof setTimeout> | null = null;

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

  /** The preview: the layers up to the current step. */
  readonly previewItems = computed<CalendarItem[]>(() => [
    ...this.existingItems(),
    ...this.leaveItems(),
  ]);

  constructor() {
    inject(DestroyRef).onDestroy(() => this.flush());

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
