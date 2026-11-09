import { Component, computed, input, output } from '@angular/core';
import type { ReviewRow, ReviewView } from '../../wizard/review';
import { NgTemplateOutlet } from '@angular/common';
import { Icon } from '../icon/icon';

export interface TickChange {
  ids: string[];
  ticked: boolean;
}

const FIRST_ROWS = 6;

const BADGES = { Full: 'badge-success', Under: 'badge-warning', Over: 'badge-danger' };

/** Step 5: the week's totals and checks, and every change to tick or untick. */
@Component({
  selector: 'app-review-step',
  imports: [Icon, NgTemplateOutlet],
  templateUrl: './review-step.html',
  styleUrl: './review-step.scss',
})
export class ReviewStep {
  readonly view = input.required<ReviewView>();

  readonly tickChange = output<TickChange>();
  readonly openSettings = output<void>();

  protected readonly badges = BADGES;
  protected readonly firstRows = computed(() => this.view().added.slice(0, FIRST_ROWS));
  protected readonly moreRows = computed(() => this.view().added.slice(FIRST_ROWS));
  protected readonly checkCount = computed(
    () => this.view().checks.length + (this.view().leaveTicketMissing ? 1 : 0),
  );

  protected onTick(row: ReviewRow, event: Event): void {
    this.tickChange.emit({
      ids: [row.id],
      ticked: (event.target as HTMLInputElement).checked,
    });
  }

  protected onAll(event: Event): void {
    this.tickChange.emit({
      ids: this.view().added.map((row) => row.id),
      ticked: (event.target as HTMLInputElement).checked,
    });
  }
}
