import type { UserSettings } from '../../models/domain';
import { addDays, timeOnDay } from '../../services/schedule-time';
import type { CalendarItem } from './calendar-types';

/** The minutes a day's items count against: its working hours, lunch not included. */
export function targetMinutes(settings: UserSettings): number {
  return settings.hoursPerDay * 60;
}

/** Minutes from midnight for a time of day. */
export function minutesOf(date: Date): number {
  return date.getHours() * 60 + date.getMinutes();
}

/** A time of day, in minutes from midnight, on the given day. */
export function minutesOnDay(day: Date, minutes: number): Date {
  const result = new Date(day.getTime());
  result.setHours(0, minutes, 0, 0);
  return result;
}

/** Whether two dates fall on the same local day. */
export function sameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

/**
 * The visible hours, in minutes from midnight: one hour before the start time (floored to the
 * hour) to 30 minutes after the working day ends (rounded up to the hour), widened to include
 * every item.
 */
export function visibleHours(
  items: CalendarItem[],
  settings: UserSettings,
  weekStart: Date,
): { from: number; to: number } {
  const start = minutesOf(timeOnDay(weekStart, settings.startTime));
  const end = start + settings.hoursPerDay * 60 + settings.lunchMinutes;
  let from = Math.floor((start - 60) / 60) * 60;
  let to = Math.ceil((end + 30) / 60) * 60;
  for (const item of items) {
    from = Math.min(from, Math.floor(minutesOf(item.start) / 60) * 60);
    to = Math.max(to, Math.ceil(minutesOf(item.end) / 60) * 60);
  }
  return { from, to };
}

/**
 * The week's visible days: its working days (Saturday and Sunday included when they are
 * working days), plus Saturday or Sunday when an item falls on them, in week order.
 */
export function visibleDays(
  items: CalendarItem[],
  settings: UserSettings,
  weekStart: Date,
): Date[] {
  const days: Date[] = [];
  for (let weekday = 1; weekday <= 7; weekday++) {
    const day = addDays(weekStart, weekday - 1);
    const used = weekday >= 6 && items.some((item) => sameDay(item.start, day));
    if (settings.workDays.includes(weekday) || used) {
      days.push(day);
    }
  }
  return days;
}

/** Minutes from the top of the agenda to pixels. */
export function minutesToPx(minutes: number, from: number, hourPx: number): number {
  return ((minutes - from) / 60) * hourPx;
}

/** Pixels from the top of the agenda to minutes. */
export function pxToMinutes(px: number, from: number, hourPx: number): number {
  return (px / hourPx) * 60 + from;
}

/** Snap a number of minutes to the nearest 15. */
export function snap(minutes: number): number {
  return Math.round(minutes / 15) * 15;
}

export interface LaneAssignment {
  id: string;
  lane: number;
  lanes: number;
}

/**
 * Lane layout for a day's items: sorted by start, then longer first, overlapping items grouped
 * into clusters, each taking the first lane free at its start; every item in a cluster spans the
 * cluster's lane count.
 */
export function layoutLanes(items: CalendarItem[]): LaneAssignment[] {
  const sorted = [...items].sort(
    (a, b) => minutesOf(a.start) - minutesOf(b.start) || minutesOf(b.end) - minutesOf(a.end),
  );
  const lanes = new Map<string, { lane: number; lanes: number }>();
  let cluster: CalendarItem[] = [];
  let clusterEnd = -1;
  const flush = () => {
    const laneEnds: number[] = [];
    for (const item of cluster) {
      let lane = laneEnds.findIndex((end) => end <= minutesOf(item.start));
      if (lane < 0) {
        lane = laneEnds.length;
        laneEnds.push(0);
      }
      laneEnds[lane] = minutesOf(item.end);
      lanes.set(item.id, { lane, lanes: 0 });
    }
    for (const item of cluster) {
      lanes.get(item.id)!.lanes = laneEnds.length;
    }
  };
  for (const item of sorted) {
    if (cluster.length > 0 && minutesOf(item.start) >= clusterEnd) {
      flush();
      cluster = [];
      clusterEnd = -1;
    }
    cluster.push(item);
    clusterEnd = Math.max(clusterEnd, minutesOf(item.end));
  }
  if (cluster.length > 0) {
    flush();
  }
  return sorted.map((item) => ({ id: item.id, ...lanes.get(item.id)! }));
}

/**
 * Move an item: its start shifted by `deltaMinutes` (snapped) and `dayDelta` days, kept inside
 * the visible hours. The duration is unchanged.
 */
export function moveItem(
  item: CalendarItem,
  deltaMinutes: number,
  dayDelta: number,
  bounds: { from: number; to: number },
): CalendarItem {
  const duration = minutesOf(item.end) - minutesOf(item.start);
  const start = clamp(
    snap(minutesOf(item.start) + deltaMinutes),
    bounds.from,
    bounds.to - duration,
  );
  const startDay = addDays(item.start, dayDelta);
  const newStart = minutesOnDay(startDay, start);
  return { ...item, start: newStart, end: new Date(newStart.getTime() + duration * 60000) };
}

/**
 * Resize an item's top or bottom edge by `deltaMinutes` (snapped), keeping it at least 15
 * minutes long and inside the visible hours.
 */
export function resizeItem(
  item: CalendarItem,
  edge: 'top' | 'bottom',
  deltaMinutes: number,
  bounds: { from: number; to: number },
): CalendarItem {
  const start = minutesOf(item.start);
  const end = minutesOf(item.end);
  if (edge === 'top') {
    const newStart = clamp(snap(start + deltaMinutes), bounds.from, end - 15);
    return { ...item, start: minutesOnDay(item.start, newStart) };
  }
  const newEnd = clamp(snap(end + deltaMinutes), start + 15, bounds.to);
  return { ...item, end: minutesOnDay(item.end, newEnd) };
}

/** A drawn range between two pointer positions, snapped, at least 15 minutes, in bounds. */
export function drawnRange(
  pressMinutes: number,
  pointerMinutes: number,
  bounds: { from: number; to: number },
): { start: number; end: number } {
  let start = Math.min(snap(pressMinutes), snap(pointerMinutes));
  let end = Math.max(snap(pressMinutes), snap(pointerMinutes));
  if (end - start < 15) {
    end = start + 15;
  }
  start = Math.min(Math.max(start, bounds.from), bounds.to - 15);
  end = Math.min(Math.max(end, start + 15), bounds.to);
  return { start, end };
}

/** The 30 minutes selected by a click without a drag: from the slot pressed, in bounds. */
export function clickedRange(
  pressMinutes: number,
  bounds: { from: number; to: number },
): { start: number; end: number } {
  const start = clamp(snap(pressMinutes), bounds.from, bounds.to - 30);
  return { start, end: start + 30 };
}

export type DayTotalState = '' | 'is-under' | 'is-full' | 'is-over';

export interface DayTotal {
  day: Date;
  minutes: number;
  state: DayTotalState;
}

/**
 * One total per day: the minutes of its items that are not deleted, and its state against
 * `targetMinutes` (over, full, under, or none at zero).
 */
export function dayTotals(items: CalendarItem[], days: Date[], targetMinutes: number): DayTotal[] {
  return days.map((day) => {
    const minutes = items
      .filter((item) => item.state !== 'deleted' && sameDay(item.start, day))
      .reduce((sum, item) => sum + minutesOf(item.end) - minutesOf(item.start), 0);
    const state: DayTotalState =
      minutes > targetMinutes
        ? 'is-over'
        : minutes === targetMinutes
          ? 'is-full'
          : minutes > 0
            ? 'is-under'
            : '';
    return { day, minutes, state };
  });
}

/** A duration as `Xh Ym`, `Xh` or `Ym`. */
export function formatDuration(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return hours && rest ? `${hours}h ${rest}m` : hours ? `${hours}h` : `${rest}m`;
}

/** Minutes from midnight as 24-hour `HH:mm`. */
export function formatTimeOfDay(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return `${String(hours).padStart(2, '0')}:${String(rest).padStart(2, '0')}`;
}

/** The short weekday name for a date, `Mon` to `Sun`. */
export function weekdayName(day: Date): string {
  return ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][(day.getDay() + 6) % 7];
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(Math.max(value, low), high);
}
