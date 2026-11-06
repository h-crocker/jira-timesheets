import { Component, computed, input, output } from '@angular/core';
import type { DayTotal } from '../../components/week-calendar/calendar-geometry';
import { formatDuration, weekdayName } from '../../components/week-calendar/calendar-geometry';

interface Badge {
  text: string;
  className: string;
}

@Component({
  selector: 'app-week-summary',
  templateUrl: './week-summary.html',
  styleUrl: './week-summary.scss',
})
export class WeekSummaryComponent {
  readonly days = input.required<DayTotal[]>();
  /** The week's hours, in minutes: the total and the progress bar are measured against it. */
  readonly targetMinutes = input.required<number>();
  /** A day's hours, in minutes: the per-day badges are measured against it. */
  readonly dayTargetMinutes = input.required<number>();
  readonly start = output<void>();

  readonly totalMinutes = computed(() => this.days().reduce((sum, day) => sum + day.minutes, 0));

  readonly progressPercent = computed(() =>
    this.targetMinutes() === 0
      ? 0
      : Math.min(100, (this.totalMinutes() / this.targetMinutes()) * 100),
  );

  readonly totalText = computed(() => formatDuration(this.totalMinutes()));
  readonly targetText = computed(() => formatDuration(this.targetMinutes()));

  readonly badges = computed<Badge[]>(() => this.computeBadges());

  private computeBadges(): Badge[] {
    const days = this.days();
    const target = this.dayTargetMinutes();
    const badges: Badge[] = [];
    let i = 0;
    while (i < days.length) {
      const day = days[i];
      if (day.state === 'is-over') {
        badges.push({
          text: `${weekdayName(day.day)} over by ${formatDuration(day.minutes - target)}`,
          className: 'badge badge-danger',
        });
        i++;
      } else if (day.state === 'is-under') {
        badges.push({
          text: `${weekdayName(day.day)} ${formatDuration(target - day.minutes)} to go`,
          className: 'badge badge-warning',
        });
        i++;
      } else if (day.state === '') {
        // Group consecutive not-started days.
        const names: string[] = [];
        while (i < days.length && days[i].state === '') {
          names.push(weekdayName(days[i].day));
          i++;
        }
        badges.push({ text: `${names.join(', ')} not started`, className: 'badge' });
      } else {
        // is-full: no badge.
        i++;
      }
    }
    return badges;
  }
}
