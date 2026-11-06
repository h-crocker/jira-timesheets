import { addDays, isoWeekday, overlaps, workIntervals } from '../services/schedule-time';
import { CONTEXT_DAYS, SLOT_MINUTES } from './constants';
import type { EstimateInput, TimeBlock } from './types';

const SLOT_MS = SLOT_MINUTES * 60000;

export interface Slot {
  start: Date;
  end: Date;
}

/**
 * Every working slot from CONTEXT_DAYS before the week to CONTEXT_DAYS after it, in time order.
 * A slot's index in `slots` is its position on the timeline, so distances skip nights, weekends
 * and lunch.
 */
export interface Timeline {
  slots: Slot[];
  weekStart: Date;
  weekEnd: Date;
}

export function buildTimeline(weekStart: Date, settings: EstimateInput['settings']): Timeline {
  const slots: Slot[] = [];
  for (let offset = -CONTEXT_DAYS; offset < 7 + CONTEXT_DAYS; offset++) {
    const day = addDays(weekStart, offset);
    const weekday = isoWeekday(day);
    if (!settings.workDays.includes(weekday)) {
      continue;
    }
    // workIntervals counts weekdays from a Monday, so pass this day's Monday.
    for (const interval of workIntervals(addDays(day, 1 - weekday), weekday, settings)) {
      for (let t = interval.start.getTime(); t + SLOT_MS <= interval.end.getTime(); t += SLOT_MS) {
        slots.push({ start: new Date(t), end: new Date(t + SLOT_MS) });
      }
    }
  }
  return { slots, weekStart, weekEnd: addDays(weekStart, 7) };
}

/** The index of the slot `time` lies inside, or null when it lies in none. */
export function slotIndexOf(timeline: Timeline, time: Date): number | null {
  const index = timeline.slots.findIndex((slot) => slot.start <= time && time < slot.end);
  return index === -1 ? null : index;
}

/** The slot `time` is in, else the last slot ending at or before it; slot 0 before the timeline. */
export function snapBack(timeline: Timeline, time: Date): number {
  const inside = slotIndexOf(timeline, time);
  if (inside !== null) {
    return inside;
  }
  let result = 0;
  timeline.slots.forEach((slot, index) => {
    if (slot.end <= time) {
      result = index;
    }
  });
  return result;
}

/** The slot `time` is in, else the first slot starting at or after it; the last slot after the timeline. */
export function snapForward(timeline: Timeline, time: Date): number {
  const inside = slotIndexOf(timeline, time);
  if (inside !== null) {
    return inside;
  }
  const index = timeline.slots.findIndex((slot) => slot.start >= time);
  return index === -1 ? timeline.slots.length - 1 : index;
}

export function isInWeek(timeline: Timeline, index: number): boolean {
  const slot = timeline.slots[index];
  return slot !== undefined && slot.start >= timeline.weekStart && slot.start < timeline.weekEnd;
}

/** In the week and not overlapping anything already decided. */
export function isFree(timeline: Timeline, index: number, fixed: TimeBlock[]): boolean {
  const slot = timeline.slots[index];
  return (
    slot !== undefined && isInWeek(timeline, index) && !fixed.some((block) => overlaps(slot, block))
  );
}
