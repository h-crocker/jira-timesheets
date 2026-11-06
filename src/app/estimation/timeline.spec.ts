import {
  buildTimeline,
  isFree,
  isInWeek,
  slotIndexOf,
  snapBack,
  snapForward,
  type Timeline,
} from './timeline';

const WEEK_START = new Date(2026, 5, 15);
const SETTINGS = {
  startTime: '09:00',
  hoursPerDay: 7.5,
  lunchMinutes: 60,
  workDays: [1, 2, 3, 4, 5],
  generalIssueKey: 'GEN-1',
};
// Monday of the week is the 6th working day of the timeline: 5 days of 30 slots come before it.
const MONDAY = 150;

function at(dayOffset: number, hours: number, minutes = 0): Date {
  return new Date(2026, 5, 15 + dayOffset, hours, minutes);
}

describe('timeline', () => {
  let timeline: Timeline;

  beforeEach(() => {
    timeline = buildTimeline(WEEK_START, SETTINGS);
  });

  it('covers the previous week, the week and the next week, 30 slots a working day', () => {
    expect(timeline.slots.length).toBe(15 * 30);
    expect(timeline.slots[0]?.start).toEqual(at(-7, 9));
    expect(timeline.slots[MONDAY]?.start).toEqual(at(0, 9));
    expect(timeline.slots.at(-1)?.end).toEqual(at(11, 17, 30));
  });

  it('skips lunch between consecutive slots', () => {
    expect(timeline.slots[MONDAY + 14]?.end).toEqual(at(0, 12, 45));
    expect(timeline.slots[MONDAY + 15]?.start).toEqual(at(0, 13, 45));
  });

  it('only uses the working days', () => {
    const short = buildTimeline(WEEK_START, { ...SETTINGS, workDays: [1, 3] });
    expect(short.slots.length).toBe(6 * 30);
    expect(short.slots[30]?.start).toEqual(at(-5, 9));
  });

  it('finds the slot a time lies inside', () => {
    expect(slotIndexOf(timeline, at(0, 9, 40))).toBe(MONDAY + 2);
    expect(slotIndexOf(timeline, at(0, 9, 45))).toBe(MONDAY + 3);
    expect(slotIndexOf(timeline, at(0, 13))).toBeNull();
  });

  it('snaps a time inside a slot to that slot either way', () => {
    expect(snapBack(timeline, at(0, 11, 10))).toBe(MONDAY + 8);
    expect(snapForward(timeline, at(0, 11, 10))).toBe(MONDAY + 8);
  });

  it('snaps a time in lunch back to the morning and forward to the afternoon', () => {
    expect(snapBack(timeline, at(0, 13))).toBe(MONDAY + 14);
    expect(snapForward(timeline, at(0, 13))).toBe(MONDAY + 15);
  });

  it('snaps an evening time back to that day and forward to the next morning', () => {
    expect(snapBack(timeline, at(0, 20))).toBe(MONDAY + 29);
    expect(snapForward(timeline, at(0, 20))).toBe(MONDAY + 30);
  });

  it('snaps a weekend time back to Friday and forward to Monday', () => {
    expect(snapBack(timeline, at(5, 11))).toBe(MONDAY + 149);
    expect(snapForward(timeline, at(5, 11))).toBe(MONDAY + 150);
  });

  it('snaps a time before the timeline to slot 0 and one after it to the last slot', () => {
    const last = timeline.slots.length - 1;
    expect(snapBack(timeline, at(-30, 10))).toBe(0);
    expect(snapForward(timeline, at(-30, 10))).toBe(0);
    expect(snapBack(timeline, at(30, 10))).toBe(last);
    expect(snapForward(timeline, at(30, 10))).toBe(last);
  });

  it('knows which slots are in the week', () => {
    expect(isInWeek(timeline, MONDAY - 1)).toBe(false);
    expect(isInWeek(timeline, MONDAY)).toBe(true);
    expect(isInWeek(timeline, MONDAY + 149)).toBe(true);
    expect(isInWeek(timeline, MONDAY + 150)).toBe(false);
  });

  it('treats slots in the week that no fixed block overlaps as free', () => {
    const fixed = [{ start: at(0, 9, 30), end: at(0, 9, 45) }];
    expect(isFree(timeline, MONDAY + 1, fixed)).toBe(true);
    expect(isFree(timeline, MONDAY + 2, fixed)).toBe(false);
    expect(isFree(timeline, MONDAY + 3, fixed)).toBe(true);
    expect(isFree(timeline, MONDAY - 1, [])).toBe(false);
  });
});
