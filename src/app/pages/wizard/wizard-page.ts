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
import { TimeOffStep, type TimeOffChange } from '../../components/time-off-step/time-off-step';
import {
  type CalendarItemChange,
  type CalendarRange,
  WeekCalendarComponent,
} from '../../components/week-calendar/week-calendar';
import { formatWeekLabel } from '../../components/week-nav/week-label';
import { WizardStepper } from '../../components/wizard-stepper/wizard-stepper';
import { EVIDENCE_SOURCES, type EvidenceSource } from '../../services/evidence.service';
import { parseDateKey, startOfWeek, weekKey } from '../../services/schedule-time';
import { SettingsService } from '../../services/settings.service';
import {
  type WorkFormValue,
  formFromEntry,
  formFromRange,
  newWorkForm,
} from '../../wizard/other-work';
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

  /** Step 3's work form: its starting values while open, else null. */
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

  constructor() {
    const timer = setInterval(() => this.today.set(new Date()), MINUTE);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));

    effect(() => {
      const week = this.weekStart();
      untracked(() => this.store.open(week));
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

  protected submitWork(value: WorkFormValue): void {
    const error = this.store.saveOtherWork(value);
    if (error === null) this.closeWorkForm();
    else this.workFormError.set(error);
  }

  protected closeWorkForm(): void {
    this.workForm.set(null);
    this.workFormError.set(null);
  }

  /** A block drawn on the preview in step 3 opens the work form with its day and times. */
  protected onRangeSelected(range: CalendarRange): void {
    if (this.step() !== 3) return;
    this.openWorkForm(formFromRange(range, this.settings().generalIssueKey));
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

  protected discard(): void {
    this.store.discard();
    this.discardOpen.set(false);
  }
}
