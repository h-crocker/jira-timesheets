import type { Anchor, Span } from './anchors';
import { compareForSlot, cost, estimateTicketTime, reaches, winningAnchor } from './estimate';
import type { EstimateInput, EstimatedBlock, Evidence, TimeBlock } from './types';

// Monday 15 June 2026, 00:00 local time: the week every example fills.
const WEEK_START = new Date(2026, 5, 15);
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** A local time `dayOffset` days after the week's Monday (−3 is the previous Friday). */
function at(dayOffset: number, time: string): Date {
  const [hours = 0, minutes = 0] = time.split(':').map(Number);
  return new Date(2026, 5, 15 + dayOffset, hours, minutes);
}

function hhmm(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** `KEY Ddd HH:mm–HH:mm (confidence)`, plus ` [ids]` when asked, so failures are readable. */
function show(blocks: EstimatedBlock[], withIds = false): string[] {
  return blocks.map((block) => {
    const text =
      `${block.issueKey} ${DAY_NAMES[block.start.getDay()]} ` +
      `${hhmm(block.start)}–${hhmm(block.end)} (${block.confidence})`;
    return withIds ? `${text} [${block.evidenceIds.join(', ')}]` : text;
  });
}

function evidence(
  kind: Evidence['kind'],
  issueKey: string,
  when: Date,
  extra: Partial<Evidence> = {},
): Evidence {
  return {
    id: `${kind}:${issueKey}:${when.toISOString()}`,
    issueKey,
    at: when,
    kind,
    label: `${kind} ${issueKey}`,
    ...extra,
  };
}

const commit = (key: string, when: Date, id?: string) =>
  evidence('commit', key, when, id === undefined ? {} : { id });
const prOpened = (key: string, when: Date) => evidence('pr-opened', key, when);
const push = (key: string, when: Date, id?: string) =>
  evidence('push', key, when, id === undefined ? {} : { id });
const jiraComment = (key: string, when: Date, id?: string) =>
  evidence('jira-comment', key, when, id === undefined ? {} : { id });

function review(key: string, when: Date, startedAt?: Date, id?: string): Evidence {
  return evidence('review', key, when, {
    ...(startedAt === undefined ? {} : { startedAt }),
    ...(id === undefined ? {} : { id }),
  });
}

function transition(
  key: string,
  when: Date,
  toStatusName: string,
  toStatusCategory: 'new' | 'indeterminate' | 'done',
  asTester = false,
  id?: string,
): Evidence {
  return evidence('jira-transition', key, when, {
    transition: { toStatusName, toStatusCategory, asTester },
    ...(id === undefined ? {} : { id }),
  });
}

const inProgress = (key: string, when: Date, id?: string) =>
  transition(key, when, 'In Progress', 'indeterminate', false, id);

/** One block per day covering 09:00–17:30 on the given day offsets. */
function wholeDays(...dayOffsets: number[]): TimeBlock[] {
  return dayOffsets.map((day) => ({ start: at(day, '09:00'), end: at(day, '17:30') }));
}

const ONLY_MONDAY_FREE = wholeDays(1, 2, 3, 4);

function input(evidenceList: Evidence[], overrides: Partial<EstimateInput> = {}): EstimateInput {
  return {
    weekStart: WEEK_START,
    settings: {
      startTime: '09:00',
      hoursPerDay: 7.5,
      lunchMinutes: 60,
      workDays: [1, 2, 3, 4, 5],
      generalIssueKey: 'GEN-1',
    },
    evidence: evidenceList,
    fixed: ONLY_MONDAY_FREE,
    excludedIssueKeys: [],
    ...overrides,
  };
}

const EXAMPLE_1_EVIDENCE = [
  inProgress('WEB-1', at(0, '09:40')),
  commit('WEB-1', at(0, '11:10')),
  commit('WEB-1', at(0, '15:20')),
  prOpened('WEB-1', at(0, '16:05')),
];

const EXAMPLE_2_EVIDENCE = [
  commit('WEB-1', at(0, '10:10')),
  prOpened('WEB-1', at(0, '11:20')),
  inProgress('WEB-2', at(0, '15:05')),
  commit('WEB-2', at(0, '16:50')),
];

const EXAMPLE_4_EVIDENCE = [commit('WEB-1', at(0, '10:10')), commit('WEB-4', at(0, '12:10'))];

describe('estimateTicketTime: worked examples', () => {
  it('example 1: one ticket through the day', () => {
    expect(show(estimateTicketTime(input(EXAMPLE_1_EVIDENCE)))).toEqual([
      'WEB-1 Mon 09:00–12:45 (evidence)',
      'WEB-1 Mon 13:45–16:45 (evidence)',
      'GEN-1 Mon 16:45–17:30 (none)',
    ]);
  });

  it('example 2: picked up the next ticket before moving it to In Progress', () => {
    expect(show(estimateTicketTime(input(EXAMPLE_2_EVIDENCE)))).toEqual([
      'WEB-1 Mon 09:00–12:00 (evidence)',
      'WEB-2 Mon 12:00–12:45 (estimated)',
      'WEB-2 Mon 13:45–17:30 (evidence)',
    ]);
  });

  it('example 3: interruptions: a comment, a rebase push and a review', () => {
    const blocks = estimateTicketTime(
      input([
        inProgress('WEB-2', at(0, '09:05'), 'a'),
        commit('WEB-2', at(0, '11:40'), 'b'),
        commit('WEB-2', at(0, '16:20'), 'c'),
        jiraComment('WEB-3', at(0, '10:35'), 'd'),
        push('WEB-1', at(0, '14:10'), 'e'),
        review('API-7', at(0, '15:35'), at(0, '15:10'), 'f'),
      ]),
    );
    expect(show(blocks, true)).toEqual([
      'WEB-2 Mon 09:00–10:15 (evidence) [a]',
      'WEB-3 Mon 10:15–10:45 (evidence) [d]',
      'WEB-2 Mon 10:45–12:45 (evidence) [b]',
      'WEB-2 Mon 13:45–14:00 (estimated) []',
      'WEB-1 Mon 14:00–14:15 (evidence) [e]',
      'WEB-2 Mon 14:15–15:00 (estimated) []',
      'API-7 Mon 15:00–15:45 (evidence) [f]',
      'WEB-2 Mon 15:45–17:30 (evidence) [c]',
    ]);
  });

  it('example 4: splitting the gap between two tickets', () => {
    expect(show(estimateTicketTime(input(EXAMPLE_4_EVIDENCE)))).toEqual([
      'WEB-1 Mon 09:00–10:45 (evidence)',
      'WEB-4 Mon 10:45–12:45 (evidence)',
      'WEB-4 Mon 13:45–15:15 (estimated)',
      'GEN-1 Mon 15:15–17:30 (none)',
    ]);
  });

  it('example 5: Monday morning carries on from last Friday', () => {
    const blocks = estimateTicketTime(
      input([
        commit('WEB-5', at(-3, '16:40'), 'g'),
        inProgress('WEB-6', at(0, '11:00'), 'h'),
        commit('WEB-6', at(0, '15:00'), 'i'),
      ]),
    );
    expect(show(blocks, true)).toEqual([
      'WEB-5 Mon 09:00–09:30 (estimated) []',
      'WEB-6 Mon 09:30–12:45 (evidence) [h]',
      'WEB-6 Mon 13:45–17:15 (evidence) [i]',
      'GEN-1 Mon 17:15–17:30 (none) []',
    ]);
  });

  it('example 6: testing a ticket, around a meeting', () => {
    const blocks = estimateTicketTime(
      input(
        [
          jiraComment('APP-9', at(0, '11:05')),
          transition('APP-9', at(0, '11:20'), 'Done', 'done', true),
          commit('WEB-7', at(0, '15:30')),
        ],
        { fixed: [...ONLY_MONDAY_FREE, { start: at(0, '09:30'), end: at(0, '09:45') }] },
      ),
    );
    expect(show(blocks)).toEqual([
      'APP-9 Mon 09:00–09:30 (estimated)',
      'APP-9 Mon 09:45–12:00 (evidence)',
      'WEB-7 Mon 12:00–12:45 (estimated)',
      'WEB-7 Mon 13:45–17:30 (evidence)',
    ]);
  });

  it('example 7: in progress across days', () => {
    const blocks = estimateTicketTime(
      input([inProgress('WEB-8', at(0, '09:00')), commit('WEB-8', at(2, '16:00'))], {
        fixed: [...wholeDays(3, 4), { start: at(1, '10:00'), end: at(1, '11:00') }],
      }),
    );
    expect(show(blocks)).toEqual([
      'WEB-8 Mon 09:00–12:45 (evidence)',
      'WEB-8 Mon 13:45–17:30 (estimated)',
      'WEB-8 Tue 09:00–10:00 (estimated)',
      'WEB-8 Tue 11:00–12:45 (estimated)',
      'WEB-8 Tue 13:45–17:30 (estimated)',
      'WEB-8 Wed 09:00–12:45 (estimated)',
      'WEB-8 Wed 13:45–17:30 (evidence)',
    ]);
  });

  it('example 8: a weekend commit', () => {
    const blocks = estimateTicketTime(
      input([commit('WEB-12', at(5, '11:00'))], { fixed: wholeDays(0, 1, 2, 3) }),
    );
    expect(show(blocks)).toEqual([
      'GEN-1 Fri 09:00–12:15 (none)',
      'WEB-12 Fri 12:15–12:45 (estimated)',
      'WEB-12 Fri 13:45–17:30 (evidence)',
    ]);
  });

  it('example 9: excluding a ticket', () => {
    const blocks = estimateTicketTime(input(EXAMPLE_2_EVIDENCE, { excludedIssueKeys: ['WEB-2'] }));
    expect(show(blocks)).toEqual([
      'WEB-1 Mon 09:00–12:00 (evidence)',
      'GEN-1 Mon 12:00–12:45 (none)',
      'GEN-1 Mon 13:45–17:30 (none)',
    ]);
  });

  it('example 10: reviews: default length and the 90-minute limit', () => {
    const blocks = estimateTicketTime(
      input([review('API-7', at(0, '10:35')), review('API-8', at(0, '15:10'), at(0, '13:00'))]),
    );
    expect(show(blocks)).toEqual([
      'GEN-1 Mon 09:00–10:00 (none)',
      'API-7 Mon 10:00–10:45 (evidence)',
      'GEN-1 Mon 10:45–12:45 (none)',
      'API-8 Mon 13:45–15:15 (evidence)',
      'GEN-1 Mon 15:15–17:30 (none)',
    ]);
  });

  it('example 11: nothing free', () => {
    const blocks = estimateTicketTime(
      input(EXAMPLE_1_EVIDENCE, { fixed: wholeDays(0, 1, 2, 3, 4) }),
    );
    expect(blocks).toEqual([]);
  });

  it('example 12: no general ticket', () => {
    const blocks = estimateTicketTime(
      input(EXAMPLE_4_EVIDENCE, {
        settings: { ...input([]).settings, generalIssueKey: '' },
      }),
    );
    expect(show(blocks)).toEqual([
      'WEB-1 Mon 09:00–10:45 (evidence)',
      'WEB-4 Mon 10:45–12:45 (evidence)',
      'WEB-4 Mon 13:45–15:15 (estimated)',
    ]);
  });
});

function anchorAt(issueKey: string, anchorClass: Anchor['anchorClass'], slot: number): Anchor {
  return {
    evidence: commit(issueKey, at(0, '09:00'), `${issueKey}:${anchorClass}:${slot}`),
    anchorClass,
    slot,
  };
}

function spanOf(...anchors: Anchor[]): Span {
  return {
    issueKey: anchors[0]?.evidence.issueKey ?? '',
    anchors,
    first: anchors[0]?.slot ?? 0,
    last: anchors[anchors.length - 1]?.slot ?? 0,
  };
}

describe('reaches', () => {
  const start = anchorAt('WEB-1', 'start', 10);
  const work = anchorAt('WEB-1', 'work', 20);
  const finish = anchorAt('WEB-1', 'finish', 30);
  const span = spanOf(start, work, finish);

  it('reaches every slot inside the span from every anchor', () => {
    for (const anchor of [start, work, finish]) {
      expect(reaches(span, anchor, 10)).toBe(true);
      expect(reaches(span, anchor, 25)).toBe(true);
      expect(reaches(span, anchor, 30)).toBe(true);
    }
  });

  it('reaches back from the first anchor up to its cap', () => {
    expect(reaches(span, start, 10 - 16)).toBe(true);
    expect(reaches(span, start, 10 - 17)).toBe(false);
  });

  it('reaches forward from the last anchor up to its cap', () => {
    expect(reaches(span, finish, 32)).toBe(true);
    expect(reaches(span, finish, 33)).toBe(false);
    const open = spanOf(anchorAt('WEB-2', 'start', 0));
    expect(reaches(open, open.anchors[0] as Anchor, 30)).toBe(true);
    expect(reaches(open, open.anchors[0] as Anchor, 31)).toBe(false);
  });

  it('never reaches outside the span from a middle anchor', () => {
    expect(reaches(span, work, 9)).toBe(false);
    expect(reaches(span, work, 31)).toBe(false);
    expect(reaches(span, start, 31)).toBe(false);
    expect(reaches(span, finish, 9)).toBe(false);
  });
});

describe('cost', () => {
  it('weighs slots before an anchor with BEFORE_WEIGHT and after it with AFTER_WEIGHT', () => {
    expect(cost(anchorAt('WEB-1', 'start', 10), 7)).toBe(6);
    expect(cost(anchorAt('WEB-1', 'start', 10), 13)).toBe(3);
    expect(cost(anchorAt('WEB-1', 'work', 10), 7)).toBe(3);
    expect(cost(anchorAt('WEB-1', 'work', 10), 13)).toBe(6);
    expect(cost(anchorAt('WEB-1', 'finish', 10), 7)).toBe(3);
    expect(cost(anchorAt('WEB-1', 'finish', 10), 13)).toBe(12);
    expect(cost(anchorAt('WEB-1', 'work', 10), 10)).toBe(0);
  });
});

describe('compareForSlot', () => {
  it('prefers the cheaper anchor', () => {
    expect(
      compareForSlot(anchorAt('WEB-2', 'work', 12), anchorAt('WEB-1', 'work', 4), 9),
    ).toBeLessThan(0);
  });

  it('breaks a cost tie for the anchor at or after the slot', () => {
    // Work 2 before (cost 4) against start 2 after (cost 4).
    const before = anchorAt('WEB-1', 'work', 0);
    const after = anchorAt('WEB-2', 'start', 4);
    expect(compareForSlot(after, before, 2)).toBeLessThan(0);
    expect(compareForSlot(before, after, 2)).toBeGreaterThan(0);
  });

  it('breaks a remaining tie by class: work, then finish, then start', () => {
    const work = anchorAt('WEB-3', 'work', 5);
    const finish = anchorAt('WEB-2', 'finish', 5);
    const start = anchorAt('WEB-1', 'start', 5);
    expect(compareForSlot(work, finish, 5)).toBeLessThan(0);
    expect(compareForSlot(finish, start, 5)).toBeLessThan(0);
  });

  it('breaks a remaining tie by issue key', () => {
    expect(
      compareForSlot(anchorAt('API-1', 'work', 5), anchorAt('WEB-1', 'work', 5), 5),
    ).toBeLessThan(0);
  });

  it('picks the winning anchor among spans, or none when nothing reaches', () => {
    const spans = [spanOf(anchorAt('WEB-1', 'work', 4)), spanOf(anchorAt('WEB-4', 'work', 12))];
    expect(winningAnchor(spans, 6)?.evidence.issueKey).toBe('WEB-1');
    expect(winningAnchor(spans, 7)?.evidence.issueKey).toBe('WEB-4');
    expect(winningAnchor(spans, 21)).toBeNull();
  });
});

describe('estimateTicketTime: blocks', () => {
  it('splits a ticket at lunch; only the part with its anchor has evidence', () => {
    const blocks = estimateTicketTime(input([commit('WEB-1', at(0, '12:40'), 'x')]));
    expect(show(blocks, true)).toEqual([
      'WEB-1 Mon 09:00–12:45 (evidence) [x]',
      'WEB-1 Mon 13:45–15:45 (estimated) []',
      'GEN-1 Mon 15:45–17:30 (none) []',
    ]);
  });

  it('lists the evidence landing in a block by time, and none that claimed nothing', () => {
    const blocks = estimateTicketTime(
      input([
        commit('WEB-1', at(0, '12:40'), 'x'),
        push('WEB-1', at(0, '10:10'), 'p'),
        push('WEB-2', at(0, '10:10'), 'q'),
      ]),
    );
    expect(show(blocks, true)).toEqual([
      'WEB-1 Mon 09:00–12:45 (evidence) [p, x]',
      'WEB-1 Mon 13:45–15:45 (estimated) []',
      'GEN-1 Mon 15:45–17:30 (none) []',
    ]);
  });

  it('marks a block estimated when its anchor sits in a fixed slot', () => {
    const blocks = estimateTicketTime(
      input([commit('WEB-1', at(0, '09:20'))], {
        fixed: [...ONLY_MONDAY_FREE, { start: at(0, '09:15'), end: at(0, '09:30') }],
      }),
    );
    expect(show(blocks)).toEqual([
      'WEB-1 Mon 09:00–09:15 (estimated)',
      'WEB-1 Mon 09:30–11:30 (estimated)',
      'GEN-1 Mon 11:30–12:45 (none)',
      'GEN-1 Mon 13:45–17:30 (none)',
    ]);
  });

  it('marks a claimed slot as evidence even without an anchor', () => {
    const blocks = estimateTicketTime(input([push('WEB-1', at(0, '09:05'))]));
    expect(show(blocks)).toEqual([
      'WEB-1 Mon 09:00–09:15 (evidence)',
      'GEN-1 Mon 09:15–12:45 (none)',
      'GEN-1 Mon 13:45–17:30 (none)',
    ]);
  });
});
