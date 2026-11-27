import type { MeetingRepeat, ScheduledMeeting } from '../models/domain';
import {
  meetingDefaults,
  monthlyDefaults,
  nextOccurrence,
  occurrences,
  repeatSummary,
} from './meeting-schedule';

const WORKING = { workDays: [1, 2, 3, 4, 5] };

function meeting(repeat: MeetingRepeat, extra: Partial<ScheduledMeeting> = {}): ScheduledMeeting {
  return {
    id: 'm1',
    title: 'Sprint planning',
    issueKey: 'OPS-12',
    start: '14:00',
    end: '15:00',
    repeat,
    startsOn: '2026-01-05',
    endsOn: '',
    ...extra,
  };
}

const weekly = (days: number[], every: 1 | 2 | 4 = 1): MeetingRepeat => ({
  kind: 'weekly',
  every,
  days,
});

/** The dates (yyyy-mm-dd) a meeting happens on in the week starting `monday`. */
function dates(m: ScheduledMeeting, monday: Date, settings = WORKING): string[] {
  return occurrences(m, monday, settings).map((o) => o.date);
}

describe('occurrences', () => {
  it("doesn't repeat: only on its date, and in no other week", () => {
    const m = meeting({ kind: 'none' }, { startsOn: '2026-11-05' });
    const [only, ...rest] = occurrences(m, new Date(2026, 10, 2), WORKING);
    expect(rest).toEqual([]);
    expect(only).toEqual({
      id: 'm1:2026-11-05',
      meetingId: 'm1',
      date: '2026-11-05',
      title: 'Sprint planning',
      issueKey: 'OPS-12',
      start: new Date(2026, 10, 5, 14),
      end: new Date(2026, 10, 5, 15),
    });
    expect(dates(m, new Date(2026, 10, 9))).toEqual([]);
    expect(dates(m, new Date(2026, 9, 26))).toEqual([]);
  });

  it('every working day follows workDays', () => {
    const m = meeting({ kind: 'daily' });
    expect(dates(m, new Date(2026, 10, 2))).toEqual([
      '2026-11-02',
      '2026-11-03',
      '2026-11-04',
      '2026-11-05',
      '2026-11-06',
    ]);
    expect(dates(m, new Date(2026, 10, 2), { workDays: [1, 2, 3, 4] })).toEqual([
      '2026-11-02',
      '2026-11-03',
      '2026-11-04',
      '2026-11-05',
    ]);
  });

  it('weekly on Tuesday and Thursday, in time order', () => {
    const m = meeting(weekly([2, 4]));
    expect(dates(m, new Date(2026, 10, 2))).toEqual(['2026-11-03', '2026-11-05']);
  });

  it('weekly on a Saturday you do not work still happens', () => {
    const m = meeting(weekly([6]));
    expect(dates(m, new Date(2026, 10, 2))).toEqual(['2026-11-07']);
  });

  it('every 2 weeks counts weeks from the one Starts on is in', () => {
    const m = meeting(weekly([3], 2), { startsOn: '2026-10-21' });
    expect(dates(m, new Date(2026, 9, 12))).toEqual([]);
    expect(dates(m, new Date(2026, 9, 19))).toEqual(['2026-10-21']);
    expect(dates(m, new Date(2026, 9, 26))).toEqual([]);
    expect(dates(m, new Date(2026, 10, 2))).toEqual(['2026-11-04']);
    expect(dates(m, new Date(2026, 10, 9))).toEqual([]);
  });

  it('every 4 weeks happens in only the first and fifth of five weeks', () => {
    const m = meeting(weekly([3], 4), { startsOn: '2026-10-21' });
    const weeks = [19, 26, 33, 40, 47].map((day) => new Date(2026, 9, day));
    expect(weeks.map((week) => dates(m, week).length)).toEqual([1, 0, 0, 0, 1]);
    expect(dates(m, weeks[4])).toEqual(['2026-11-18']);
  });

  it('Starts on mid-week leaves out the earlier days; Ends on is inclusive', () => {
    const daily = meeting({ kind: 'daily' }, { startsOn: '2026-11-04', endsOn: '2026-11-12' });
    expect(dates(daily, new Date(2026, 10, 2))).toEqual(['2026-11-04', '2026-11-05', '2026-11-06']);
    expect(dates(daily, new Date(2026, 10, 9))).toEqual([
      '2026-11-09',
      '2026-11-10',
      '2026-11-11',
      '2026-11-12',
    ]);
    expect(dates(daily, new Date(2026, 9, 26))).toEqual([]);
    expect(dates(daily, new Date(2026, 10, 16))).toEqual([]);
  });

  it('monthly on the 1st, 2nd, 3rd, 4th and last Tuesday', () => {
    const nth = (n: 1 | 2 | 3 | 4 | -1) => meeting({ kind: 'monthly-nth', nth: n, weekday: 2 });
    // November 2026: Tuesdays 3, 10, 17 and 24.
    expect(dates(nth(1), new Date(2026, 10, 2))).toEqual(['2026-11-03']);
    expect(dates(nth(2), new Date(2026, 10, 9))).toEqual(['2026-11-10']);
    expect(dates(nth(3), new Date(2026, 10, 16))).toEqual(['2026-11-17']);
    expect(dates(nth(4), new Date(2026, 10, 23))).toEqual(['2026-11-24']);
    expect(dates(nth(2), new Date(2026, 10, 2))).toEqual([]);
  });

  it('monthly on the last Tuesday, in months with five Tuesdays and with four', () => {
    const last = meeting({ kind: 'monthly-nth', nth: -1, weekday: 2 });
    // December 2026 has five Tuesdays (1, 8, 15, 22, 29); November four.
    expect(dates(last, new Date(2026, 11, 21))).toEqual([]);
    expect(dates(last, new Date(2026, 11, 28))).toEqual(['2026-12-29']);
    expect(dates(last, new Date(2026, 10, 23))).toEqual(['2026-11-24']);
    expect(
      dates(meeting({ kind: 'monthly-nth', nth: 4, weekday: 2 }), new Date(2026, 11, 28)),
    ).toEqual([]);
  });

  it('monthly on day 31 is on the last day of shorter months', () => {
    const m = meeting({ kind: 'monthly-date', day: 31 });
    expect(dates(m, new Date(2026, 10, 30))).toEqual(['2026-11-30']);
    // 28 Feb 2027 is a Sunday: it moves to Monday 1 March.
    expect(dates(m, new Date(2027, 1, 22))).toEqual([]);
    expect(dates(m, new Date(2027, 2, 1))).toEqual(['2027-03-01']);
    // Working every day, it stays on 28 Feb.
    expect(dates(m, new Date(2027, 1, 22), { workDays: [1, 2, 3, 4, 5, 6, 7] })).toEqual([
      '2027-02-28',
    ]);
    const day29 = meeting({ kind: 'monthly-date', day: 29 });
    expect(dates(day29, new Date(2028, 1, 28))).toEqual(['2028-02-29']);
  });

  it('monthly on day 15 that falls on a Sunday moves to the Monday', () => {
    const m = meeting({ kind: 'monthly-date', day: 15 });
    expect(dates(m, new Date(2026, 10, 9))).toEqual([]);
    expect(dates(m, new Date(2026, 10, 16))).toEqual(['2026-11-16']);
  });

  it('monthly on day 31 of October, a Saturday, moves into the next month', () => {
    const m = meeting({ kind: 'monthly-date', day: 31 });
    expect(dates(m, new Date(2026, 9, 26))).toEqual([]);
    expect(dates(m, new Date(2026, 10, 2))).toEqual(['2026-11-02']);
    // Ends on bounds the day it really happens.
    expect(dates({ ...m, endsOn: '2026-10-31' }, new Date(2026, 10, 2))).toEqual([]);
    expect(dates({ ...m, endsOn: '2026-10-31' }, new Date(2026, 9, 26))).toEqual([]);
  });

  it('keeps the local time and length across daylight saving changes', () => {
    const daily = meeting({ kind: 'daily' }, { start: '09:30', end: '10:00' });
    const sunday = meeting(weekly([7]), { start: '09:30', end: '10:00' });
    for (const week of [
      new Date(2026, 2, 2),
      new Date(2026, 2, 23),
      new Date(2026, 9, 19),
      new Date(2026, 9, 26),
    ]) {
      const all = [...occurrences(daily, week, WORKING), ...occurrences(sunday, week, WORKING)];
      expect(all).toHaveLength(6);
      for (const o of all) {
        expect([o.start.getHours(), o.start.getMinutes()]).toEqual([9, 30]);
        expect([o.end.getHours(), o.end.getMinutes()]).toEqual([10, 0]);
        expect(o.end.getTime() - o.start.getTime()).toBe(30 * 60_000);
      }
    }
    const fortnightly = meeting(weekly([1], 2), { startsOn: '2026-03-16' });
    expect(dates(fortnightly, new Date(2026, 2, 30))).toEqual(['2026-03-30']);
    expect(dates(fortnightly, new Date(2026, 2, 23))).toEqual([]);
  });
});

describe('nextOccurrence', () => {
  const thursday = new Date(2026, 10, 5, 17, 0);

  it('counts today, even after the meeting', () => {
    const next = nextOccurrence(meeting(weekly([4])), thursday, WORKING);
    expect(next?.date).toBe('2026-11-05');
  });

  it('finds the next week', () => {
    expect(nextOccurrence(meeting(weekly([3])), thursday, WORKING)?.date).toBe('2026-11-11');
  });

  it('gives null for a meeting that has ended', () => {
    const ended = meeting(weekly([1]), { endsOn: '2026-10-26' });
    expect(nextOccurrence(ended, thursday, WORKING)).toBeNull();
  });

  it('finds a monthly meeting next month', () => {
    const m = meeting({ kind: 'monthly-nth', nth: 1, weekday: 3 });
    expect(nextOccurrence(m, thursday, WORKING)?.date).toBe('2026-12-02');
  });

  it('looks no more than 366 days ahead', () => {
    const later = meeting(weekly([1]), { startsOn: '2027-11-08' });
    expect(nextOccurrence(later, thursday, WORKING)).toBeNull();
  });
});

describe('repeatSummary', () => {
  const today = new Date(2026, 10, 5);
  const both = (repeat: MeetingRepeat, extra: Partial<ScheduledMeeting> = {}) => [
    repeatSummary(meeting(repeat, extra), 'short', today),
    repeatSummary(meeting(repeat, extra), 'full', today),
  ];

  it('describes every kind of repeat', () => {
    expect(repeatSummary(meeting({ kind: 'none' }), 'short', today)).toBe('This week only');
    expect(both({ kind: 'daily' })).toEqual(['Every working day', 'Every working day']);
    expect(both(weekly([2]))).toEqual(['Weekly', 'Weekly on Tuesday']);
    expect(both(weekly([3], 2))).toEqual(['Every 2 weeks', 'Every 2 weeks on Wednesday']);
    expect(both(weekly([1], 4))).toEqual(['Every 4 weeks', 'Every 4 weeks on Monday']);
    expect(both({ kind: 'monthly-nth', nth: 2, weekday: 2 })).toEqual([
      '2nd Tuesday monthly',
      '2nd Tuesday monthly',
    ]);
    expect(both({ kind: 'monthly-nth', nth: -1, weekday: 5 })).toEqual([
      'Last Friday monthly',
      'Last Friday monthly',
    ]);
    expect(both({ kind: 'monthly-date', day: 15 })).toEqual(['15th monthly', '15th monthly']);
  });

  it('names one or two weekdays in full, three or more short, Monday first', () => {
    const full = (days: number[]) => repeatSummary(meeting(weekly(days)), 'full', today);
    expect(full([2, 4])).toBe('Weekly on Tuesday and Thursday');
    expect(full([1, 3, 5])).toBe('Weekly on Mon, Wed and Fri');
    expect(full([1, 2, 3, 7])).toBe('Weekly on Mon, Tue, Wed and Sun');
  });

  it('uses English ordinals', () => {
    const day = (n: number) =>
      repeatSummary(meeting({ kind: 'monthly-date', day: n }), 'short', today);
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 31].map(day)).toEqual([
      '1st monthly',
      '2nd monthly',
      '3rd monthly',
      '4th monthly',
      '11th monthly',
      '12th monthly',
      '13th monthly',
      '21st monthly',
      '22nd monthly',
      '23rd monthly',
      '31st monthly',
    ]);
    const nth = (n: 1 | 3 | 4) =>
      repeatSummary(meeting({ kind: 'monthly-nth', nth: n, weekday: 1 }), 'short', today);
    expect([nth(1), nth(3), nth(4)]).toEqual([
      '1st Monday monthly',
      '3rd Monday monthly',
      '4th Monday monthly',
    ]);
  });

  it('adds " from" for a later start and " until" for an end, in full only', () => {
    const m = meeting(weekly([1]), { startsOn: '2026-11-16', endsOn: '2026-12-18' });
    expect(repeatSummary(m, 'full', today)).toBe(
      'Weekly on Monday from 16 Nov 2026 until 18 Dec 2026',
    );
    expect(repeatSummary(m, 'short', today)).toBe('Weekly');
    const started = meeting(weekly([1]), { startsOn: '2026-11-05' });
    expect(repeatSummary(started, 'full', today)).toBe('Weekly on Monday');
    const until = meeting({ kind: 'daily' }, { endsOn: '2026-10-26' });
    expect(repeatSummary(until, 'full', today)).toBe('Every working day until 26 Oct 2026');
  });
});

describe('meetingDefaults', () => {
  it('on the Schedule page: weekly on the weekday of today, 09:00–09:30', () => {
    expect(meetingDefaults('schedule', new Date(2026, 10, 5, 15))).toEqual({
      id: '',
      title: '',
      issueKey: '',
      start: '09:00',
      end: '09:30',
      repeat: { kind: 'weekly', every: 1, days: [4] },
      startsOn: '2026-11-05',
      endsOn: '',
    });
  });

  it("in step 2: doesn't repeat, on today when it is in the week", () => {
    const made = meetingDefaults('step', new Date(2026, 10, 5, 15), new Date(2026, 10, 2));
    expect(made.repeat).toEqual({ kind: 'none' });
    expect(made.startsOn).toBe('2026-11-05');
  });

  it("in step 2 for another week: that week's first working day", () => {
    const today = new Date(2026, 10, 5);
    expect(meetingDefaults('step', today, new Date(2026, 9, 26)).startsOn).toBe('2026-10-26');
    expect(meetingDefaults('step', today, new Date(2026, 9, 26), [2, 3]).startsOn).toBe(
      '2026-10-27',
    );
  });
});

describe('monthlyDefaults', () => {
  it('takes the position and weekday of Starts on, and its day of the month', () => {
    expect(monthlyDefaults('2026-10-21')).toEqual({
      nth: { kind: 'monthly-nth', nth: 3, weekday: 3 },
      date: { kind: 'monthly-date', day: 21 },
    });
  });

  it('calls the fifth of a weekday "last"', () => {
    expect(monthlyDefaults('2026-12-29').nth).toEqual({
      kind: 'monthly-nth',
      nth: -1,
      weekday: 2,
    });
  });
});
