import { Component, input, output } from '@angular/core';
import type { OtherWorkRow, WorkDay, WorkFormValue } from '../../wizard/other-work';
import { Icon } from '../icon/icon';
import type { TicketOption } from '../ticket-input/ticket-input';
import { WorkForm } from '../work-form/work-form';

/** Step 3: other work you add (training, support, admin, other). */
@Component({
  selector: 'app-general-work-step',
  imports: [Icon, WorkForm],
  templateUrl: './general-work-step.html',
  styleUrl: './general-work-step.scss',
})
export class GeneralWorkStep {
  readonly entries = input.required<OtherWorkRow[]>();
  readonly options = input<TicketOption[]>([]);
  /** The working days the form offers. */
  readonly days = input.required<WorkDay[]>();
  /** The form's starting values while it is open; null when closed. */
  readonly form = input<WorkFormValue | null>(null);
  /** Why the form's last submission wasn't added. */
  readonly formError = input<string | null>(null);

  readonly addWork = output<void>();
  readonly editWork = output<string>();
  readonly removeWork = output<string>();
  readonly workSubmitted = output<WorkFormValue>();
  readonly workCancelled = output<void>();
}
