import { Component, computed, input, output } from '@angular/core';
import { Icon } from '../icon/icon';
import { formatWeekLabel } from './week-label';

function addDays(date: Date, days: number): Date {
  const result = new Date(date.getTime());
  result.setDate(result.getDate() + days);
  return result;
}

function startOfWeek(date: Date): Date {
  const result = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const offset = (result.getDay() + 6) % 7;
  result.setDate(result.getDate() - offset);
  return result;
}

@Component({
  selector: 'app-week-nav',
  imports: [Icon],
  templateUrl: './week-nav.html',
  styleUrl: './week-nav.scss',
})
export class WeekNavComponent {
  readonly weekStart = input.required<Date>();
  /** The working days (1 = Monday … 7 = Sunday) the label spans. */
  readonly workDays = input<readonly number[]>([1, 2, 3, 4, 5]);
  readonly weekChange = output<Date>();

  readonly weekLabel = computed(() => formatWeekLabel(this.weekStart(), this.workDays()));

  protected onPrev(): void {
    this.weekChange.emit(addDays(this.weekStart(), -7));
  }

  protected onNext(): void {
    this.weekChange.emit(addDays(this.weekStart(), 7));
  }

  protected onThisWeek(): void {
    this.weekChange.emit(startOfWeek(new Date()));
  }
}
