import type { CalendarItem } from '../components/week-calendar/calendar-types';
import {
  formatDuration,
  formatTimeOfDay,
  minutesOf,
  sameDay,
  weekdayName,
} from '../components/week-calendar/calendar-geometry';
import type { Evidence } from '../estimation/types';
import type { UserSettings } from '../models/domain';
import {
  type Interval,
  addDays,
  isoWeekday,
  weekKey,
  workIntervals,
} from '../services/schedule-time';
import type { TimeOffChoice } from './wizard-draft';

export interface WeekCheck {
  day: Date;
  level: 'warning' | 'info';
  message: string;
}

export interface WeekChecksInput {
  weekStart: Date;
  settings: Pick<
    UserSettings,
    'startTime' | 'hoursPerDay' | 'lunchMinutes' | 'workDays' | 'leaveIssueKey'
  >;
  /** The week as it will be once saved. */
  items: CalendarItem[];
  timeOff: Record<string, TimeOffChoice>;
  jiraEvidence: Evidence[];
  /** New blocks with no ticket, which Save can't write. */
  noTicket?: CalendarItem[];
}

function minutes(interval: Interval): number {
  return (interval.end.getTime() - interval.start.getTime()) / 60_000;
}

function total(items: CalendarItem[]): number {
  return items.reduce((sum, item) => sum + minutes(item), 0);
}

function timeRange(interval: Interval): string {
  return `${formatTimeOfDay(minutesOf(interval.start))}–${formatTimeOfDay(minutesOf(interval.end))}`;
}

function byStart(items: CalendarItem[]): CalendarItem[] {
  return [...items].sort((a, b) => a.start.getTime() - b.start.getTime());
}

function byTicket(items: CalendarItem[]): [string, CalendarItem[]][] {
  const groups = new Map<string, CalendarItem[]>();
  for (const item of items) groups.set(item.issueKey, [...(groups.get(item.issueKey) ?? []), item]);
  return [...groups];
}

/** Each pair of items sharing time, with the time they share. */
function overlaps(items: CalendarItem[]): { a: CalendarItem; b: CalendarItem; shared: Interval }[] {
  const sorted = byStart(items);
  return sorted.flatMap((a, i) =>
    sorted
      .slice(i + 1)
      .filter((b) => b.start < a.end)
      .map((b) => ({
        a,
        b,
        shared: { start: b.start, end: new Date(Math.min(a.end.getTime(), b.end.getTime())) },
      })),
  );
}

/** When you moved each ticket to Done this week, for tickets whose latest move by you was that. */
function doneMoves(evidence: Evidence[], weekStart: Date): Map<string, Date> {
  const latest = new Map<string, Evidence>();
  for (const e of evidence) {
    if (e.kind !== 'jira-transition') continue;
    const known = latest.get(e.issueKey);
    if (known === undefined || e.at >= known.at) latest.set(e.issueKey, e);
  }
  const done = new Map<string, Date>();
  for (const [key, e] of latest) {
    const inWeek = e.at >= weekStart && e.at < addDays(weekStart, 7);
    if (inWeek && e.transition?.toStatusCategory === 'done') done.set(key, e.at);
  }
  return done;
}

/** Step 5's checks on the week, day by day. */
export function weekChecks(input: WeekChecksInput): WeekCheck[] {
  const { weekStart, settings, items, timeOff } = input;
  const done = doneMoves(input.jiraEvidence, weekStart);
  const target = settings.hoursPerDay * 60;
  return Array.from({ length: 7 }, (_, n) => addDays(weekStart, n)).flatMap((day) => {
    const name = weekdayName(day);
    const onDay = byStart(items.filter((item) => sameDay(item.start, day)));
    const weekday = isoWeekday(day);
    const isWorkDay = settings.workDays.includes(weekday);
    const dayOff = timeOff[weekKey(day)] === 'day';
    const hours = isWorkDay ? target : 0;
    const sum = total(onDay);
    const checks: WeekCheck[] = [];
    const add = (level: WeekCheck['level'], message: string) =>
      checks.push({ day, level, message });

    if (sum > hours)
      add('warning', `${name} is ${formatDuration(sum - hours)} over ${formatDuration(hours)}`);
    if (isWorkDay && !dayOff && sum < hours) {
      add('warning', `${name} has ${formatDuration(hours - sum)} not logged`);
    }
    if (dayOff) {
      const notLeave = onDay.filter(
        (item) => item.kind !== 'leave' && item.issueKey !== settings.leaveIssueKey,
      );
      for (const [key, group] of byTicket(notLeave)) {
        add('warning', `${name} is a day off but has ${formatDuration(total(group))} of ${key}`);
      }
    }
    for (const { a, b, shared } of overlaps(onDay)) {
      add('warning', `${name} ${timeRange(shared)} has both ${a.issueKey} and ${b.issueKey}`);
    }
    for (const item of byStart((input.noTicket ?? []).filter((i) => sameDay(i.start, day)))) {
      add('warning', `${name} ${timeRange(item)} has no ticket and won't be saved`);
    }

    const working = isWorkDay ? workIntervals(weekStart, weekday, settings) : [];
    for (const item of onDay) {
      if (!working.some((slot) => item.start >= slot.start && item.end <= slot.end)) {
        add('info', `${name} ${timeRange(item)} is outside your working hours`);
      }
    }
    for (const [key, group] of byTicket(onDay)) {
      const doneAt = done.get(key);
      if (doneAt === undefined) continue;
      const after = group.filter((item) => item.start >= doneAt);
      if (after.length === 0) continue;
      add(
        'info',
        `${key} has ${formatDuration(total(after))} on ${name} after you moved it to Done on ${weekdayName(doneAt)}`,
      );
    }
    for (const [key, group] of byTicket(onDay.filter((item) => item.kind === 'none'))) {
      add('info', `${name} has ${formatDuration(total(group))} with no evidence, on ${key}`);
    }
    return checks;
  });
}
