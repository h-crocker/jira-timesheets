import type { CalendarEventInfo, UserSettings } from '../models/domain';
import {
  BLOCK_SECONDS,
  type Interval,
  addDays,
  isoWeekday,
  overlaps,
  timeOnDay,
  weekKey,
  workIntervals,
} from '../services/schedule-time';
import type { TimeOffChoice } from './wizard-draft';

const SLOT_MS = BLOCK_SECONDS * 1000;

/** A run of leave on one day, on the leave ticket. */
export interface LeaveBlock {
  /** `leave:<yyyy-mm-dd>:<n>`, numbered from 0 in time order. */
  id: string;
  date: string;
  issueKey: string;
  start: Date;
  end: Date;
}

/** An out-of-office event that suggests time off on a day (D18). */
export interface OutOfOfficeSuggestion {
  choice: Exclude<TimeOffChoice, 'working'>;
  /** When the earliest out-of-office event touching the day's working time starts. */
  start: Date;
}

type LeaveSettings = Pick<
  UserSettings,
  'startTime' | 'hoursPerDay' | 'lunchMinutes' | 'workDays' | 'leaveIssueKey'
>;

/**
 * Where the morning ends and the afternoon starts: where lunch starts, which is half the day's
 * hours after the start time, rounded to a 15-minute block (the same point with no lunch).
 */
export function middaySplit(day: Date, settings: Pick<UserSettings, 'startTime' | 'hoursPerDay'>) {
  const start = timeOnDay(day, settings.startTime);
  const morningSeconds =
    Math.round((settings.hoursPerDay * 3600) / 2 / BLOCK_SECONDS) * BLOCK_SECONDS;
  return new Date(start.getTime() + morningSeconds * 1000);
}

/** The week's working days, as dates. */
function workingDays(weekStart: Date, workDays: number[]): Date[] {
  return [0, 1, 2, 3, 4, 5, 6]
    .map((offset) => addDays(weekStart, offset))
    .filter((day) => workDays.includes(isoWeekday(day)));
}

/** A day's working time, cut to the morning, the afternoon or neither. */
function halfOfDay(
  day: Date,
  half: Exclude<TimeOffChoice, 'working'>,
  weekStart: Date,
  settings: LeaveSettings,
): Interval[] {
  const intervals = workIntervals(weekStart, isoWeekday(day), settings);
  if (half === 'day') return intervals;
  const split = middaySplit(day, settings);
  return intervals
    .map((interval) =>
      half === 'morning'
        ? {
            start: interval.start,
            end: new Date(Math.min(interval.end.getTime(), split.getTime())),
          }
        : {
            start: new Date(Math.max(interval.start.getTime(), split.getTime())),
            end: interval.end,
          },
    )
    .filter((interval) => interval.start < interval.end);
}

/** The 15-minute slots of `intervals` that none of `taken` overlaps, joined into runs. */
function freeRuns(intervals: Interval[], taken: Interval[]): Interval[] {
  const runs: Interval[] = [];
  for (const interval of intervals) {
    for (let t = interval.start.getTime(); t + SLOT_MS <= interval.end.getTime(); t += SLOT_MS) {
      const slot = { start: new Date(t), end: new Date(t + SLOT_MS) };
      if (taken.some((block) => overlaps(block, slot))) continue;
      const last = runs[runs.length - 1];
      if (last !== undefined && last.end.getTime() === t) {
        last.end = slot.end;
      } else {
        runs.push(slot);
      }
    }
  }
  return runs;
}

/**
 * Leave blocks for the days off (D20): Day off fills every free working slot of the day, Morning
 * off the free slots before the midday split, Afternoon off those after it. `taken` is the time
 * earlier layers hold (existing worklogs), which leave goes around.
 */
export function buildLeaveBlocks(
  timeOff: Record<string, TimeOffChoice>,
  taken: Interval[],
  settings: LeaveSettings,
  weekStart: Date,
): LeaveBlock[] {
  const blocks: LeaveBlock[] = [];
  for (const day of workingDays(weekStart, settings.workDays)) {
    const date = weekKey(day);
    const choice = timeOff[date] ?? 'working';
    if (choice === 'working') continue;
    freeRuns(halfOfDay(day, choice, weekStart, settings), taken).forEach((run, n) =>
      blocks.push({
        id: `leave:${date}:${n}`,
        date,
        issueKey: settings.leaveIssueKey,
        start: run.start,
        end: run.end,
      }),
    );
  }
  return blocks;
}

function totalMs(intervals: Interval[]): number {
  return intervals.reduce((sum, i) => sum + (i.end.getTime() - i.start.getTime()), 0);
}

/** How much of `intervals` the events cover, counting time two events share once. */
function coveredMs(intervals: Interval[], events: Interval[]): number {
  let covered = 0;
  for (const interval of intervals) {
    const clipped = events
      .map((event) => ({
        start: Math.max(event.start.getTime(), interval.start.getTime()),
        end: Math.min(event.end.getTime(), interval.end.getTime()),
      }))
      .filter((part) => part.start < part.end)
      .sort((a, b) => a.start - b.start);
    let cursor = interval.start.getTime();
    for (const part of clipped) {
      const from = Math.max(part.start, cursor);
      if (part.end > from) {
        covered += part.end - from;
        cursor = part.end;
      }
    }
  }
  return covered;
}

/**
 * Time off that Outlook's out-of-office events suggest (D18), by yyyy-mm-dd: a half day when the
 * events cover at least half of its working time, the whole day when they do for both halves.
 */
export function outOfOfficeSuggestions(
  events: CalendarEventInfo[],
  settings: LeaveSettings,
  weekStart: Date,
): Record<string, OutOfOfficeSuggestion> {
  const away = events.filter((event) => event.showAs === 'oof' && !event.isCancelled);
  const suggestions: Record<string, OutOfOfficeSuggestion> = {};
  for (const day of workingDays(weekStart, settings.workDays)) {
    const morning = halfOfDay(day, 'morning', weekStart, settings);
    const afternoon = halfOfDay(day, 'afternoon', weekStart, settings);
    const touching = away.filter((event) =>
      [...morning, ...afternoon].some((interval) => overlaps(interval, event)),
    );
    if (touching.length === 0) continue;
    const mostly = (half: Interval[]) =>
      totalMs(half) > 0 && coveredMs(half, touching) * 2 >= totalMs(half);
    const am = mostly(morning);
    const pm = mostly(afternoon);
    if (!am && !pm) continue;
    const start = new Date(Math.min(...touching.map((event) => event.start.getTime())));
    suggestions[weekKey(day)] = { choice: am && pm ? 'day' : am ? 'morning' : 'afternoon', start };
  }
  return suggestions;
}
