import { Component, computed, input, output } from '@angular/core';
import type { BurstStepRow } from '../../wizard/bursts';
import type { OtherWorkRow, WorkDay, WorkFormValue } from '../../wizard/other-work';
import { Icon } from '../icon/icon';
import { TicketInput, type TicketOption } from '../ticket-input/ticket-input';
import { WorkForm } from '../work-form/work-form';

export interface BurstIncludeChange {
  id: string;
  include: boolean;
}

export interface BurstTicketChange {
  id: string;
  issueKey: string;
}

/** Step 3: Teams bursts to log as general work (D19), and other work you add. */
@Component({
  selector: 'app-general-work-step',
  imports: [Icon, TicketInput, WorkForm],
  templateUrl: './general-work-step.html',
  styleUrl: './general-work-step.scss',
})
export class GeneralWorkStep {
  readonly bursts = input.required<BurstStepRow[]>();
  readonly entries = input.required<OtherWorkRow[]>();
  readonly options = input<TicketOption[]>([]);
  /** Teams has been read, so no bursts really means none. */
  readonly loaded = input<boolean>(false);
  /** The working days the form offers. */
  readonly days = input.required<WorkDay[]>();
  /** The form's starting values while it is open; null when closed. */
  readonly form = input<WorkFormValue | null>(null);
  /** Why the form's last submission wasn't added. */
  readonly formError = input<string | null>(null);

  readonly includeChange = output<BurstIncludeChange>();
  readonly ticketChange = output<BurstTicketChange>();
  readonly addWork = output<void>();
  readonly editWork = output<string>();
  readonly removeWork = output<string>();
  readonly workSubmitted = output<WorkFormValue>();
  readonly workCancelled = output<void>();

  protected readonly empty = computed(() => this.loaded() && this.bursts().length === 0);

  protected onInclude(id: string, event: Event): void {
    this.includeChange.emit({ id, include: (event.target as HTMLInputElement).checked });
  }
}
