import type { ScheduledMeeting, UserSettings } from '../models/domain';
import { freshDraft } from './wizard-draft';
import {
  type MeetingBlockInput,
  buildMeetingBlocks,
  buildMeetingDays,
  meetingFormTickets,
  meetingTicketOptions,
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

function row(
  id: string,
  start: Date,
  end: Date,
  extra: Partial<MeetingBlockInput> = {},
): MeetingBlockInput {
  return { id, title: `Meeting ${id}`, issueKey: 'OPS-12', start, end, attended: true, ...extra };
}

function scheduled(
  id: string,
  title: string,
  start: string,
  end: string,
  repeat: ScheduledMeeting['repeat'],
  extra: Partial<ScheduledMeeting> = {},
): ScheduledMeeting {
  return {
    id,
    title,
    issueKey: 'OPS-12',
    start,
    end,
    repeat,
    startsOn: '2026-01-05',
    endsOn: '',
    ...extra,
  };
}

const standup = scheduled('standup', 'Daily stand-up', '09:30', '09:45', { kind: 'daily' });
const planning = scheduled(
  'planning',
  'Sprint planning',
  '14:00',
  '15:00',
  {
    kind: 'weekly',
    every: 2,
    days: [3],
  },
  { startsOn: '2026-10-21' },
);
const learn = scheduled('learn', 'Lunch & learn', '12:45', '13:45', {
  kind: 'monthly-nth',
  nth: 1,
  weekday: 3,
});
const review = scheduled(
  'review',
  'Design review: checkout',
  '11:00',
  '11:30',
  { kind: 'none' },
  {
    startsOn: '2026-11-05',
    issueKey: 'WEB-151',
  },
);

function days(
  draft = {},
  taken: { start: Date; end: Date }[] = [],
  meetings = [standup, planning, learn],
) {
  return buildMeetingDays(
    meetings,
    { ...freshDraft('2026-11-02'), oneOffMeetings: [review], ...draft },
    SETTINGS,
    WEEK,
    taken,
  );
}

describe('buildMeetingDays', () => {
  it('groups the week by day in start order, with headings and counts', () => {
    const result = days();
    expect(result.map((day) => [day.date, day.heading, day.count])).toEqual([
      ['2026-11-02', 'Monday 2', '1 meeting'],
      ['2026-11-03', 'Tuesday 3', '1 meeting'],
      ['2026-11-04', 'Wednesday 4', '3 meetings'],
      ['2026-11-05', 'Thursday 5', '2 meetings'],
      ['2026-11-06', 'Friday 6', '1 meeting'],
    ]);
    expect(result[2].rows.map((r) => [r.title, r.time, r.summary])).toEqual([
      ['Daily stand-up', '09:30–09:45', 'Every working day'],
      ['Lunch & learn', '12:45–13:45', '1st Wednesday monthly'],
      ['Sprint planning', '14:00–15:00', 'Every 2 weeks'],
    ]);
    expect(result[3].rows[1]).toMatchObject({
      occurrenceId: 'review:2026-11-05',
      meetingId: 'review',
      recurring: false,
      issueKey: 'WEB-151',
      summary: 'This week only',
      label: 'Went to Design review: checkout, Thu 11:00–11:30',
    });
  });

  it('ticks every occurrence unless unticked this week', () => {
    const result = days({ untickedMeetings: ['learn:2026-11-04', 'standup:2026-11-09'] });
    const wednesday = result[2].rows.map((r) => [r.occurrenceId, r.attended]);
    expect(wednesday).toEqual([
      ['standup:2026-11-04', true],
      ['learn:2026-11-04', false],
      ['planning:2026-11-04', true],
    ]);
  });

  it('notes meetings during lunch and outside working hours', () => {
    const late = scheduled('late', 'Late call', '17:30', '18:30', {
      kind: 'weekly',
      every: 1,
      days: [3, 6],
    });
    const result = days({}, [], [learn, late]);
    const notes = Object.fromEntries(
      result.flatMap((day) => day.rows).map((r) => [r.occurrenceId, r.notes]),
    );
    expect(notes).toEqual({
      'learn:2026-11-04': ['during lunch'],
      'late:2026-11-04': ['outside your working hours'],
      'late:2026-11-07': ['outside your working hours'],
      'review:2026-11-05': [],
    });
  });

  it('shows an occurrence fully under an existing worklog as already logged', () => {
    const result = days({}, [{ start: at(3, 9), end: at(3, 10) }]);
    expect(result[1].rows[0]).toMatchObject({
      occurrenceId: 'standup:2026-11-03',
      attended: true,
      alreadyLogged: true,
    });
    expect(result[0].rows[0].alreadyLogged).toBe(false);
  });

  it('shows the time a meeting was moved to this week', () => {
    const result = days({
      overrides: {
        'meeting:planning:2026-11-04:0': {
          start: at(4, 15).toISOString(),
          end: at(4, 16).toISOString(),
        },
      },
    });
    expect(result[2].rows[2]).toMatchObject({
      occurrenceId: 'planning:2026-11-04',
      time: '15:00–16:00',
      notes: ['moved this week'],
      label: 'Went to Sprint planning, Wed 15:00–16:00',
    });
  });

  it('puts the longer of two meetings that start together first, then by title', () => {
    const a = scheduled('a', 'Beta', '10:00', '10:30', { kind: 'daily' });
    const b = scheduled('b', 'Alpha', '10:00', '10:30', { kind: 'daily' });
    const c = scheduled('c', 'Zulu', '10:00', '11:00', { kind: 'daily' });
    const monday = days({ oneOffMeetings: [] }, [], [a, b, c])[0];
    expect(monday.rows.map((r) => r.title)).toEqual(['Zulu', 'Alpha', 'Beta']);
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
        occurrenceId: 'a',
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
    expect(result.blocks.map((b) => [b.occurrenceId, `${hhmm(b.start)}–${hhmm(b.end)}`])).toEqual([
      ['earlier', '09:30–10:30'],
      ['later', '10:30–11:00'],
    ]);
  });

  it('gives the time to the longer of two meetings that start together, then the title', () => {
    const result = buildMeetingBlocks(
      [row('short', at(4, 10), at(4, 10, 30)), row('long', at(4, 10), at(4, 11))],
      [],
    );
    expect(result.blocks.map((b) => b.occurrenceId)).toEqual(['long']);
    expect([...result.alreadyLogged]).toEqual(['short']);

    const tie = buildMeetingBlocks(
      [
        row('b', at(4, 10), at(4, 11), { title: 'Retro' }),
        row('a', at(4, 10), at(4, 11), { title: 'Planning' }),
      ],
      [],
    );
    expect(tie.blocks.map((b) => b.comment)).toEqual(['Planning']);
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

describe('meetingFormTickets', () => {
  it("offers your meetings' tickets, the general ticket and the week's worklogs, once each", () => {
    expect(
      meetingFormTickets(
        [standup, { ...review, issueKey: 'TRAIN-3' }, planning],
        'GEN-1',
        ['WEB-142', 'OPS-12'],
        new Map([
          ['OPS-12', 'Team ceremonies'],
          ['WEB-142', null],
        ]),
      ),
    ).toEqual([
      { key: 'OPS-12', summary: 'Team ceremonies' },
      { key: 'TRAIN-3', summary: '' },
      { key: 'GEN-1', summary: '' },
      { key: 'WEB-142', summary: '' },
    ]);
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
