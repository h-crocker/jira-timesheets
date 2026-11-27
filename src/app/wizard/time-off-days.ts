import type { TimeOffDay } from '../components/time-off-step/time-off-step';
import { weekdayName } from '../components/week-calendar/calendar-geometry';
import type { UserSettings } from '../models/domain';
import { addDays, isoWeekday, weekKey } from '../services/schedule-time';
import type { TimeOffChoice } from './wizard-draft';

const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

/** Step 1's rows: one per working day, with your answer. */
export function timeOffDays(
  weekStart: Date,
  settings: Pick<UserSettings, 'workDays'>,
  timeOff: Record<string, TimeOffChoice>,
): TimeOffDay[] {
  return [0, 1, 2, 3, 4, 5, 6]
    .map((offset) => addDays(weekStart, offset))
    .filter((day) => settings.workDays.includes(isoWeekday(day)))
    .map((day) => {
      const date = weekKey(day);
      return {
        date,
        label: `${weekdayName(day)} ${day.getDate()}`,
        name: DAY_NAMES[isoWeekday(day) - 1],
        choice: timeOff[date] ?? 'working',
      };
    });
}
