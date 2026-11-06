import { Component, computed, input, output } from '@angular/core';
import { Icon } from '../icon/icon';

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

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatWeekLabel(weekStart: Date): string {
  const end = addDays(weekStart, 6);
  const day = (date: Date) => `${MONTHS[date.getMonth()]} ${date.getDate()}`;
  return `${day(weekStart)} – ${day(end)}`;
}

@Component({
  selector: 'app-week-nav',
  imports: [Icon],
  templateUrl: './week-nav.html',
  styleUrl: './week-nav.scss',
})
export class WeekNavComponent {
  readonly weekStart = input.required<Date>();
  readonly weekChange = output<Date>();

  readonly weekLabel = computed(() => formatWeekLabel(this.weekStart()));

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
