import { Component, computed, input, output } from '@angular/core';
import type { MeetingDay, MeetingDayRow } from '../../wizard/meetings';
import { Icon } from '../icon/icon';

export interface MeetingAttendedChange {
  occurrenceId: string;
  attended: boolean;
}

interface ShownRow extends MeetingDayRow {
  /** The checkbox: attended, unless already logged (D31). */
  ticked: boolean;
  error: string | null;
}

/** Step 2: which meetings from your schedule you went to (D31). */
@Component({
  selector: 'app-meetings-step',
  imports: [Icon],
  templateUrl: './meetings-step.html',
  styleUrl: './meetings-step.scss',
})
export class MeetingsStep {
  readonly days = input.required<MeetingDay[]>();
  /** "No such ticket in Jira", by ticket key. */
  readonly ticketErrors = input<Record<string, string>>({});
  /** While the week's worklogs load, which meetings they cover isn't known yet. */
  readonly loading = input<boolean>(false);

  readonly attendedChange = output<MeetingAttendedChange>();
  readonly edit = output<string>();
  readonly add = output<void>();
  readonly openSchedule = output<void>();

  protected readonly shown = computed(() => {
    const errors = this.ticketErrors();
    return this.days().map((day) => ({
      ...day,
      rows: day.rows.map((row): ShownRow => {
        const ticked = row.attended && !row.alreadyLogged;
        return { ...row, ticked, error: ticked ? (errors[row.issueKey] ?? null) : null };
      }),
    }));
  });

  protected onAttended(occurrenceId: string, event: Event): void {
    this.attendedChange.emit({
      occurrenceId,
      attended: (event.target as HTMLInputElement).checked,
    });
  }

  protected onSchedule(event: Event): void {
    event.preventDefault();
    this.openSchedule.emit();
  }
}
