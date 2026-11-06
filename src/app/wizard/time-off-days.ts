import type { TimeOffDay } from '../components/time-off-step/time-off-step';
import {
  formatTimeOfDay,
  minutesOf,
  weekdayName,
} from '../components/week-calendar/calendar-geometry';
import type { UserSettings } from '../models/domain';
import { addDays, isoWeekday, timeOnDay, weekKey } from '../services/schedule-time';
import type { OutOfOfficeSuggestion } from './leave';
import type { TimeOffChoice } from './wizard-draft';

const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

/**
 * Step 1's rows: one per working day, with your answer and, where Outlook suggests time off,
 * the badge: "Out of office in Outlook from 13:00" (no time when it starts before the day does).
 */
export function timeOffDays(
  weekStart: Date,
  settings: Pick<UserSettings, 'workDays' | 'startTime'>,
  timeOff: Record<string, TimeOffChoice>,
  outOfOffice: Record<string, OutOfOfficeSuggestion>,
): TimeOffDay[] {
  return [0, 1, 2, 3, 4, 5, 6]
    .map((offset) => addDays(weekStart, offset))
    .filter((day) => settings.workDays.includes(isoWeekday(day)))
    .map((day) => {
      const date = weekKey(day);
      const suggestion = outOfOffice[date];
      let badge: string | null = null;
      if (suggestion !== undefined) {
        badge =
          suggestion.start > timeOnDay(day, settings.startTime)
            ? `Out of office in Outlook from ${formatTimeOfDay(minutesOf(suggestion.start))}`
            : 'Out of office in Outlook';
      }
      return {
        date,
        label: `${weekdayName(day)} ${day.getDate()}`,
        name: DAY_NAMES[isoWeekday(day) - 1],
        choice: timeOff[date] ?? 'working',
        outOfOffice: badge,
      };
    });
}
