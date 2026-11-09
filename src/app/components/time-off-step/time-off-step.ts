import { Component, computed, input, output } from '@angular/core';
import type { LeaveComment, TimeOffChoice } from '../../wizard/wizard-draft';
import { LEAVE_COMMENTS } from '../../wizard/wizard-draft';
import { Icon } from '../icon/icon';
import { Segmented, type SegmentedOption } from '../segmented/segmented';

/** One working day's row in step 1. */
export interface TimeOffDay {
  /** yyyy-mm-dd */
  date: string;
  /** "Mon 2" */
  label: string;
  /** "Monday", the segmented control's name. */
  name: string;
  choice: TimeOffChoice;
  /** The out-of-office badge (D18), or null. */
  outOfOffice: string | null;
}

export interface TimeOffChange {
  date: string;
  choice: TimeOffChoice;
}

const CHOICES: SegmentedOption[] = [
  { value: 'working', label: 'Working' },
  { value: 'morning', label: 'Morning off' },
  { value: 'afternoon', label: 'Afternoon off' },
  { value: 'day', label: 'Day off' },
];

/** Step 1: which working days, or halves of them, you were off, and the leave comment. */
@Component({
  selector: 'app-time-off-step',
  imports: [Icon, Segmented],
  templateUrl: './time-off-step.html',
  styleUrl: './time-off-step.scss',
})
export class TimeOffStep {
  readonly days = input.required<TimeOffDay[]>();
  readonly leaveIssueKey = input.required<string>();
  readonly leaveComment = input.required<LeaveComment>();

  readonly choiceChange = output<TimeOffChange>();
  readonly leaveCommentChange = output<LeaveComment>();
  readonly openSettings = output<void>();

  /** Leave is planned but has no ticket to go to (D20). */
  protected readonly needsLeaveTicket = computed(
    () => this.leaveIssueKey() === '' && this.days().some((day) => day.choice !== 'working'),
  );

  protected readonly choices = CHOICES;
  protected readonly comments = LEAVE_COMMENTS;

  protected onChoice(date: string, value: string | string[]): void {
    this.choiceChange.emit({ date, choice: value as TimeOffChoice });
  }

  protected onComment(event: Event): void {
    this.leaveCommentChange.emit((event.target as HTMLSelectElement).value as LeaveComment);
  }
}
