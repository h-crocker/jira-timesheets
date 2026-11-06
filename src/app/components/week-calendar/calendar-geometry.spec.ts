import type { UserSettings } from '../../models/domain';
import {
  clickedRange,
  dayTotals,
  drawnRange,
  formatDuration,
  formatTimeOfDay,
  layoutLanes,
  minutesOf,
  minutesToPx,
  moveItem,
  pxToMinutes,
  resizeItem,
  snap,
  targetMinutes,
  visibleDays,
  visibleHours,
  weekdayName,
} from './calendar-geometry';
import type { CalendarItem } from './calendar-types';

/** Monday 2 November 2026. */
const WEEK_START = new Date(2026, 10, 2);

const SETTINGS: UserSettings = {
  startTime: '09:00',
  hoursPerDay: 7.5,
  lunchMinutes: 60,
  workDays: [1, 2, 3, 4, 5],
  allocations: [],
  schedules: [],
  spreadPrefixes: [],
  weekAllocations: {},
  leaveIssueKey: 'LEAVE-1',
  placeholderIssueKey: 'GEN-0',
  githubOrgs: [],
  generalIssueKey: 'GEN-1',
  testerFieldName: 'Tester',
  meetingMappings: [],
  microsoft: { tenantId: '', clientId: '', graphUrl: 'https://graph.microsoft.com/v1.0' },
  theme: 'system',
};

/** An item on the week's `dayOffset`-th day, at whole-minute times. */
function item(
  id: string,
  dayOffset: number,
  start: number,
  end: number,
  extra: Partial<CalendarItem> = {},
): CalendarItem {
  const day = new Date(WEEK_START);
  day.setDate(day.getDate() + dayOffset);
  return {
    id,
    issueKey: 'WEB-142',
    title: `Item ${id}`,
    start: minutesOn(day, start),
    end: minutesOn(day, end),
    kind: 'logged',
    ...extra,
  };
}

function minutesOn(day: Date, minutes: number): Date {
  const result = new Date(day);
  result.setHours(0, minutes, 0, 0);
  return result;
}

describe('visibleHours', () => {
  it('runs from an hour before the start to the hour after the day ends', () => {
    expect(visibleHours([], SETTINGS, WEEK_START)).toEqual({ from: 8 * 60, to: 18 * 60 });
  });

  it('widens to include every item', () => {
    const items = [
      item('early', 0, 6 * 60 + 30, 7 * 60),
      item('late', 4, 17 * 60 + 45, 18 * 60 + 30),
    ];
    expect(visibleHours(items, SETTINGS, WEEK_START)).toEqual({ from: 6 * 60, to: 19 * 60 });
  });
});

describe('visibleDays', () => {
  it('lists the working days in week order', () => {
    const days = visibleDays([], SETTINGS, WEEK_START);
    expect(days.map((day) => weekdayName(day))).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri']);
  });

  it('adds Saturday and Sunday only when an item falls on them', () => {
    expect(visibleDays([], SETTINGS, WEEK_START)).toHaveLength(5);

    const saturday = item('sat', 5, 9 * 60, 10 * 60);
    const saturdayDays = visibleDays([saturday], SETTINGS, WEEK_START);
    expect(saturdayDays).toHaveLength(6);
    expect(saturdayDays[5].getDay()).toBe(6);

    const sunday = item('sun', 6, 9 * 60, 10 * 60);
    const allDays = visibleDays([saturday, sunday], SETTINGS, WEEK_START);
    expect(allDays).toHaveLength(7);
    expect(allDays[6].getDay()).toBe(0);
  });

  it('includes Saturday and Sunday when they are working days', () => {
    const days = visibleDays([], { ...SETTINGS, workDays: [1, 2, 3, 4, 5, 6, 7] }, WEEK_START);
    expect(days.map((day) => weekdayName(day))).toEqual([
      'Mon',
      'Tue',
      'Wed',
      'Thu',
      'Fri',
      'Sat',
      'Sun',
    ]);
    const saturdayOnly = visibleDays([], { ...SETTINGS, workDays: [2, 3, 4, 5, 6] }, WEEK_START);
    expect(saturdayOnly.map((day) => weekdayName(day))).toEqual([
      'Tue',
      'Wed',
      'Thu',
      'Fri',
      'Sat',
    ]);
  });
});

describe('minutesToPx and pxToMinutes', () => {
  it('converts minutes to pixels and back', () => {
    expect(minutesToPx(9 * 60, 8 * 60, 64)).toBe(64);
    expect(minutesToPx(8 * 60, 8 * 60, 48)).toBe(0);
    expect(pxToMinutes(64, 8 * 60, 64)).toBe(9 * 60);
    expect(pxToMinutes(0, 8 * 60, 48)).toBe(8 * 60);
  });
});

describe('snap', () => {
  it('snaps to the nearest quarter hour', () => {
    expect(snap(7)).toBe(0);
    expect(snap(8)).toBe(15);
    expect(snap(22)).toBe(15);
    expect(snap(23)).toBe(30);
    expect(snap(10 * 60 + 29)).toBe(10 * 60 + 30);
  });
});

describe('layoutLanes', () => {
  it('gives three mutually overlapping items three lanes', () => {
    const items = [
      item('a', 0, 9 * 60, 11 * 60),
      item('b', 0, 9 * 60 + 30, 12 * 60),
      item('c', 0, 10 * 60, 10 * 60 + 30),
    ];
    expect(layoutLanes(items)).toEqual([
      { id: 'a', lane: 0, lanes: 3 },
      { id: 'b', lane: 1, lanes: 3 },
      { id: 'c', lane: 2, lanes: 3 },
    ]);
  });

  it('sorts by start, then longer first, when assigning lanes', () => {
    const items = [item('short', 0, 9 * 60, 9 * 60 + 30), item('long', 0, 9 * 60, 10 * 60)];
    expect(layoutLanes(items)).toEqual([
      { id: 'long', lane: 0, lanes: 2 },
      { id: 'short', lane: 1, lanes: 2 },
    ]);
  });

  it('gives two separate clusters their own lane counts', () => {
    const items = [
      item('a', 0, 9 * 60, 10 * 60),
      item('b', 0, 9 * 60 + 30, 10 * 60 + 30),
      item('c', 0, 14 * 60, 15 * 60),
    ];
    expect(layoutLanes(items)).toEqual([
      { id: 'a', lane: 0, lanes: 2 },
      { id: 'b', lane: 1, lanes: 2 },
      { id: 'c', lane: 0, lanes: 1 },
    ]);
  });

  it('reuses a lane once its item ends', () => {
    const items = [
      item('a', 0, 9 * 60, 10 * 60),
      item('b', 0, 9 * 60, 11 * 60),
      item('c', 0, 10 * 60, 11 * 60),
    ];
    expect(layoutLanes(items)).toEqual([
      { id: 'b', lane: 0, lanes: 2 },
      { id: 'a', lane: 1, lanes: 2 },
      { id: 'c', lane: 1, lanes: 2 },
    ]);
  });
});

describe('moveItem', () => {
  const bounds = { from: 8 * 60, to: 18 * 60 };

  it('moves the item by the delta, snapped', () => {
    const source = item('m', 0, 9 * 60 + 15, 9 * 60 + 45);
    const moved = moveItem(source, -15, 0, bounds);
    expect(minutesOf(moved.start)).toBe(9 * 60);
    expect(minutesOf(moved.end)).toBe(9 * 60 + 30);
  });

  it('keeps the item inside the visible hours', () => {
    const source = item('m', 0, 9 * 60 + 15, 9 * 60 + 45);
    const clamped = moveItem(source, -120, 0, bounds);
    expect(minutesOf(clamped.start)).toBe(8 * 60);
    expect(minutesOf(clamped.end)).toBe(8 * 60 + 30);
  });

  it('shifts the day by dayDelta', () => {
    const source = item('m', 0, 9 * 60 + 15, 9 * 60 + 45);
    const shifted = moveItem(source, 0, 1, bounds);
    expect(shifted.start.getDate()).toBe(WEEK_START.getDate() + 1);
    expect(minutesOf(shifted.start)).toBe(9 * 60 + 15);
  });
});

describe('resizeItem', () => {
  const bounds = { from: 8 * 60, to: 18 * 60 };

  it('never resizes an item below fifteen minutes', () => {
    const source = item('r', 0, 9 * 60, 9 * 60 + 20);
    const shrunk = resizeItem(source, 'bottom', -30, bounds);
    expect(minutesOf(shrunk.end) - minutesOf(shrunk.start)).toBe(15);
    const raised = resizeItem(source, 'top', 30, bounds);
    expect(minutesOf(raised.end) - minutesOf(raised.start)).toBe(15);
  });

  it('keeps resizes inside the visible hours', () => {
    const late = item('late', 0, 17 * 60 + 30, 17 * 60 + 50);
    const grown = resizeItem(late, 'bottom', 60, bounds);
    expect(minutesOf(grown.end)).toBe(18 * 60);
    const early = item('early', 0, 8 * 60 + 10, 9 * 60);
    const raised = resizeItem(early, 'top', -30, bounds);
    expect(minutesOf(raised.start)).toBe(8 * 60);
  });

  it('snaps the resized edge to a quarter hour', () => {
    const source = item('s', 0, 9 * 60, 9 * 60 + 40);
    const grown = resizeItem(source, 'bottom', 10, bounds);
    expect(minutesOf(grown.end)).toBe(9 * 60 + 45);
  });
});

describe('dayTotals', () => {
  it('totals minutes per day and excludes deleted items', () => {
    const items = [
      item('a', 0, 9 * 60, 10 * 60),
      item('b', 0, 10 * 60, 11 * 60, { state: 'deleted' }),
      item('c', 1, 9 * 60, 9 * 60 + 45),
    ];
    const days = visibleDays([], SETTINGS, WEEK_START);
    const totals = dayTotals(items, days, targetMinutes(SETTINGS));
    expect(totals[0]).toEqual({ day: days[0], minutes: 60, state: 'is-under' });
    expect(totals[1]).toEqual({ day: days[1], minutes: 45, state: 'is-under' });
  });

  it('marks days full and over against the target', () => {
    const items = [item('full', 0, 9 * 60, 16 * 60 + 30), item('over', 1, 9 * 60, 17 * 60)];
    const days = visibleDays([], SETTINGS, WEEK_START);
    const totals = dayTotals(items, days, targetMinutes(SETTINGS));
    expect(totals[0].state).toBe('is-full');
    expect(totals[1].state).toBe('is-over');
  });

  it('leaves empty days without a state', () => {
    const days = visibleDays([], SETTINGS, WEEK_START);
    const totals = dayTotals([], days, targetMinutes(SETTINGS));
    expect(totals.map((total) => total.state)).toEqual(['', '', '', '', '']);
  });
});

describe('formatting', () => {
  it('formats durations and times', () => {
    expect(formatDuration(450)).toBe('7h 30m');
    expect(formatDuration(60)).toBe('1h');
    expect(formatDuration(15)).toBe('15m');
    expect(formatTimeOfDay(9 * 60)).toBe('09:00');
    expect(formatTimeOfDay(17 * 60 + 5)).toBe('17:05');
  });
});

describe('drawnRange', () => {
  const bounds = { from: 8 * 60, to: 18 * 60 };

  it('snaps both ends and orders them whichever way the pointer went', () => {
    expect(drawnRange(10 * 60 + 7, 11 * 60 + 8, bounds)).toEqual({
      start: 10 * 60,
      end: 11 * 60 + 15,
    });
    expect(drawnRange(11 * 60, 10 * 60, bounds)).toEqual({ start: 10 * 60, end: 11 * 60 });
  });

  it('is at least 15 minutes and stays inside the visible hours', () => {
    expect(drawnRange(10 * 60, 10 * 60 + 2, bounds)).toEqual({ start: 10 * 60, end: 10 * 60 + 15 });
    expect(drawnRange(17 * 60, 19 * 60, bounds)).toEqual({ start: 17 * 60, end: 18 * 60 });
    expect(drawnRange(9 * 60, 7 * 60, bounds)).toEqual({ start: 8 * 60, end: 9 * 60 });
  });
});

describe('clickedRange', () => {
  const bounds = { from: 8 * 60, to: 18 * 60 };

  it('selects 30 minutes from the snapped slot, inside the visible hours', () => {
    expect(clickedRange(10 * 60 + 7, bounds)).toEqual({ start: 10 * 60, end: 10 * 60 + 30 });
    expect(clickedRange(17 * 60 + 50, bounds)).toEqual({ start: 17 * 60 + 30, end: 18 * 60 });
  });
});
