import type { SentMessage, UserSettings } from '../models/domain';
import type { Interval } from '../services/schedule-time';
import { buildBursts, burstBlocks, burstRows, burstStepRows } from './bursts';

const WEEK = new Date(2026, 10, 2); // Monday 2 Nov 2026
const SETTINGS: Pick<UserSettings, 'startTime' | 'hoursPerDay' | 'lunchMinutes' | 'workDays'> = {
  startTime: '09:00',
  hoursPerDay: 7.5,
  lunchMinutes: 60,
  workDays: [1, 2, 3, 4, 5],
};
// Lunch is 12:45–13:45; the day ends at 17:30.

const at = (day: number, h: number, m = 0) => new Date(2026, 10, day, h, m);
const hhmm = (d: Date) =>
  `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
const times = (intervals: Interval[]) => intervals.map((i) => `${hhmm(i.start)}–${hhmm(i.end)}`);

let nextId = 1;
function msg(time: Date, chatId = 'chat-1', issueKeys: string[] = []): SentMessage {
  return { id: String(nextId++), chatId, at: time, issueKeys };
}

const VALID = new Set(['WEB-142']);
const isValid = (key: string) => VALID.has(key);

function bursts(messages: SentMessage[], taken: Interval[] = []) {
  return buildBursts(messages, isValid, taken, SETTINGS, WEEK);
}

describe('buildBursts', () => {
  beforeEach(() => (nextId = 1));

  it('keeps messages 20 minutes apart in one burst', () => {
    const result = bursts([msg(at(5, 10, 0)), msg(at(5, 10, 20))]);
    expect(result).toHaveLength(1);
    expect(times(result[0].span)).toEqual(['09:45–10:30']);
  });

  it('starts a new burst after a gap of 21 minutes', () => {
    const result = bursts([msg(at(5, 10, 0)), msg(at(5, 10, 21))]);
    expect(result.map((b) => times(b.span))).toEqual([['09:45–10:15'], ['10:15–10:30']]);
  });

  it('pads by 5 minutes and widens to quarter hours', () => {
    const result = bursts([msg(at(5, 14, 2)), msg(at(5, 14, 11))]);
    // 13:57–14:16 → 13:45–14:30
    expect(times(result[0].span)).toEqual(['13:45–14:30']);
    expect(result[0].title).toBe('Thu 13:45–14:30');
    expect(result[0].label).toBe('Thursday chat, 13:45–14:30');
    expect(times(result[0].pieces)).toEqual(['13:45–14:30']);
  });

  it('names the burst after its first message and counts messages and chats', () => {
    const result = bursts([
      msg(at(5, 14, 0), 'a'),
      msg(at(5, 14, 1), 'b'),
      msg(at(5, 14, 2), 'b'),
      msg(at(5, 14, 3), 'c'),
    ]);
    expect(result[0].id).toBe('b-1');
    expect(result[0].counts).toBe('4 messages in 3 chats');
    expect(result[0].date).toBe('2026-11-05');
    expect(bursts([msg(at(5, 14, 0))])[0].counts).toBe('1 message in 1 chat');
  });

  it('clips to working hours, leaving lunch out', () => {
    // 12:30–14:00 widened; lunch 12:45–13:45.
    const result = bursts(
      [40, 55, 70, 85, 100, 110].map((m) => msg(at(5, 12, m))), // 12:40 to 13:50
    );
    expect(times(result[0].span)).toEqual(['12:30–12:45', '13:45–14:00']);
    expect(result[0].title).toBe('Thu 12:30–14:00');
  });

  it('clips to the start and end of the day', () => {
    expect(times(bursts([msg(at(5, 8, 58))])[0].span)).toEqual(['09:00–09:15']);
    expect(times(bursts([msg(at(5, 17, 28))])[0].span)).toEqual(['17:15–17:30']);
  });

  it('drops a burst outside working hours, or on a day off', () => {
    expect(bursts([msg(at(5, 19, 0))])).toEqual([]);
    expect(bursts([msg(at(5, 13, 15))])).toEqual([]); // lunch
    expect(bursts([msg(at(7, 10, 0))])).toEqual([]); // Saturday
  });

  it('trims around a meeting', () => {
    const meeting = { start: at(5, 14, 0), end: at(5, 14, 30) };
    const result = bursts(
      [msg(at(5, 13, 50)), msg(at(5, 14, 5)), msg(at(5, 14, 20)), msg(at(5, 14, 40))],
      [meeting],
    );
    expect(times(result[0].span)).toEqual(['13:45–14:45']);
    expect(times(result[0].pieces)).toEqual(['13:45–14:00', '14:30–14:45']);
    expect(result[0].overlapsLogged).toBe(false);
  });

  it('keeps only quarter hours around time taken off the grid', () => {
    const worklog = { start: at(5, 10, 0), end: at(5, 10, 20) };
    const result = bursts([msg(at(5, 10, 10)), msg(at(5, 10, 25)), msg(at(5, 10, 40))], [worklog]);
    // 10:00–10:45, less 10:00–10:20 → 10:30–10:45
    expect(times(result[0].pieces)).toEqual(['10:30–10:45']);
  });

  it('marks a burst with less than 15 minutes left as overlapping logged work', () => {
    const worklog = { start: at(5, 9, 45), end: at(5, 10, 30) };
    const result = bursts([msg(at(5, 10, 0)), msg(at(5, 10, 15))], [worklog]);
    expect(times(result[0].span)).toEqual(['09:45–10:30']);
    expect(result[0].pieces).toEqual([]);
    expect(result[0].overlapsLogged).toBe(true);
  });

  it('leaves out messages naming a valid ticket, but not ones naming an unknown key', () => {
    const result = bursts([
      msg(at(5, 10, 0), 'a', ['WEB-142']),
      msg(at(5, 11, 0), 'a', ['NOPE-1']),
      msg(at(5, 11, 5), 'a', ['NOPE-1', 'WEB-142']),
    ]);
    expect(result.map((b) => b.title)).toEqual(['Thu 10:45–11:15']);
    expect(result[0].counts).toBe('1 message in 1 chat');
  });

  it('leaves out messages outside the week', () => {
    expect(bursts([msg(at(1, 10, 0)), msg(at(9, 10, 0))])).toEqual([]);
  });
});

describe('burstRows', () => {
  beforeEach(() => (nextId = 1));

  const free = () => bursts([msg(at(5, 14, 0))])[0];
  const taken = () => bursts([msg(at(3, 10, 0))], [{ start: at(3, 9, 0), end: at(3, 11, 0) }])[0];

  it('is unticked by default, on the general work ticket', () => {
    const [row] = burstRows([free()], {}, 'GEN-1');
    expect(row.ticked).toBe(false);
    expect(row.issueKey).toBe('GEN-1');
    expect(row.meta).toBe('1 message in 1 chat, no ticket mentioned');
  });

  it('uses the ticket it is given as the default, and your answer over it', () => {
    const burst = free();
    expect(burstRows([burst], {}, 'CHAT-1')[0].issueKey).toBe('CHAT-1');
    const answers = { [burst.id]: { include: false, issueKey: 'OPS-12' } };
    expect(burstRows([burst], answers, 'CHAT-1')[0].issueKey).toBe('OPS-12');
  });

  it('takes your answer', () => {
    const [row] = burstRows([free()], { 'b-1': { include: true, issueKey: 'OPS-12' } }, 'GEN-1');
    expect(row.ticked).toBe(true);
    expect(row.issueKey).toBe('OPS-12');
  });

  it('is never ticked when it overlaps logged work', () => {
    const burst = taken();
    const [row] = burstRows([burst], { [burst.id]: { include: true, issueKey: 'GEN-1' } }, 'GEN-1');
    expect(row.ticked).toBe(false);
    expect(row.meta).toBe('1 message in 1 chat · overlaps logged work');
  });
});

describe('burstStepRows', () => {
  beforeEach(() => (nextId = 1));

  it('wants a valid ticket for a ticked burst only', () => {
    const all = bursts([msg(at(5, 10, 0)), msg(at(5, 14, 0)), msg(at(5, 16, 0))]);
    const rows = burstRows(
      all,
      {
        'b-1': { include: true, issueKey: '' },
        'b-2': { include: true, issueKey: 'NOPE-1' },
        'b-3': { include: false, issueKey: '' },
      },
      'GEN-1',
    );
    const step = burstStepRows(rows, (key) => (key === '' ? 'empty' : 'unknown'));
    expect(step.map((r) => r.error)).toEqual([
      'Choose a ticket, or untick the chat.',
      'No such ticket in Jira',
      null,
    ]);
  });
});

describe('burstBlocks', () => {
  beforeEach(() => (nextId = 1));

  it('makes general work of the ticked bursts, one block per piece, with "Teams chats"', () => {
    const meeting = { start: at(5, 14, 0), end: at(5, 14, 30) };
    const all = bursts(
      [msg(at(5, 13, 50)), msg(at(5, 14, 5)), msg(at(5, 14, 20)), msg(at(5, 14, 40))].concat(
        msg(at(5, 16, 0)),
      ),
      [meeting],
    );
    const rows = burstRows(all, { 'b-1': { include: true, issueKey: 'GEN-1' } }, 'GEN-1');
    const blocks = burstBlocks(rows);
    expect(blocks.map((b) => b.id)).toEqual(['teams:b-1:0', 'teams:b-1:45']);
    expect(times(blocks)).toEqual(['13:45–14:00', '14:30–14:45']);
    expect(blocks.every((b) => b.comment === 'Teams chats' && b.issueKey === 'GEN-1')).toBe(true);
  });
});

describe('bursts next to each other', () => {
  beforeEach(() => (nextId = 1));

  it('leaves the shared quarter hour with the earlier burst', () => {
    const [first, second] = bursts([msg(at(5, 9, 56)), msg(at(5, 10, 17))]);
    expect(times(first.pieces)).toEqual(['09:45–10:15']);
    expect(times(second.span)).toEqual(['10:00–10:30']);
    expect(times(second.pieces)).toEqual(['10:15–10:30']);
  });

  it('disables a burst left with less than 15 minutes', () => {
    // 10:11 runs to 10:30; 10:32 is 10:15–10:45, of which only 10:30–10:45 is its own.
    const [, second] = bursts(
      [msg(at(5, 10, 11)), msg(at(5, 10, 32))],
      [{ start: at(5, 10, 30), end: at(5, 10, 45) }],
    );
    expect(second.pieces).toEqual([]);
    expect(second.overlapsLogged).toBe(true);
  });
});

describe('moved and trimmed burst pieces', () => {
  beforeEach(() => (nextId = 1));

  const yes = { 'b-1': { include: true, issueKey: 'GEN-1' } };
  const range = (a: Date, b: Date) => ({ start: a.toISOString(), end: b.toISOString() });
  const onThu = (from: [number, number], to: [number, number]): Interval => ({
    start: at(5, ...from),
    end: at(5, ...to),
  });
  const blocksOf = (rows: ReturnType<typeof burstRows>) =>
    burstBlocks(rows).map((b) => [b.id, `${hhmm(b.start)}–${hhmm(b.end)}`]);

  it('keeps a moved piece when other work fills the slot it left', () => {
    const rows = burstRows(bursts([msg(at(5, 14, 2)), msg(at(5, 14, 11))]), yes, 'GEN-1', {
      overrides: { 'teams:b-1:0': range(at(5, 15), at(5, 15, 45)) },
      taken: [],
      otherWork: [onThu([13, 45], [14, 30])],
    });
    expect(rows[0].ticked).toBe(true);
    expect(rows[0].overlapsLogged).toBe(false);
    expect(blocksOf(rows)).toEqual([['teams:b-1:0', '15:00–15:45']]);
  });

  it('does not renumber pieces when other work splits or removes an earlier one', () => {
    const all = bursts(
      [msg(at(5, 13, 50)), msg(at(5, 14, 5)), msg(at(5, 14, 20)), msg(at(5, 14, 40))],
      [onThu([14, 0], [14, 30])],
    );
    const placed = burstRows(all, yes, 'GEN-1', {
      overrides: { 'teams:b-1:45': range(at(5, 16), at(5, 16, 15)) },
      taken: [],
      otherWork: [onThu([13, 45], [14, 0])],
    });
    expect(blocksOf(placed)).toEqual([['teams:b-1:45', '16:00–16:15']]);
  });

  it('trims a moved piece around other work and earlier layers, keeping stable part ids', () => {
    const rows = burstRows(bursts([msg(at(5, 14, 2)), msg(at(5, 14, 11))]), yes, 'GEN-1', {
      overrides: { 'teams:b-1:0': range(at(5, 15), at(5, 16)) },
      taken: [onThu([15, 15], [15, 30])],
      otherWork: [onThu([15, 45], [16, 0])],
    });
    expect(blocksOf(rows)).toEqual([
      ['teams:b-1:0', '15:00–15:15'],
      ['teams:b-1:0~30', '15:30–15:45'],
    ]);
  });

  it('drops a moved piece with nothing left, and disables the burst', () => {
    const rows = burstRows(bursts([msg(at(5, 14, 2)), msg(at(5, 14, 11))]), yes, 'GEN-1', {
      overrides: { 'teams:b-1:0': range(at(5, 15), at(5, 15, 30)) },
      taken: [],
      otherWork: [onThu([15, 0], [15, 30])],
    });
    expect(blocksOf(rows)).toEqual([]);
    expect(rows[0].ticked).toBe(false);
  });

  it('keeps a piece that has not moved clear of one that has', () => {
    const both = {
      'b-1': { include: true, issueKey: 'GEN-1' },
      'b-2': { include: true, issueKey: 'GEN-1' },
    };
    const rows = burstRows(bursts([msg(at(5, 14, 2)), msg(at(5, 14, 40))]), both, 'GEN-1', {
      overrides: { 'teams:b-2:0': range(at(5, 14), at(5, 14, 15)) },
      taken: [],
      otherWork: [],
    });
    expect(blocksOf(rows)).toEqual([
      ['teams:b-1:0', '13:45–14:00'],
      ['teams:b-2:0', '14:00–14:15'],
    ]);
  });

  it('does not bring a moved piece back when a meeting later covers the start of its slot', () => {
    // 13:45–14:30 moved, then a meeting takes 13:45–14:00: what is left of the slot stays empty.
    const rows = burstRows(
      bursts([msg(at(5, 14, 2)), msg(at(5, 14, 11))], [onThu([13, 45], [14, 0])]),
      yes,
      'GEN-1',
      { overrides: { 'teams:b-1:0': range(at(5, 15), at(5, 15, 45)) }, taken: [], otherWork: [] },
    );
    expect(blocksOf(rows)).toEqual([['teams:b-1:0', '15:00–15:45']]);
  });

  it('keeps a later piece when the moved one is covered entirely', () => {
    const rows = burstRows(
      bursts(
        [msg(at(5, 13, 50)), msg(at(5, 14, 5)), msg(at(5, 14, 20)), msg(at(5, 14, 40))],
        [onThu([13, 45], [14, 0]), onThu([14, 0], [14, 30])],
      ),
      yes,
      'GEN-1',
      { overrides: { 'teams:b-1:0': range(at(5, 15), at(5, 15, 15)) }, taken: [], otherWork: [] },
    );
    expect(blocksOf(rows)).toEqual([
      ['teams:b-1:45', '14:30–14:45'],
      ['teams:b-1:0', '15:00–15:15'],
    ]);
  });

  it('ignores an override from an old draft numbered by position', () => {
    const rows = burstRows(bursts([msg(at(5, 14, 2)), msg(at(5, 14, 11))]), yes, 'GEN-1', {
      overrides: { 'teams:b-1:1': range(at(5, 16), at(5, 16, 30)) },
      taken: [],
      otherWork: [],
    });
    expect(blocksOf(rows)).toEqual([['teams:b-1:0', '13:45–14:30']]);
  });
});

describe('burst pieces sharing time', () => {
  beforeEach(() => (nextId = 1));

  const yes = { 'b-1': { include: true, issueKey: 'GEN-1' } };
  const range = (a: Date, b: Date) => ({ start: a.toISOString(), end: b.toISOString() });
  const two = () => bursts([msg(at(5, 14, 2)), msg(at(5, 14, 11))]);

  it('trims a moved piece around another moved piece of the same burst', () => {
    const rows = burstRows(two(), yes, 'GEN-1', {
      overrides: {
        'teams:b-1:0': range(at(5, 15), at(5, 15, 30)),
        'teams:b-1:15': range(at(5, 15, 15), at(5, 15, 45)),
      },
      taken: [],
      otherWork: [],
    });
    expect(burstBlocks(rows).map((b) => [b.id, `${hhmm(b.start)}–${hhmm(b.end)}`])).toEqual([
      ['teams:b-1:0', '15:00–15:30'],
      ['teams:b-1:15', '15:30–15:45'],
    ]);
  });

  it('gives every piece its own id when a split part meets a moved part', () => {
    const rows = burstRows(two(), yes, 'GEN-1', {
      overrides: {
        'teams:b-1:0': range(at(5, 15), at(5, 16)),
        'teams:b-1:0~30': range(at(5, 16), at(5, 16, 15)),
      },
      taken: [{ start: at(5, 15, 15), end: at(5, 15, 30) }],
      otherWork: [],
    });
    const ids = burstBlocks(rows).map((b) => b.id);
    expect(ids).toHaveLength(3);
    expect(new Set(ids).size).toBe(3);
  });

  it('lets a later burst have the time an unticked earlier one would have kept', () => {
    const messages = [msg(at(5, 9, 56)), msg(at(5, 10, 17))];
    const included = (id: string) => id !== 'b-1';
    const [, second] = buildBursts(messages, isValid, [], SETTINGS, WEEK, included);
    expect(times(second.pieces)).toEqual(['10:00–10:30']);
  });
});
