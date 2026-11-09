import { Component, DestroyRef, computed, effect, inject, signal, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { Dialog } from '../../components/dialog/dialog';
import {
  type BurstIncludeChange,
  type BurstTicketChange,
  GeneralWorkStep,
} from '../../components/general-work-step/general-work-step';
import { Icon } from '../../components/icon/icon';
import {
  MeetingsStep,
  type MeetingAttendedChange,
  type MeetingRememberChange,
  type MeetingTicketChange,
} from '../../components/meetings-step/meetings-step';
import {
  type PullLinkChange,
  type TicketIncludeChange,
  TicketWorkStep,
} from '../../components/ticket-work-step/ticket-work-step';
import { ReviewStep, type TickChange } from '../../components/review-step/review-step';
import { SaveDialog } from '../../components/save-dialog/save-dialog';
import { TimeOffStep, type TimeOffChange } from '../../components/time-off-step/time-off-step';
import {
  type CalendarItemChange,
  type CalendarRange,
  WeekCalendarComponent,
} from '../../components/week-calendar/week-calendar';
import { formatWeekLabel } from '../../components/week-nav/week-label';
import { WizardStepper } from '../../components/wizard-stepper/wizard-stepper';
import { EVIDENCE_SOURCES, type EvidenceSource } from '../../services/evidence.service';
import { JiraIntegrationService } from '../../services/jira-integration.service';
import { DEFAULT_CONCURRENCY } from '../../services/save-queue';
import { parseDateKey, startOfWeek, weekKey } from '../../services/schedule-time';
import { SettingsService } from '../../services/settings.service';
import { WeekCache } from '../../services/week-cache';
import {
  type WorkFormValue,
  formFromEntry,
  formFromRange,
  newWorkForm,
} from '../../wizard/other-work';
import { SaveRun } from '../../wizard/save-run';
import { timeOffDays } from '../../wizard/time-off-days';
import type { LeaveComment, WizardStep } from '../../wizard/wizard-draft';
import { WizardStore } from '../../wizard/wizard-store';

const MINUTE = 60_000;

const SOURCE_NAMES: Record<EvidenceSource, string> = {
  jira: 'Jira',
  github: 'GitHub',
  outlook: 'Outlook',
  teams: 'Teams',
};

/** What each step reads; the step waits while these load. */
const STEP_SOURCES: Record<number, EvidenceSource[]> = {
  1: [],
  2: ['outlook'],
  3: ['teams'],
  4: ['jira', 'github'],
  5: [],
};

/** Sources a step can't do without: the step says so and lets you carry on. */
const STEP_NEEDS: Record<number, EvidenceSource | null> = {
  1: null,
  2: 'outlook',
  3: 'teams',
  4: null,
  5: null,
};

const NEXT_LABELS: Record<number, string> = {
  1: 'Next: Meetings',
  2: 'Next: General work',
  3: 'Next: Ticket work',
  4: 'Next: Review',
};

const CHECK_ICONS = { loading: 'clock', done: 'check', error: 'alert', 'not-connected': 'plug' };

/** The week the route names, as its Monday; this week when the key isn't a date. */
function weekFromKey(key: string | null): Date {
  return startOfWeek((key === null ? null : parseDateKey(key)) ?? new Date());
}

/** The timesheet wizard for one week (D2): header, step panel and live preview. */
@Component({
  selector: 'app-wizard-page',
  imports: [
    Dialog,
    GeneralWorkStep,
    Icon,
    MeetingsStep,
    ReviewStep,
    SaveDialog,
    TicketWorkStep,
    TimeOffStep,
    WeekCalendarComponent,
    WizardStepper,
  ],
  providers: [WizardStore],
  templateUrl: './wizard-page.html',
  styleUrl: './wizard-page.scss',
})
export class WizardPage {
  protected readonly store = inject(WizardStore);
  private readonly settingsService = inject(SettingsService);
  private readonly router = inject(Router);
  private readonly jira = inject(JiraIntegrationService);
  private readonly weekCache = inject(WeekCache);
  private readonly params = toSignal(inject(ActivatedRoute).paramMap);

  readonly weekStart = computed(() => weekFromKey(this.params()?.get('weekKey') ?? null));
  readonly weekKey = computed(() => weekKey(this.weekStart()));
  readonly settings = this.settingsService.settings;
  readonly weekLabel = computed(() => formatWeekLabel(this.weekStart(), this.settings().workDays));

  readonly step = this.store.step;
  readonly nextLabel = computed(() => NEXT_LABELS[this.step()] ?? '');

  /** Why Next is disabled, or null: in step 2, meetings still needing a ticket. */
  readonly nextBlocked = computed(() => {
    if (this.step() !== 2) return null;
    const missing = this.store.meetingStep().missing;
    if (missing === 0) return null;
    return `Choose a ticket for ${missing} ${missing === 1 ? 'meeting' : 'meetings'}`;
  });

  readonly outlookLoaded = computed(() => this.store.status().outlook.state === 'done');
  readonly teamsLoaded = computed(() => this.store.status().teams.state === 'done');
  /** Jira and GitHub have been read (or aren't connected), so step 4 knows what there is. */
  readonly ticketsLoaded = computed(() => {
    const status = this.store.status();
    return status.jira.state !== 'loading' && status.github.state !== 'loading';
  });

  /** Step 3's and step 4's work form: its starting values while open, else null. */
  readonly workForm = signal<WorkFormValue | null>(null);
  /** Why the work form's last submission wasn't added. */
  readonly workFormError = signal<string | null>(null);

  /** The loading checklist: shown while anything loads or has failed. */
  readonly checklist = computed(() => {
    const status = this.store.status();
    return EVIDENCE_SOURCES.map((source) => {
      const state = status[source];
      const text =
        state.state === 'loading'
          ? 'Reading…'
          : state.state === 'done'
            ? 'Done'
            : state.state === 'error'
              ? `Couldn't read: ${state.message}`
              : 'Not connected';
      return {
        source,
        name: SOURCE_NAMES[source],
        text,
        icon: CHECK_ICONS[state.state],
        failed: state.state === 'error',
      };
    });
  });
  readonly showChecklist = computed(() =>
    this.checklist().some((item) => item.icon === 'clock' || item.failed),
  );

  /** "Waiting for Outlook…", while what the current step reads is loading. */
  readonly waitingFor = computed(() => {
    const status = this.store.status();
    const loading = STEP_SOURCES[this.step()].filter(
      (source) => status[source].state === 'loading',
    );
    return loading.length === 0
      ? null
      : `Waiting for ${loading.map((source) => SOURCE_NAMES[source]).join(' and ')}…`;
  });

  /** "Outlook isn't connected", when the current step's source isn't set up. */
  readonly notConnected = computed(() => {
    const source = STEP_NEEDS[this.step()];
    return source !== null && this.store.status()[source].state === 'not-connected'
      ? `${SOURCE_NAMES[source]} isn't connected`
      : null;
  });

  readonly timeOffDays = computed(() =>
    timeOffDays(
      this.weekStart(),
      this.settings(),
      this.store.draft().timeOff,
      this.store.outOfOffice(),
    ),
  );

  /** Now, moved on every minute for the calendar's today. */
  readonly today = signal(new Date());

  readonly discardOpen = signal(false);

  protected readonly saveConcurrency = DEFAULT_CONCURRENCY;
  /** The save under way or just finished; null when the dialog is closed. */
  readonly saveRun = signal<SaveRun | null>(null);
  /** Who and when each change in the run is, for its failure row. */
  private readonly saveRows = signal<ReadonlyMap<string, { issueKey: string; when: string }>>(
    new Map(),
  );

  readonly saveLabel = computed(() => {
    const n = this.store.reviewStep().ticked;
    return `Save ${n} ${n === 1 ? 'change' : 'changes'}`;
  });

  /** Why Save is disabled, or null. It waits for the week so nothing is logged twice. */
  readonly saveBlocked = computed(() => {
    const review = this.store.reviewStep();
    if (review.leaveTicketMissing) return 'Set a leave ticket in settings to save leave';
    const jira = this.store.status().jira.state;
    if (jira === 'not-connected') return "Jira isn't connected";
    if (jira === 'error') return "Couldn't read Jira";
    if (this.store.loading()) return 'Reading your week…';
    return review.ticked === 0 ? 'Nothing to save' : null;
  });

  readonly saveFailures = computed(() =>
    (this.saveRun()?.failures() ?? []).map((failure) => ({
      ...failure,
      issueKey: this.saveRows().get(failure.id)?.issueKey ?? '',
      when: this.saveRows().get(failure.id)?.when ?? '',
    })),
  );

  constructor() {
    const timer = setInterval(() => this.today.set(new Date()), MINUTE);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));

    effect(() => {
      const week = this.weekStart();
      untracked(() => this.store.open(week));
    });

    // The work form belongs to the step it was opened on (other work, or ticket time).
    effect(() => {
      this.step();
      untracked(() => this.closeWorkForm());
    });

    // A reload or closing the tab mustn't lose the last change, still waiting to be saved.
    const flush = () => this.store.flush();
    window.addEventListener('pagehide', flush);
    inject(DestroyRef).onDestroy(() => window.removeEventListener('pagehide', flush));
  }

  /** Back to home, on this week. */
  protected goHome(): void {
    void this.router.navigate(['/'], { queryParams: { week: this.weekKey() } });
  }

  protected goTo(step: number): void {
    this.store.goTo(step as WizardStep);
  }

  protected onTimeOff(change: TimeOffChange): void {
    this.store.setTimeOff(change.date, change.choice);
  }

  protected onLeaveComment(comment: LeaveComment): void {
    this.store.setLeaveComment(comment);
  }

  protected onAttended(change: MeetingAttendedChange): void {
    this.store.setMeeting(change.id, { attended: change.attended });
  }

  protected onMeetingTicket(change: MeetingTicketChange): void {
    this.store.setMeeting(change.id, { issueKey: change.issueKey });
  }

  protected onRemember(change: MeetingRememberChange): void {
    this.store.setMeeting(change.id, { remember: change.remember });
  }

  protected onIncludeBurst(change: BurstIncludeChange): void {
    this.store.setBurst(change.id, { include: change.include });
  }

  protected onBurstTicket(change: BurstTicketChange): void {
    this.store.setBurst(change.id, { issueKey: change.issueKey });
  }

  protected addWork(): void {
    const settings = this.settings();
    this.openWorkForm(
      newWorkForm(this.store.workDays(), new Date(), settings.startTime, settings.generalIssueKey),
    );
  }

  protected editWork(id: string): void {
    const entry = this.store.draft().otherWork.find((e) => e.id === id);
    if (entry !== undefined) this.openWorkForm(formFromEntry(entry));
  }

  protected removeWork(id: string): void {
    this.store.removeOtherWork(id);
    if (this.workForm()?.id === id) this.closeWorkForm();
  }

  protected onInclude(change: TicketIncludeChange): void {
    this.store.setIncluded(change.issueKey, change.include);
  }

  protected onPullLink(change: PullLinkChange): void {
    this.store.linkPull(change.name, change.issueKey);
  }

  /** Step 4's Add time: the work form with the ticket filled in. */
  protected addTime(issueKey: string): void {
    const settings = this.settings();
    this.openWorkForm(newWorkForm(this.store.workDays(), new Date(), settings.startTime, issueKey));
  }

  protected submitWork(value: WorkFormValue): void {
    const error =
      this.step() === 4 ? this.store.saveTicketTime(value) : this.store.saveOtherWork(value);
    if (error === null) this.closeWorkForm();
    else this.workFormError.set(error);
  }

  protected closeWorkForm(): void {
    this.workForm.set(null);
    this.workFormError.set(null);
  }

  /**
   * A block drawn on the preview opens the work form with its day and times: in step 3 on the
   * general work ticket, in step 4 with the ticket to choose.
   */
  protected onRangeSelected(range: CalendarRange): void {
    const step = this.step();
    if (step === 3) this.openWorkForm(formFromRange(range, this.settings().generalIssueKey));
    if (step === 4) this.openWorkForm(formFromRange(range, ''));
  }

  /** Clicking other work on the preview in step 3 edits it. */
  protected onItemClicked(id: string): void {
    if (this.step() === 3 && id.startsWith('other:')) this.editWork(id.slice('other:'.length));
  }

  protected onItemChanged(change: CalendarItemChange): void {
    this.store.moveItem(change);
  }

  protected onItemDelete(id: string): void {
    this.store.deleteItem(id);
    const editing = this.workForm()?.id ?? null;
    if (editing !== null && id === `other:${editing}`) this.closeWorkForm();
  }

  private openWorkForm(value: WorkFormValue): void {
    this.workForm.set(value);
    this.workFormError.set(null);
  }

  protected retry(source: EvidenceSource): void {
    this.store.retry(source);
  }

  protected openSettings(): void {
    this.settingsService.settingsOpen.set(true);
  }

  protected onTick(change: TickChange): void {
    this.store.setTicked(change.ids, change.ticked);
  }

  protected save(): void {
    if (this.saveRun() !== null || this.saveBlocked() !== null) return;
    this.store.flush();
    const review = this.store.reviewStep();
    this.saveRows.set(
      new Map([...review.added, ...review.changed, ...review.deleted].map((row) => [row.id, row])),
    );
    const run = new SaveRun(this.store.changes(), this.jira.worklogWriter(), (change) =>
      this.store.markSaved([change]),
    );
    this.saveRun.set(run);
    void this.afterWrite(run, run.start());
  }

  protected retrySave(id: string): void {
    const run = this.saveRun();
    if (run !== null) void this.afterWrite(run, run.retry(id));
  }

  protected cancelSave(): void {
    this.saveRun()?.cancel();
  }

  /** Clears the draft once all is saved. What did save is already recorded, result by result. */
  private async afterWrite(run: SaveRun, writing: Promise<void>): Promise<void> {
    await writing;
    if (run.allSaved()) this.store.clearSavedDraft();
  }

  /** Back to week: home reads the saved week from Jira rather than its cache. */
  protected finishSave(): void {
    this.refreshAfterSave();
    this.goHome();
  }

  /** The dialog closed itself: with everything saved there is nothing left to do here. */
  protected onSaveDismissed(): void {
    const run = this.saveRun();
    if (run === null || run.running()) return;
    if (run.allSaved()) {
      this.finishSave();
      return;
    }
    this.refreshAfterSave();
    this.saveRun.set(null);
  }

  private refreshAfterSave(): void {
    this.weekCache.forget(this.weekStart());
    this.store.reload();
  }

  protected discard(): void {
    this.store.discard();
    this.discardOpen.set(false);
  }
}
