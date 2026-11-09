import type { CalendarItem } from '../components/week-calendar/calendar-types';
import type { Evidence } from '../estimation/types';
import { type WeekChecksInput, weekChecks } from './week-checks';

const WEEK = new Date(2026, 10, 2); // a Monday

let nextId = 0;

/** An item on a weekday (0 = Monday) from hours as decimals. */
function at(
  day: number,
  from: number,
  to: number,
  issueKey = 'WEB-1',
  kind: CalendarItem['kind'] = 'ticket',
): CalendarItem {
  const time = (hours: number) => new Date(2026, 10, 2 + day, 0, hours * 60);
  return { id: `i${nextId++}`, issueKey, title: '', kind, start: time(from), end: time(to) };
}

/** A clean day: 09:00–12:45 and 13:45–17:30, 7h 30m. */
function fullDay(day: number): CalendarItem[] {
  return [at(day, 9, 12.75), at(day, 13.75, 17.5)];
}

const FULL_WEEK = [0, 1, 2, 3, 4].flatMap(fullDay);

function others(day: number): CalendarItem[] {
  return FULL_WEEK.filter((item) => item.start.getDate() !== 2 + day);
}

function input(items: CalendarItem[], overrides: Partial<WeekChecksInput> = {}): WeekChecksInput {
  return {
    weekStart: WEEK,
    settings: {
      startTime: '09:00',
      hoursPerDay: 7.5,
      lunchMinutes: 60,
      workDays: [1, 2, 3, 4, 5],
      leaveIssueKey: 'LEAVE-1',
    },
    items,
    timeOff: {},
    jiraEvidence: [],
    ...overrides,
  };
}

function moved(issueKey: string, at: Date, category: 'done' | 'indeterminate'): Evidence {
  return {
    id: `${issueKey}:${at.getTime()}`,
    issueKey,
    at,
    kind: 'jira-transition',
    transition: { toStatusName: 'X', toStatusCategory: category, asTester: false },
    label: '',
  };
}

function messages(value: WeekChecksInput): string[] {
  return weekChecks(value).map((check) => `${check.level}: ${check.message}`);
}

describe('weekChecks', () => {
  it('finds nothing in a clean week', () => {
    expect(weekChecks(input(FULL_WEEK))).toEqual([]);
  });

  it('warns about a day over its hours', () => {
    const items = [...others(2), ...fullDay(2), at(2, 17.5, 18.25, 'WEB-2')];
    expect(messages(input(items))[0]).toBe('warning: Wed is 45m over 7h 30m');
  });

  it('warns about a working day under its hours', () => {
    const items = [...others(3), at(3, 9, 12.75), at(3, 13.75, 17)];
    expect(messages(input(items))).toEqual(['warning: Thu has 30m not logged']);
  });

  it('does not ask for time on a day off', () => {
    const items = others(4);
    expect(messages(input(items, { timeOff: { '2026-11-06': 'day' } }))).toEqual([]);
  });

  it('warns about anything but leave on a day off', () => {
    const items = [...others(4), at(4, 9, 10)];
    expect(messages(input(items, { timeOff: { '2026-11-06': 'day' } }))).toEqual([
      'warning: Fri is a day off but has 1h of WEB-1',
    ]);
    const leave = [...others(4), at(4, 9, 10, 'LEAVE-1', 'leave')];
    expect(messages(input(leave, { timeOff: { '2026-11-06': 'day' } }))).toEqual([]);
  });

  it('warns about two items overlapping, naming the time they share', () => {
    const items = [
      ...others(0),
      at(0, 9, 12.75),
      at(0, 13.75, 14.5, 'WEB-1'),
      at(0, 14, 17, 'OPS-12'),
    ];
    expect(messages(input(items))).toEqual(['warning: Mon 14:00–14:30 has both WEB-1 and OPS-12']);
  });

  it('notes an item outside working hours', () => {
    const items = [...others(1), at(1, 9, 12.75), at(1, 13.75, 17), at(1, 18, 18.5)];
    expect(messages(input(items))).toEqual(['info: Tue 18:00–18:30 is outside your working hours']);
  });

  it('notes time after you moved a ticket to Done', () => {
    const jiraEvidence = [moved('WEB-1', new Date(2026, 10, 4, 18), 'done')];
    const items = [
      ...others(3),
      ...fullDay(3).map((item) => ({ ...item, issueKey: 'WEB-2' })),
      at(3, 17.5, 18.5),
    ];
    const noOthers = items.filter(
      (item) => item.issueKey !== 'WEB-1' || item.start.getDate() === 5,
    );
    expect(messages(input(noOthers, { jiraEvidence }))).toContain(
      'info: WEB-1 has 1h on Thu after you moved it to Done on Wed',
    );
  });

  it('says nothing once you moved the ticket back', () => {
    const jiraEvidence = [
      moved('WEB-1', new Date(2026, 10, 4, 18), 'done'),
      moved('WEB-1', new Date(2026, 10, 5, 8), 'indeterminate'),
    ];
    expect(weekChecks(input(FULL_WEEK, { jiraEvidence }))).toEqual([]);
  });

  it('does not note a move to Done from before the week on show', () => {
    const jiraEvidence = [moved('WEB-1', new Date(2026, 9, 30, 18), 'done')];
    expect(weekChecks(input(FULL_WEEK, { jiraEvidence }))).toEqual([]);
  });

  it('warns about each block with no ticket, by name', () => {
    const noTicket = [at(4, 16, 17, ''), at(1, 9, 9.5, '  ')];
    expect(messages(input(FULL_WEEK, { noTicket }))).toEqual([
      "warning: Tue 09:00–09:30 has no ticket and won't be saved",
      "warning: Fri 16:00–17:00 has no ticket and won't be saved",
    ]);
  });

  it('notes no-evidence time on a day', () => {
    const items = [
      ...others(4),
      at(4, 9, 12.75),
      at(4, 13.75, 16.5),
      at(4, 16.5, 17.5, 'GEN-1', 'none'),
    ];
    expect(messages(input(items))).toEqual(['info: Fri has 1h with no evidence, on GEN-1']);
  });

  it('returns checks in day order', () => {
    const items = [...others(0).filter((i) => i.start.getDate() !== 6), ...fullDay(0).slice(1)];
    expect(weekChecks(input(items)).map((check) => check.day.getDate())).toEqual([2, 6]);
  });
});
