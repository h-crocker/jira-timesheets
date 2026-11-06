import type { CalendarEventInfo, UserSettings } from '../models/domain';
import { buildLeaveBlocks, middaySplit, outOfOfficeSuggestions } from './leave';

const WEEK = new Date(2026, 10, 2); // Monday 2 Nov 2026
const SETTINGS: Pick<
  UserSettings,
  'startTime' | 'hoursPerDay' | 'lunchMinutes' | 'workDays' | 'leaveIssueKey'
> = {
  startTime: '09:00',
  hoursPerDay: 7.5,
  lunchMinutes: 60,
  workDays: [1, 2, 3, 4, 5],
  leaveIssueKey: 'LEAVE-1',
};

const at = (day: number, h: number, m = 0) => new Date(2026, 10, day, h, m);
const times = (blocks: { start: Date; end: Date }[]) =>
  blocks.map((b) => `${hhmm(b.start)}–${hhmm(b.end)}`);
const hhmm = (d: Date) =>
  `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

function oof(day: number, from: [number, number], to: [number, number]): CalendarEventInfo {
  return {
    id: `oof-${day}-${from.join('')}`,
    subject: 'Out of office',
    start: at(day, ...from),
    end: at(day, ...to),
    isAllDay: false,
    isCancelled: false,
    showAs: 'oof',
    response: 'organizer',
    organizerName: 'Sam Example',
  };
}

describe('buildLeaveBlocks', () => {
  it('splits the day where lunch starts', () => {
    expect(hhmm(middaySplit(WEEK, SETTINGS))).toBe('12:45');
  });

  it('fills a day off around an existing worklog and leaves the worklog alone', () => {
    const worklog = { start: at(3, 10, 0), end: at(3, 11, 30) };
    const blocks = buildLeaveBlocks({ '2026-11-03': 'day' }, [worklog], SETTINGS, WEEK);

    expect(times(blocks)).toEqual(['09:00–10:00', '11:30–12:45', '13:45–17:30']);
    expect(blocks.map((b) => b.id)).toEqual([
      'leave:2026-11-03:0',
      'leave:2026-11-03:1',
      'leave:2026-11-03:2',
    ]);
    expect(blocks.every((b) => b.issueKey === 'LEAVE-1')).toBe(true);
  });

  it('leaves a whole 15-minute slot alone when a worklog covers part of it', () => {
    const worklog = { start: at(3, 9, 0), end: at(3, 9, 20) };
    const blocks = buildLeaveBlocks({ '2026-11-03': 'morning' }, [worklog], SETTINGS, WEEK);
    expect(times(blocks)).toEqual(['09:30–12:45']);
  });

  it('fills the morning for Morning off', () => {
    const blocks = buildLeaveBlocks({ '2026-11-02': 'morning' }, [], SETTINGS, WEEK);
    expect(times(blocks)).toEqual(['09:00–12:45']);
    expect(blocks[0].start).toEqual(at(2, 9));
  });

  it('fills the afternoon for Afternoon off', () => {
    const blocks = buildLeaveBlocks({ '2026-11-06': 'afternoon' }, [], SETTINGS, WEEK);
    expect(times(blocks)).toEqual(['13:45–17:30']);
    expect(blocks[0].id).toBe('leave:2026-11-06:0');
  });

  it('splits at the same point when there is no lunch', () => {
    const noLunch = { ...SETTINGS, lunchMinutes: 0 };
    expect(times(buildLeaveBlocks({ '2026-11-02': 'morning' }, [], noLunch, WEEK))).toEqual([
      '09:00–12:45',
    ]);
    expect(times(buildLeaveBlocks({ '2026-11-02': 'afternoon' }, [], noLunch, WEEK))).toEqual([
      '12:45–16:30',
    ]);
  });

  it('adds nothing for working days, or days that are not working days', () => {
    expect(buildLeaveBlocks({ '2026-11-02': 'working' }, [], SETTINGS, WEEK)).toEqual([]);
    expect(buildLeaveBlocks({ '2026-11-07': 'day' }, [], SETTINGS, WEEK)).toEqual([]);
    expect(buildLeaveBlocks({}, [], SETTINGS, WEEK)).toEqual([]);
  });
});

describe('outOfOfficeSuggestions', () => {
  it('preselects Friday afternoon for an event 13:00–17:30 on Friday', () => {
    const suggestions = outOfOfficeSuggestions([oof(6, [13, 0], [17, 30])], SETTINGS, WEEK);
    expect(suggestions).toEqual({ '2026-11-06': { choice: 'afternoon', start: at(6, 13) } });
  });

  it("doesn't preselect anything for one covering an hour", () => {
    expect(outOfOfficeSuggestions([oof(6, [14, 0], [15, 0])], SETTINGS, WEEK)).toEqual({});
  });

  it('preselects the whole day when both halves are mostly covered', () => {
    const suggestions = outOfOfficeSuggestions([oof(4, [8, 0], [18, 0])], SETTINGS, WEEK);
    expect(suggestions['2026-11-04'].choice).toBe('day');
  });

  it('preselects the morning when half of it is covered', () => {
    // 09:00–12:45 is 3h 45m; 1h 52.5m is half of it.
    const suggestions = outOfOfficeSuggestions([oof(2, [10, 45], [12, 45])], SETTINGS, WEEK);
    expect(suggestions['2026-11-02'].choice).toBe('morning');
  });

  it('ignores events that are not out of office, and cancelled ones', () => {
    const busy = { ...oof(6, [9, 0], [17, 30]), showAs: 'busy' };
    const cancelled = { ...oof(5, [9, 0], [17, 30]), isCancelled: true };
    expect(outOfOfficeSuggestions([busy, cancelled], SETTINGS, WEEK)).toEqual({});
  });
});
