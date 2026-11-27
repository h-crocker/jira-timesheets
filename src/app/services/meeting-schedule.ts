import type { MeetingRepeat, ScheduledMeeting } from '../models/domain';
import {
  addDays,
  isoWeekday,
  parseDateKey,
  startOfDay,
  startOfWeek,
  weekKey,
} from './schedule-time';
import type { MeetingPlace } from './meeting-validation';

export {
  MAX_TITLE_LENGTH,
  MEETING_ERRORS,
  type MeetingErrors,
  type MeetingField,
  type MeetingPlace,
  parseMeeting,
  validateMeeting,
} from './meeting-validation';

/** One meeting on one day (D30). */
export interface MeetingOccurrence {
  /** `<meetingId>:<yyyy-mm-dd>`. */
  id: string;
  meetingId: string;
  /** yyyy-mm-dd, after any move (D30). */
  date: string;
  title: string;
  issueKey: string;
  start: Date;
  end: Date;
}

/** What the occurrences depend on in settings. */
export interface ScheduleSettings {
  workDays: number[];
}

const DAY_MS = 86_400_000;
/** How far ahead the next occurrence is looked for. */
const LOOK_AHEAD_DAYS = 366;

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Tue 10 Nov". */
export function formatShortDate(date: Date): string {
  return `${WEEKDAYS[isoWeekday(date) - 1].slice(0, 3)} ${date.getDate()} ${MONTHS[date.getMonth()]}`;
}

/** "16 Nov 2026". */
function formatLongDate(date: Date): string {
  return `${date.getDate()} ${MONTHS[date.getMonth()]} ${date.getFullYear()}`;
}

/** "26 Oct". */
export function formatDayMonth(date: Date): string {
  return `${date.getDate()} ${MONTHS[date.getMonth()]}`;
}

/** 1st, 2nd, 3rd, 4th … 11th, 12th, 13th … 21st, 22nd, 23rd … 31st. */
export function ordinal(n: number): string {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  const suffix = ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th';
  return `${n}${suffix}`;
}

/** Calendar days from `a` to `b`, so a daylight-saving change never shifts the count (D30). */
function daysBetween(a: Date, b: Date): number {
  const utc = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  return Math.round((utc(b) - utc(a)) / DAY_MS);
}

function daysInMonth(year: number, month: number): number {
  return new Date(year, month + 1, 0).getDate();
}

/** A local date and an "HH:mm" time, built from parts rather than by adding milliseconds. */
function at(date: Date, time: string): Date {
  const [hours = 0, minutes = 0] = time.split(':').map(Number);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), hours, minutes);
}

/** Whether a meeting of this kind is on `date` (monthly-date meetings are handled apart). */
function fallsOn(meeting: ScheduledMeeting, date: Date, settings: ScheduleSettings): boolean {
  const repeat = meeting.repeat;
  const weekday = isoWeekday(date);
  switch (repeat.kind) {
    case 'none':
      return weekKey(date) === meeting.startsOn;
    case 'daily':
      return settings.workDays.includes(weekday);
    case 'weekly': {
      const first = parseDateKey(meeting.startsOn);
      if (first === null || !repeat.days.includes(weekday)) return false;
      const weeks = daysBetween(startOfWeek(first), startOfWeek(date)) / 7;
      return weeks >= 0 && weeks % repeat.every === 0;
    }
    case 'monthly-nth': {
      if (weekday !== repeat.weekday) return false;
      const day = date.getDate();
      return repeat.nth === -1
        ? day + 7 > daysInMonth(date.getFullYear(), date.getMonth())
        : Math.ceil(day / 7) === repeat.nth;
    }
    case 'monthly-date':
      return false;
  }
}

/** The next working day on or after `date`; `date` itself when nothing is a working day. */
function nextWorkingDay(date: Date, workDays: number[]): Date {
  for (let i = 0; i < 7; i++) {
    const day = addDays(date, i);
    if (workDays.includes(isoWeekday(day))) return day;
  }
  return date;
}

/**
 * Day N of each month that could land in the week: from the month of `weekStart − 7 days` (a
 * moved meeting can come from the month before) to the week's end; the last day of a shorter
 * month, moved to the next working day when it isn't one (D30).
 */
function monthlyDates(day: number, weekStart: Date, settings: ScheduleSettings): Date[] {
  const from = addDays(weekStart, -7);
  const to = addDays(weekStart, 6);
  const result: Date[] = [];
  let year = from.getFullYear();
  let month = from.getMonth();
  while (year < to.getFullYear() || (year === to.getFullYear() && month <= to.getMonth())) {
    const date = new Date(year, month, Math.min(day, daysInMonth(year, month)));
    result.push(nextWorkingDay(date, settings.workDays));
    month++;
    if (month === 12) {
      month = 0;
      year++;
    }
  }
  return result;
}

/** The meeting's occurrences in the week `[weekStart, weekStart + 7 days)`, in time order (D30). */
export function occurrences(
  meeting: ScheduledMeeting,
  weekStart: Date,
  settings: ScheduleSettings,
): MeetingOccurrence[] {
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  const repeat = meeting.repeat;
  const candidates =
    repeat.kind === 'monthly-date'
      ? monthlyDates(repeat.day, weekStart, settings)
      : days.filter((date) => fallsOn(meeting, date, settings));
  const first = weekKey(weekStart);
  const last = weekKey(days[6]);
  // By date, so a day is listed once whichever way it was reached.
  const byDate = new Map(candidates.map((date) => [weekKey(date), date] as const));
  return [...byDate]
    .filter(([key]) => key >= first && key <= last)
    .filter(([key]) => key >= meeting.startsOn && (meeting.endsOn === '' || key <= meeting.endsOn))
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, date]) => ({
      id: `${meeting.id}:${key}`,
      meetingId: meeting.id,
      date: key,
      title: meeting.title,
      issueKey: meeting.issueKey,
      start: at(date, meeting.start),
      end: at(date, meeting.end),
    }));
}

/** The first occurrence on or after today's date, at most 366 days ahead; null when none. */
export function nextOccurrence(
  meeting: ScheduledMeeting,
  today: Date,
  settings: ScheduleSettings,
): MeetingOccurrence | null {
  const from = weekKey(startOfDay(today));
  const until = weekKey(addDays(startOfDay(today), LOOK_AHEAD_DAYS));
  const weeks = Math.ceil(LOOK_AHEAD_DAYS / 7) + 1;
  let week = startOfWeek(today);
  for (let i = 0; i < weeks; i++) {
    const found = occurrences(meeting, week, settings).find(
      (o) => o.date >= from && o.date <= until,
    );
    if (found !== undefined) return found;
    week = addDays(week, 7);
  }
  return null;
}

/** "Tuesday", "Tuesday and Thursday", "Mon, Wed and Fri" (D33). */
function weekdayList(days: number[]): string {
  const sorted = [...days].sort((a, b) => a - b);
  const names = sorted.map((d) =>
    sorted.length > 2 ? WEEKDAYS[d - 1].slice(0, 3) : WEEKDAYS[d - 1],
  );
  return names.length <= 1
    ? names.join('')
    : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

const EVERY: Record<1 | 2 | 4, string> = { 1: 'Weekly', 2: 'Every 2 weeks', 4: 'Every 4 weeks' };

function repeatText(repeat: MeetingRepeat, form: 'short' | 'full'): string {
  switch (repeat.kind) {
    case 'none':
      return 'This week only';
    case 'daily':
      return 'Every working day';
    case 'weekly':
      return form === 'short'
        ? EVERY[repeat.every]
        : `${EVERY[repeat.every]} on ${weekdayList(repeat.days)}`;
    case 'monthly-nth': {
      const which = repeat.nth === -1 ? 'Last' : ordinal(repeat.nth);
      return `${which} ${WEEKDAYS[repeat.weekday - 1]} monthly`;
    }
    case 'monthly-date':
      return `${ordinal(repeat.day)} monthly`;
  }
}

/**
 * How a meeting repeats, in words (D33): short for step 2's rows, full for the Schedule page and
 * the meeting form, which adds " from …" for a later start and " until …" for an end.
 */
export function repeatSummary(
  meeting: ScheduledMeeting,
  form: 'short' | 'full',
  today: Date,
): string {
  const text = repeatText(meeting.repeat, form);
  if (form === 'short' || meeting.repeat.kind === 'none') return text;
  const startsOn = parseDateKey(meeting.startsOn);
  const endsOn = parseDateKey(meeting.endsOn);
  const from =
    startsOn !== null && meeting.startsOn > weekKey(startOfDay(today))
      ? ` from ${formatLongDate(startsOn)}`
      : '';
  const until = endsOn === null ? '' : ` until ${formatLongDate(endsOn)}`;
  return `${text}${from}${until}`;
}

/**
 * A new meeting as the form starts it (D29): 09:00–09:30, Weekly on the Schedule page and
 * Doesn't repeat in step 2, starting today; in step 2, the week's first working day when today
 * isn't in the week being filled.
 */
export function meetingDefaults(
  place: MeetingPlace,
  today: Date,
  weekStart?: Date,
  workDays: number[] = [1, 2, 3, 4, 5],
): ScheduledMeeting {
  let startsOn = startOfDay(today);
  if (place === 'step' && weekStart !== undefined) {
    const offset = daysBetween(weekStart, startsOn);
    if (offset < 0 || offset > 6) {
      const firstWorkDay = workDays.length === 0 ? 1 : Math.min(...workDays);
      startsOn = addDays(weekStart, firstWorkDay - 1);
    }
  }
  return {
    id: '',
    title: '',
    issueKey: '',
    start: '09:00',
    end: '09:30',
    repeat:
      place === 'schedule'
        ? { kind: 'weekly', every: 1, days: [isoWeekday(startsOn)] }
        : { kind: 'none' },
    startsOn: weekKey(startsOn),
    endsOn: '',
  };
}

/**
 * The two monthly choices as they start (D29): the position and weekday of Starts on in its
 * month (the 5th of a weekday is "last"), and its day of the month.
 */
export function monthlyDefaults(startsOn: string): {
  nth: Extract<MeetingRepeat, { kind: 'monthly-nth' }>;
  date: Extract<MeetingRepeat, { kind: 'monthly-date' }>;
} {
  const date = parseDateKey(startsOn) ?? startOfDay(new Date());
  const position = Math.ceil(date.getDate() / 7);
  return {
    nth: {
      kind: 'monthly-nth',
      nth: position >= 5 ? -1 : (position as 1 | 2 | 3 | 4),
      weekday: isoWeekday(date),
    },
    date: { kind: 'monthly-date', day: date.getDate() },
  };
}
