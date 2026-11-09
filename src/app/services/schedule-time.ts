import type { UserSettings } from '../models/domain';

/** The settings that decide a working day's hours and lunch break. */
export type WorkdaySettings = Pick<UserSettings, 'startTime' | 'hoursPerDay' | 'lunchMinutes'>;

/** Worklogs are planned in blocks of this many seconds. */
export const BLOCK_SECONDS = 900;

export interface Interval {
  start: Date;
  end: Date;
}

export function addDays(date: Date, days: number): Date {
  const result = new Date(date.getTime());
  result.setDate(result.getDate() + days);
  return result;
}

export function timeOnDay(day: Date, time: string): Date {
  const [hours = 0, minutes = 0] = time.split(':').map(Number);
  const result = new Date(day.getTime());
  result.setHours(hours, minutes, 0, 0);
  return result;
}

/** Monday = 1 … Sunday = 7, the numbering `workDays` and `weekdays` use. */
export function isoWeekday(date: Date): number {
  return ((date.getDay() + 6) % 7) + 1;
}

export function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

export function overlaps(a: Interval, b: Interval): boolean {
  return a.start < b.end && b.start < a.end;
}

export function durationSeconds(interval: Interval): number {
  return (interval.end.getTime() - interval.start.getTime()) / 1000;
}

/**
 * The lunch break of one weekday of the week starting `weekStart`: `lunchMinutes` after half the
 * day's working hours, rounded to a 15-minute block. Null when there is no lunch break.
 */
export function lunchBreak(
  weekStart: Date,
  weekday: number,
  settings: WorkdaySettings,
): Interval | null {
  if (settings.lunchMinutes <= 0 || settings.hoursPerDay <= 0) {
    return null;
  }
  const dayStart = timeOnDay(addDays(weekStart, weekday - 1), settings.startTime);
  const morningSeconds =
    Math.round((settings.hoursPerDay * 3600) / 2 / BLOCK_SECONDS) * BLOCK_SECONDS;
  const start = new Date(dayStart.getTime() + morningSeconds * 1000);
  return { start, end: new Date(start.getTime() + settings.lunchMinutes * 60000) };
}

/** One weekday's working day, from its start time to its end, lunch included. */
export function daySlot(weekStart: Date, weekday: number, settings: WorkdaySettings): Interval {
  const start = timeOnDay(addDays(weekStart, weekday - 1), settings.startTime);
  const lunch = lunchBreak(weekStart, weekday, settings);
  const seconds = settings.hoursPerDay * 3600 + (lunch === null ? 0 : durationSeconds(lunch));
  return { start, end: new Date(start.getTime() + seconds * 1000) };
}

/** One weekday's working hours: its working day either side of the lunch break. */
export function workIntervals(
  weekStart: Date,
  weekday: number,
  settings: WorkdaySettings,
): Interval[] {
  const lunch = lunchBreak(weekStart, weekday, settings);
  return freeGaps(daySlot(weekStart, weekday, settings), lunch === null ? [] : [lunch]);
}

/** The parts of `slot` that none of `occupied` covers, in order. */
export function freeGaps(slot: Interval, occupied: Interval[]): Interval[] {
  const relevant = occupied
    .map((interval) => ({
      start: new Date(Math.max(interval.start.getTime(), slot.start.getTime())),
      end: new Date(Math.min(interval.end.getTime(), slot.end.getTime())),
    }))
    .filter((interval) => interval.start < interval.end)
    .sort((a, b) => a.start.getTime() - b.start.getTime());

  const gaps: Interval[] = [];
  let cursor = slot.start;
  for (const interval of relevant) {
    if (interval.start > cursor) {
      gaps.push({ start: cursor, end: interval.start });
    }
    if (interval.end > cursor) {
      cursor = interval.end;
    }
  }
  if (cursor < slot.end) {
    gaps.push({ start: cursor, end: slot.end });
  }
  return gaps;
}

/** A yyyy-mm-dd date as a local midnight, or null when it isn't one. */
export function parseDateKey(key: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  if (match === null) {
    return null;
  }
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return Number.isNaN(date.getTime()) ? null : date;
}

/** The Monday of the week `date` falls in, at local midnight. */
export function startOfWeek(date: Date): Date {
  return addDays(startOfDay(date), 1 - isoWeekday(date));
}

/** A week's key in settings and Jira properties: its Monday as a local yyyy-mm-dd date. */
export function weekKey(weekStart: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${weekStart.getFullYear()}-${pad(weekStart.getMonth() + 1)}-${pad(weekStart.getDate())}`;
}
