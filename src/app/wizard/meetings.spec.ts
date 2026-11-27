import type { CalendarEventInfo, UserSettings } from '../models/domain';
import {
  type MeetingRow,
  buildMeetingBlocks,
  buildMeetingRows,
  meetingStep,
  meetingTicketOptions,
  roundToQuarter,
  ticketState,
} from './meetings';

const WEEK = new Date(2026, 10, 2); // Monday 2 Nov 2026
const SETTINGS: Pick<UserSettings, 'startTime' | 'hoursPerDay' | 'lunchMinutes' | 'workDays'> = {
  startTime: '09:00',
  hoursPerDay: 7.5,
  lunchMinutes: 60,
  workDays: [1, 2, 3, 4, 5],
};

const at = (day: number, h: number, m = 0, s = 0) => new Date(2026, 10, day, h, m, s);
const hhmm = (d: Date) =>
  `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
const times = (blocks: { start: Date; end: Date }[]) =>
  blocks.map((b) => `${hhmm(b.start)}–${hhmm(b.end)}`);

function event(
  id: string,
  start: Date,
  end: Date,
  extra: Partial<CalendarEventInfo> = {},
): CalendarEventInfo {
  return { id, subject: `Meeting ${id}`, start, end, ...extra };
}

function rows(events: CalendarEventInfo[], draft = {}) {
  return buildMeetingRows(events, draft, SETTINGS, WEEK);
}

function row(id: string, start: Date, end: Date, extra: Partial<MeetingRow> = {}): MeetingRow {
  return {
    id,
    subject: `Meeting ${id}`,
    date: '2026-11-04',
    day: 'Wed',
    start,
    end,
    time: `${hhmm(start)}–${hhmm(end)}`,
    notes: [],
    attended: true,
    issueKey: 'OPS-12',
    ...extra,
  };
}

describe('buildMeetingRows', () => {
  it('ticks every meeting with no ticket until you answer', () => {
    const result = rows([event('a', at(4, 9), at(4, 10)), event('b', at(4, 10), at(4, 11))]);
    expect(result.days[0].rows.map((r) => [r.id, r.attended, r.issueKey])).toEqual([
      ['a', true, ''],
      ['b', true, ''],
    ]);
  });

  it("takes the draft's answers once set", () => {
    const result = rows([event('a', at(4, 9), at(4, 10)), event('c', at(4, 11), at(4, 12))], {
      a: { attended: false, issueKey: 'WEB-142' },
      c: { attended: true, issueKey: '' },
    });
    const [a, c] = result.days[0].rows;
    expect([a.attended, a.issueKey]).toEqual([false, 'WEB-142']);
    expect([c.attended, c.issueKey]).toEqual([true, '']);
  });

  it('leaves out events outside the week', () => {
    const result = rows([event('last', at(1, 9), at(1, 10)), event('next', at(9, 9), at(9, 10))]);
    expect(result.days).toEqual([]);
  });

  it('groups by day in time order, with headings and counts', () => {
    const result = rows([
      event('late', at(5, 16), at(5, 16, 30)),
      event('wed', at(4, 14), at(4, 15)),
      event('early', at(5, 9, 30), at(5, 9, 45)),
    ]);
    expect(result.days.map((day) => [day.date, day.heading, day.count])).toEqual([
      ['2026-11-04', 'Wednesday 4', '1 meeting'],
      ['2026-11-05', 'Thursday 5', '2 meetings'],
    ]);
    expect(result.days[1].rows.map((r) => r.id)).toEqual(['early', 'late']);
  });

  it('rounds both ends to the nearest quarter hour, an exact half up', () => {
    const cases: [Date, string][] = [
      [at(4, 10, 5), '10:00'],
      [at(4, 10, 7, 30), '10:15'],
      [at(4, 10, 8), '10:15'],
      [at(4, 10, 37), '10:30'],
      [at(4, 10, 38), '10:45'],
    ];
    for (const [time, expected] of cases) expect(hhmm(roundToQuarter(time))).toBe(expected);

    const result = rows([event('a', at(4, 10, 8), at(4, 10, 37))]);
    expect(result.days[0].rows[0].time).toBe('10:15–10:30');
  });

  it('makes a meeting at least 15 minutes', () => {
    const result = rows([event('a', at(4, 10), at(4, 10, 5))]);
    expect(times(result.days[0].rows)).toEqual(['10:00–10:15']);
  });

  it('notes meetings during lunch and outside working hours', () => {
    const result = rows([
      event('lunch', at(4, 12, 45), at(4, 13, 45)),
      event('late', at(4, 17, 30), at(4, 18, 30)),
      event('saturday', at(7, 10), at(7, 11)),
      event('normal', at(4, 9), at(4, 10)),
    ]);
    const notes = Object.fromEntries(
      result.days.flatMap((day) => day.rows).map((r) => [r.id, r.notes]),
    );
    expect(notes).toEqual({
      normal: [],
      lunch: ['during lunch'],
      late: ['outside your working hours'],
      saturday: ['outside your working hours'],
    });
  });
});

describe('buildMeetingBlocks', () => {
  it('turns attended meetings into meeting blocks with the title as comment', () => {
    const result = buildMeetingBlocks(
      [row('a', at(4, 9), at(4, 10)), row('b', at(4, 11), at(4, 12), { attended: false })],
      [],
    );
    expect(result.blocks).toEqual([
      {
        id: 'meeting:a:0',
        eventId: 'a',
        issueKey: 'OPS-12',
        comment: 'Meeting a',
        start: at(4, 9),
        end: at(4, 10),
        kind: 'meeting',
      },
    ]);
    expect(result.alreadyLogged.size).toBe(0);
  });

  it('trims a meeting around an existing worklog', () => {
    const result = buildMeetingBlocks(
      [row('a', at(4, 9), at(4, 12))],
      [{ start: at(4, 10), end: at(4, 11) }],
    );
    expect(times(result.blocks)).toEqual(['09:00–10:00', '11:00–12:00']);
    expect(result.blocks.map((b) => b.id)).toEqual(['meeting:a:0', 'meeting:a:1']);
  });

  it('keeps only pieces on the quarter-hour grid, of 15 minutes or more', () => {
    const result = buildMeetingBlocks(
      [row('a', at(4, 9), at(4, 10))],
      [{ start: at(4, 9, 10), end: at(4, 9, 50) }],
    );
    expect(times(result.blocks)).toEqual([]);
    expect([...result.alreadyLogged]).toEqual(['a']);

    const trimmed = buildMeetingBlocks(
      [row('b', at(4, 9), at(4, 11))],
      [{ start: at(4, 9), end: at(4, 9, 20) }],
    );
    expect(times(trimmed.blocks)).toEqual(['09:30–11:00']);
  });

  it('gives the time to the earlier of two overlapping meetings', () => {
    const result = buildMeetingBlocks(
      [row('later', at(4, 10), at(4, 11)), row('earlier', at(4, 9, 30), at(4, 10, 30))],
      [],
    );
    expect(result.blocks.map((b) => [b.eventId, `${hhmm(b.start)}–${hhmm(b.end)}`])).toEqual([
      ['earlier', '09:30–10:30'],
      ['later', '10:30–11:00'],
    ]);
  });

  it('marks a meeting with nothing left as already logged', () => {
    const result = buildMeetingBlocks(
      [row('a', at(4, 10), at(4, 11))],
      [{ start: at(4, 9), end: at(4, 12) }],
    );
    expect(result.blocks).toEqual([]);
    expect([...result.alreadyLogged]).toEqual(['a']);
  });
});

describe('ticketState', () => {
  const known = new Map<string, string | null>([
    ['WEB-142', 'Checkout'],
    ['NOPE-1', null],
  ]);

  it('says whether Jira knows the key', () => {
    expect(ticketState('', known, true)).toBe('empty');
    expect(ticketState('WEB-142', known, true)).toBe('valid');
    expect(ticketState('NOPE-1', known, true)).toBe('unknown');
    expect(ticketState('not a key', known, true)).toBe('unknown');
    expect(ticketState('API-87', known, true)).toBe('checking');
  });

  it("takes any key-shaped value when Jira can't be asked", () => {
    expect(ticketState('API-87', known, false)).toBe('valid');
    expect(ticketState('nope', known, false)).toBe('unknown');
  });
});

describe('meetingStep', () => {
  const known = new Map<string, string | null>([
    ['OPS-12', 'Team ceremonies'],
    ['NOPE-1', null],
  ]);

  it('gives errors to ticked meetings without a valid ticket and counts them', () => {
    const result = rows([
      event('ok', at(4, 9), at(4, 10)),
      event('empty', at(4, 10), at(4, 11)),
      event('unknown', at(4, 11), at(4, 12)),
      event('checking', at(4, 14), at(4, 15)),
      event('off', at(4, 15), at(4, 16)),
    ]);
    const draft = (id: string, issueKey: string) => ({
      ...result.days[0].rows.find((r) => r.id === id)!,
      issueKey,
    });
    const withKeys = {
      ...result,
      days: [
        {
          ...result.days[0],
          rows: [
            draft('ok', 'OPS-12'),
            draft('empty', ''),
            draft('unknown', 'NOPE-1'),
            draft('checking', 'API-87'),
            { ...draft('off', ''), attended: false },
          ],
        },
      ],
    };
    const step = meetingStep(withKeys, new Set(), (key) => ticketState(key, known, true));
    expect(step.days[0].rows.map((r) => [r.id, r.ticked, r.error])).toEqual([
      ['ok', true, null],
      ['empty', true, 'Choose a ticket, or untick the meeting.'],
      ['unknown', true, 'No such ticket in Jira'],
      ['checking', true, null],
      ['off', false, null],
    ]);
    expect(step.missing).toBe(3);
  });

  it('unticks and disables meetings already logged, and needs no ticket for them', () => {
    const result = rows([event('a', at(4, 9), at(4, 10))]);
    const step = meetingStep(result, new Set(['a']), () => 'empty');
    expect(step.days[0].rows[0]).toMatchObject({
      ticked: false,
      alreadyLogged: true,
      meta: 'Already logged',
      error: null,
    });
    expect(step.missing).toBe(0);
  });
});

describe('meetingTicketOptions', () => {
  it('lists tickets with evidence this week, then existing worklogs, once each', () => {
    const options = meetingTicketOptions(
      [
        { issueKey: 'WEB-151', at: at(3, 10) },
        { issueKey: 'OLD-1', at: at(1, 10) },
        { issueKey: 'OPS-12', at: at(4, 10) },
      ],
      ['WEB-142', 'WEB-151'],
      new Map([
        ['OPS-12', 'Team ceremonies'],
        ['WEB-142', 'Checkout'],
      ]),
      WEEK,
    );
    expect(options).toEqual([
      { key: 'WEB-151', summary: '' },
      { key: 'OPS-12', summary: 'Team ceremonies' },
      { key: 'WEB-142', summary: 'Checkout' },
    ]);
  });
});
