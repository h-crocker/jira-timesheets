import type { CalendarEventInfo, MeetingMapping, UserSettings } from '../models/domain';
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
  return {
    id,
    subject: `Meeting ${id}`,
    start,
    end,
    isAllDay: false,
    isCancelled: false,
    showAs: 'busy',
    response: 'accepted',
    organizerName: 'Sam Example',
    ...extra,
  };
}

function rows(events: CalendarEventInfo[], draft = {}, mappings: MeetingMapping[] = []) {
  return buildMeetingRows(events, draft, mappings, SETTINGS, WEEK);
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
    recurring: false,
    response: 'accepted',
    cancelled: false,
    status: 'Accepted',
    notes: [],
    attended: true,
    issueKey: 'OPS-12',
    remembered: false,
    remember: true,
    ...extra,
  };
}

describe('buildMeetingRows', () => {
  it('leaves out events shown as out of office (D16)', () => {
    const result = rows([
      event('a', at(4, 9), at(4, 10)),
      event('away', at(4, 13), at(4, 17), { showAs: 'oof', response: 'organizer' }),
      event('gone', at(5, 13), at(5, 17), { showAs: 'oof', response: 'declined' }),
    ]);
    expect(result.days.flatMap((day) => day.rows).map((row) => row.id)).toEqual(['a']);
    expect(result.declined).toEqual([]);
  });

  it('ticks accepted meetings and ones you organise, not tentative or unanswered ones', () => {
    const result = rows([
      event('a', at(4, 9), at(4, 10), { response: 'accepted' }),
      event('b', at(4, 10), at(4, 11), { response: 'organizer' }),
      event('c', at(4, 11), at(4, 12), { response: 'tentativelyAccepted' }),
      event('d', at(4, 14), at(4, 15), { response: 'notResponded' }),
      event('e', at(4, 15), at(4, 16), { response: 'none' }),
    ]);
    const all = result.days.flatMap((day) => day.rows);
    expect(all.map((r) => [r.id, r.attended, r.status])).toEqual([
      ['a', true, 'Accepted'],
      ['b', true, 'Organiser'],
      ['c', false, 'Tentative'],
      ['d', false, 'Unanswered'],
      ['e', false, 'Unanswered'],
    ]);
    expect(all.every((r) => r.remember)).toBe(true);
  });

  it("takes the draft's answers once set", () => {
    const result = rows(
      [
        event('a', at(4, 9), at(4, 10)),
        event('c', at(4, 11), at(4, 12), { response: 'tentativelyAccepted' }),
      ],
      {
        a: { attended: false, issueKey: 'WEB-142', remember: false },
        c: { attended: true, issueKey: '', remember: true },
      },
    );
    const [a, c] = result.days[0].rows;
    expect([a.attended, a.issueKey, a.remember]).toEqual([false, 'WEB-142', false]);
    expect([c.attended, c.issueKey]).toEqual([true, '']);
  });

  it('leaves out all-day events and folds declined and cancelled ones away', () => {
    const result = rows([
      event('a', at(4, 9), at(4, 10)),
      event('all-day', at(4, 0), at(5, 0), { isAllDay: true }),
      event('declined', at(5, 15), at(5, 16), { response: 'declined' }),
      event('cancelled', at(5, 11), at(5, 12), { isCancelled: true }),
    ]);
    expect(result.days.flatMap((day) => day.rows.map((r) => r.id))).toEqual(['a']);
    expect(result.declined.map((r) => [r.id, r.status, r.day, r.time])).toEqual([
      ['cancelled', 'Cancelled', 'Thu', '11:00–12:00'],
      ['declined', 'Declined', 'Thu', '15:00–16:00'],
    ]);
    expect(result.declinedCount).toBe(1);
    expect(result.cancelledCount).toBe(1);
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

  it('fills the remembered ticket, by series first, then by title', () => {
    const mappings: MeetingMapping[] = [
      { id: 'subject:stand-up', subject: 'Stand-up', issueKey: 'GEN-1', updatedAt: '' },
      { id: 'series:s1', seriesId: 's1', subject: 'Old name', issueKey: 'OPS-12', updatedAt: '' },
    ];
    const result = rows(
      [
        event('series', at(4, 9), at(4, 10), { subject: 'Stand-up', seriesId: 's1' }),
        event('title', at(4, 10), at(4, 11), { subject: '  stand-UP ' }),
        event('none', at(4, 11), at(4, 12), { subject: 'Something else' }),
      ],
      {},
      mappings,
    );
    const [series, title, none] = result.days[0].rows;
    expect([series.issueKey, series.remembered, series.recurring]).toEqual(['OPS-12', true, true]);
    expect([title.issueKey, title.remembered, title.recurring]).toEqual(['GEN-1', true, false]);
    expect([none.issueKey, none.remembered]).toEqual(['', false]);
  });

  it("prefers the draft's ticket to the remembered one, and then isn't Remembered", () => {
    const mappings: MeetingMapping[] = [
      { id: 'series:s1', seriesId: 's1', subject: 'Stand-up', issueKey: 'OPS-12', updatedAt: '' },
    ];
    const result = rows(
      [event('a', at(4, 9), at(4, 10), { subject: 'Stand-up', seriesId: 's1' })],
      { a: { attended: true, issueKey: 'WEB-142', remember: true } },
      mappings,
    );
    expect([result.days[0].rows[0].issueKey, result.days[0].rows[0].remembered]).toEqual([
      'WEB-142',
      false,
    ]);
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
      event('off', at(4, 15), at(4, 16), { response: 'tentativelyAccepted' }),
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
            draft('off', ''),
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
    expect(step.days[0].rows[4].meta).toBe('Tentative');
  });

  it('unticks and disables meetings already logged, and needs no ticket for them', () => {
    const result = rows([event('a', at(4, 9), at(4, 10))]);
    const step = meetingStep(result, new Set(['a']), () => 'empty');
    expect(step.days[0].rows[0]).toMatchObject({
      ticked: false,
      alreadyLogged: true,
      meta: 'Accepted · Already logged',
      error: null,
    });
    expect(step.missing).toBe(0);
  });
});

describe('meetingTicketOptions', () => {
  it('lists remembered tickets, then evidence this week, then existing worklogs, once each', () => {
    const options = meetingTicketOptions(
      [{ id: 'm', subject: 'Stand-up', issueKey: 'OPS-12', updatedAt: '' }],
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
      { key: 'OPS-12', summary: 'Team ceremonies' },
      { key: 'WEB-151', summary: '' },
      { key: 'WEB-142', summary: 'Checkout' },
    ]);
  });
});
