import { Component, computed, input, output } from '@angular/core';
import type { MeetingStepView } from '../../wizard/meetings';
import { TicketInput, type TicketOption } from '../ticket-input/ticket-input';

export interface MeetingAttendedChange {
  id: string;
  attended: boolean;
}

export interface MeetingTicketChange {
  id: string;
  issueKey: string;
}

/** Step 2: which meetings you went to, and their tickets (D16). */
@Component({
  selector: 'app-meetings-step',
  imports: [TicketInput],
  templateUrl: './meetings-step.html',
  styleUrl: './meetings-step.scss',
})
export class MeetingsStep {
  readonly view = input.required<MeetingStepView>();
  readonly options = input<TicketOption[]>([]);

  readonly attendedChange = output<MeetingAttendedChange>();
  readonly ticketChange = output<MeetingTicketChange>();

  protected readonly empty = computed(() => this.view().days.length === 0);

  protected onAttended(id: string, event: Event): void {
    this.attendedChange.emit({ id, attended: (event.target as HTMLInputElement).checked });
  }
}
