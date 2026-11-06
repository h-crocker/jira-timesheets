import { Component, computed, input, output } from '@angular/core';
import type { MeetingStepView } from '../../wizard/meetings';
import { Icon } from '../icon/icon';
import { TicketInput, type TicketOption } from '../ticket-input/ticket-input';

export interface MeetingAttendedChange {
  id: string;
  attended: boolean;
}

export interface MeetingTicketChange {
  id: string;
  issueKey: string;
}

export interface MeetingRememberChange {
  id: string;
  remember: boolean;
}

/** Step 2: which Outlook meetings you went to, and their tickets (D16, D17). */
@Component({
  selector: 'app-meetings-step',
  imports: [Icon, TicketInput],
  templateUrl: './meetings-step.html',
  styleUrl: './meetings-step.scss',
})
export class MeetingsStep {
  readonly view = input.required<MeetingStepView>();
  readonly options = input<TicketOption[]>([]);
  /** Outlook has been read, so an empty week really has no meetings. */
  readonly loaded = input<boolean>(false);

  readonly attendedChange = output<MeetingAttendedChange>();
  readonly ticketChange = output<MeetingTicketChange>();
  readonly rememberChange = output<MeetingRememberChange>();

  protected readonly empty = computed(
    () => this.loaded() && this.view().days.length === 0 && this.view().declined.length === 0,
  );

  protected onAttended(id: string, event: Event): void {
    this.attendedChange.emit({ id, attended: (event.target as HTMLInputElement).checked });
  }

  protected onRemember(id: string, event: Event): void {
    this.rememberChange.emit({ id, remember: (event.target as HTMLInputElement).checked });
  }
}
