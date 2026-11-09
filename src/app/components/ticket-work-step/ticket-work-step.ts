import { Component, computed, input, output } from '@angular/core';
import type { WorkDay, WorkFormValue } from '../../wizard/other-work';
import type { TicketWorkView } from '../../wizard/ticket-work';
import { Icon } from '../icon/icon';
import { TicketInput, type TicketOption } from '../ticket-input/ticket-input';
import { WorkForm } from '../work-form/work-form';

export interface TicketIncludeChange {
  issueKey: string;
  include: boolean;
}

export interface PullLinkChange {
  /** "owner/repo#123" */
  name: string;
  issueKey: string;
}

/** Step 4: the estimated ticket time with the evidence behind it, and ways to correct it. */
@Component({
  selector: 'app-ticket-work-step',
  imports: [Icon, TicketInput, WorkForm],
  templateUrl: './ticket-work-step.html',
  styleUrl: './ticket-work-step.scss',
})
export class TicketWorkStep {
  readonly view = input.required<TicketWorkView>();
  readonly options = input<TicketOption[]>([]);
  /** Jira and GitHub have been read, so no cards really means no activity. */
  readonly loaded = input<boolean>(false);
  /** The working days the form offers. */
  readonly days = input.required<WorkDay[]>();
  /** The form's starting values while it is open; null when closed. */
  readonly form = input<WorkFormValue | null>(null);
  /** Why the form's last submission wasn't added. */
  readonly formError = input<string | null>(null);

  readonly includeChange = output<TicketIncludeChange>();
  readonly linkChange = output<PullLinkChange>();
  readonly addTime = output<string>();
  readonly workSubmitted = output<WorkFormValue>();
  readonly workCancelled = output<void>();

  protected readonly empty = computed(
    () => this.loaded() && this.view().cards.length === 0 && this.view().pulls.length === 0,
  );
  protected readonly hasTime = computed(() => this.view().cards.some((card) => card.minutes > 0));

  protected onInclude(issueKey: string, event: Event): void {
    this.includeChange.emit({ issueKey, include: (event.target as HTMLInputElement).checked });
  }
}
