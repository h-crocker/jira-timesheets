import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { Dialog } from '../../components/dialog/dialog';
import { Icon } from '../../components/icon/icon';
import { MeetingForm } from '../../components/meeting-form/meeting-form';
import type { ScheduledMeeting } from '../../models/domain';
import {
  formatDayMonth,
  formatShortDate,
  nextOccurrence,
  repeatSummary,
} from '../../services/meeting-schedule';
import { parseDateKey, startOfDay, weekKey } from '../../services/schedule-time';
import { SettingsService } from '../../services/settings.service';
import { meetingFormTickets } from '../../wizard/meetings';

const MINUTE = 60_000;

/** One row of the list (D32). */
interface ScheduleRow {
  id: string;
  title: string;
  issueKey: string;
  /** "09:30–09:45" */
  time: string;
  /** The full repeat summary (D33). */
  summary: string;
  /** Its Ends on has passed. */
  ended: boolean;
  /** "Next: Today", "Next: Tue 10 Nov", "Ended 26 Oct" or "Not in the next year". */
  next: string;
}

/** Your recurring meetings (D32): add, edit and delete them for every week. */
@Component({
  selector: 'app-schedule-page',
  imports: [Dialog, Icon, MeetingForm],
  templateUrl: './schedule-page.html',
  styleUrl: './schedule-page.scss',
})
export class SchedulePage {
  private readonly settingsService = inject(SettingsService);
  private readonly router = inject(Router);
  private readonly queryParams = toSignal(inject(ActivatedRoute).queryParamMap);

  readonly settings = this.settingsService.settings;

  /** The week you came from, to go back to; null without one. */
  readonly week = computed(() => {
    const param = this.queryParams()?.get('week') ?? null;
    return param !== null && parseDateKey(param) !== null ? param : null;
  });

  /** Now, moved on every minute for "Next: Today". */
  readonly today = signal(new Date());

  /** Every recurring meeting, sorted by From then title (D32). */
  readonly rows = computed<ScheduleRow[]>(() => {
    const today = this.today();
    const todayKey = weekKey(startOfDay(today));
    const settings = { workDays: this.settings().workDays };
    return [...this.settings().meetings]
      .sort((a, b) => a.start.localeCompare(b.start) || a.title.localeCompare(b.title, 'en'))
      .map((meeting) => {
        const ended = meeting.endsOn !== '' && meeting.endsOn < todayKey;
        const next = ended ? null : nextOccurrence(meeting, today, settings);
        const endsOn = parseDateKey(meeting.endsOn);
        return {
          id: meeting.id,
          title: meeting.title,
          issueKey: meeting.issueKey,
          time: `${meeting.start}–${meeting.end}`,
          summary: repeatSummary(meeting, 'full', today),
          ended,
          next:
            ended && endsOn !== null
              ? `Ended ${formatDayMonth(endsOn)}`
              : next === null
                ? 'Not in the next year'
                : next.date === todayKey
                  ? 'Next: Today'
                  : `Next: ${formatShortDate(next.start)}`,
        };
      });
  });

  /** The meeting form: the meeting being edited (null for a new one) while it is open. */
  readonly form = signal<{ meeting: ScheduledMeeting | null; today: Date } | null>(null);
  /** The meeting whose deletion is being confirmed (D32). */
  readonly deleting = signal<ScheduledMeeting | null>(null);

  /** The tickets the form offers: your meetings' and the general work ticket. */
  readonly tickets = computed(() =>
    meetingFormTickets(this.settings().meetings, this.settings().generalIssueKey, [], new Map()),
  );

  constructor() {
    const timer = setInterval(() => this.today.set(new Date()), MINUTE);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
  }

  /** Back to home, on the week you came from. */
  protected goToWeek(): void {
    const week = this.week();
    void this.router.navigate(['/'], week === null ? {} : { queryParams: { week } });
  }

  protected add(): void {
    this.form.set({ meeting: null, today: new Date() });
  }

  protected edit(id: string): void {
    const meeting = this.meetingById(id);
    if (meeting !== null) this.form.set({ meeting, today: new Date() });
  }

  protected closeForm(): void {
    this.form.set(null);
  }

  /** Saves at once (D28); a new meeting gets its id here. */
  protected save(meeting: ScheduledMeeting): void {
    this.settingsService.saveMeeting(
      meeting.id === '' ? { ...meeting, id: crypto.randomUUID() } : meeting,
    );
    this.closeForm();
  }

  /** Delete, from the form or a row: asks first (D32). */
  protected requestDelete(id: string): void {
    this.closeForm();
    this.deleting.set(this.meetingById(id));
  }

  protected confirmDelete(): void {
    const meeting = this.deleting();
    if (meeting !== null) this.settingsService.deleteMeeting(meeting.id);
    this.deleting.set(null);
  }

  private meetingById(id: string): ScheduledMeeting | null {
    return this.settings().meetings.find((m) => m.id === id) ?? null;
  }
}
