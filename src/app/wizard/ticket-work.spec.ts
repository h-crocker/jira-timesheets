import { estimateTicketTime } from '../estimation/estimate';
import type { EstimatedBlock, Evidence } from '../estimation/types';
import type { PullRequestActivity } from '../services/github-integration.service';
import { overlaps } from '../services/schedule-time';
import {
  type CommentContext,
  type TicketWorkSources,
  buildEstimateInput,
  buildTicketCards,
  estimateItems,
  idleTickets,
  nextPinId,
  pinFromEstimate,
  pinnedItems,
  pullNameOf,
  teamsEvidence,
  testerKeys,
  ticketComment,
  ticketWorkSummary,
  unlinkedPullCards,
} from './ticket-work';

// Monday 15 June 2026, as in estimation.md's worked examples.
const WEEK = new Date(2026, 5, 15);
const at = (day: number, hour: number, minute = 0) => new Date(2026, 5, 15 + day, hour, minute);

const SETTINGS = {
  startTime: '09:00',
  hoursPerDay: 7.5,
  lunchMinutes: 60,
  workDays: [1, 2, 3, 4, 5],
  generalIssueKey: 'GEN-1',
};

function evidence(id: string, issueKey: string, when: Date, kind: Evidence['kind']): Evidence {
  return { id, issueKey, at: when, kind, label: `${kind} ${id}` };
}

const pull: PullRequestActivity = {
  repo: 'acme/infra',
  number: 40,
  title: 'Bump node image',
  body: '',
  branch: 'bump-node',
  url: 'https://github.example.com/acme/infra/pull/40',
  actions: [{ id: 'gh:acme/infra#40:commit:abc', kind: 'commit', at: at(0, 10), message: 'Bump' }],
};

function sources(changes: Partial<TicketWorkSources> = {}): TicketWorkSources {
  return {
    weekStart: WEEK,
    settings: SETTINGS,
    taken: [],
    pinned: [],
    cleared: [],
    jiraEvidence: [],
    githubEvidence: [],
    unlinkedPulls: [],
    prLinks: {},
    messages: [],
    isValidKey: (key) => key.startsWith('WEB-'),
    excludedIssueKeys: [],
    ...changes,
  };
}

describe('buildEstimateInput', () => {
  it('gives a linked pull request’s evidence to the linked ticket', () => {
    const input = buildEstimateInput(
      sources({ unlinkedPulls: [pull], prLinks: { 'acme/infra#40': 'OPS-3' } }),
    );
    expect(input.evidence.map((e) => [e.id, e.issueKey])).toEqual([
      ['gh:acme/infra#40:commit:abc', 'OPS-3'],
    ]);
  });

  it('gives an unlinked pull request’s evidence to the general ticket', () => {
    const input = buildEstimateInput(sources({ unlinkedPulls: [pull] }));
    expect(input.evidence.map((e) => e.issueKey)).toEqual(['GEN-1']);
  });

  it('skips an unlinked pull request when there is no general ticket', () => {
    const input = buildEstimateInput(
      sources({ unlinkedPulls: [pull], settings: { ...SETTINGS, generalIssueKey: '' } }),
    );
    expect(input.evidence).toEqual([]);
  });

  it('passes the excluded tickets and settings through', () => {
    const input = buildEstimateInput(sources({ excludedIssueKeys: ['WEB-2'] }));
    expect(input.excludedIssueKeys).toEqual(['WEB-2']);
    expect(input.settings).toEqual(SETTINGS);
    expect(input.weekStart).toBe(WEEK);
  });

  it('adds Teams messages only for valid keys, on the first valid key', () => {
    const input = buildEstimateInput(
      sources({
        messages: [
          { id: 'm1', chatId: 'c', at: at(0, 10), issueKeys: ['NOPE-1', 'WEB-2', 'WEB-3'] },
          { id: 'm2', chatId: 'c', at: at(0, 11), issueKeys: ['NOPE-1'] },
          { id: 'm3', chatId: 'c', at: at(0, 12), issueKeys: [] },
        ],
      }),
    );
    expect(input.evidence).toEqual([
      {
        id: 'teams:m1',
        issueKey: 'WEB-2',
        at: at(0, 10),
        kind: 'teams-message',
        label: 'Teams message',
      },
    ]);
  });

  it('fixes the earlier layers, pinned blocks and cleared time', () => {
    const input = buildEstimateInput(
      sources({
        taken: [{ start: at(0, 9), end: at(0, 10) }],
        pinned: [
          {
            id: 'p1',
            issueKey: 'WEB-1',
            start: at(1, 9).toISOString(),
            end: at(1, 10).toISOString(),
            kind: 'ticket',
            comment: 'Development',
          },
        ],
        cleared: [{ start: at(2, 9).toISOString(), end: at(2, 10).toISOString() }],
      }),
    );
    expect(input.fixed).toEqual([
      { start: at(0, 9), end: at(0, 10) },
      { start: at(1, 9), end: at(1, 10) },
      { start: at(2, 9), end: at(2, 10) },
    ]);
  });

  it('keeps Jira and GitHub evidence', () => {
    const jira = evidence('j1', 'WEB-1', at(0, 9, 40), 'jira-comment');
    const gh = evidence('gh:acme/web#1:commit:a', 'WEB-1', at(0, 11), 'commit');
    const input = buildEstimateInput(sources({ jiraEvidence: [jira], githubEvidence: [gh] }));
    expect(input.evidence).toEqual([jira, gh]);
  });
});

describe('teamsEvidence', () => {
  it('makes none for messages without a valid key', () => {
    expect(
      teamsEvidence([{ id: 'm', chatId: 'c', at: at(0, 9), issueKeys: ['X-1'] }], () => false),
    ).toEqual([]);
  });
});

describe('editing around the estimate', () => {
  const commit = evidence('gh:acme/web#1:commit:a', 'WEB-1', at(0, 11), 'commit');
  const onlyMonday = [1, 2, 3, 4].map((day) => ({ start: at(day, 9), end: at(day, 17, 30) }));

  it('re-estimates around a dragged block, never overlapping it', () => {
    const before = estimateTicketTime(
      buildEstimateInput(sources({ githubEvidence: [commit], taken: onlyMonday })),
    );
    const [item] = estimateItems(before, context([commit]));
    const pinned = pinFromEstimate(item, { start: at(0, 14), end: at(0, 15) }, 'p1');
    const after = estimateTicketTime(
      buildEstimateInput(
        sources({ githubEvidence: [commit], taken: onlyMonday, pinned: [pinned] }),
      ),
    );
    const pinnedBlock = { start: at(0, 14), end: at(0, 15) };
    expect(after.some((block) => overlaps(block, pinnedBlock))).toBe(false);
    expect(after.length).toBeGreaterThan(0);
  });

  it('leaves deleted (cleared) time empty', () => {
    const cleared = [{ start: at(0, 9).toISOString(), end: at(0, 12, 45).toISOString() }];
    const blocks = estimateTicketTime(
      buildEstimateInput(sources({ githubEvidence: [commit], taken: onlyMonday, cleared })),
    );
    expect(blocks.every((block) => block.start >= at(0, 13, 45))).toBe(true);
  });
});

function context(all: Evidence[], changes: Partial<CommentContext> = {}): CommentContext {
  return {
    weekStart: WEEK,
    evidence: all,
    testers: testerKeys(all),
    pullTitles: new Map([
      ['acme/web#1', 'Card list'],
      ['acme/web#2', 'Saved cards'],
      ['acme/api#88', 'Rate limit headers'],
    ]),
    ...changes,
  };
}

function block(
  issueKey: string,
  start: Date,
  end: Date,
  confidence: EstimatedBlock['confidence'],
  evidenceIds: string[] = [],
): EstimatedBlock {
  return { issueKey, start, end, confidence, evidenceIds };
}

describe('estimateItems', () => {
  const review = evidence('gh:acme/api#88:review:1', 'API-90', at(0, 10), 'review');
  const commit = evidence('gh:acme/web#1:commit:a', 'WEB-1', at(0, 11), 'commit');

  it('makes review, no-evidence and ticket items with their comments (D24)', () => {
    const items = estimateItems(
      [
        block('API-90', at(0, 9, 30), at(0, 10), 'evidence', [review.id]),
        block('WEB-1', at(0, 10), at(0, 11), 'evidence', [commit.id]),
        block('WEB-1', at(0, 11), at(0, 12), 'estimated'),
        block('GEN-1', at(0, 12), at(0, 12, 45), 'none'),
      ],
      context([review, commit]),
    );
    expect(items.map((item) => [item.kind, item.title, item.estimated])).toEqual([
      ['review', 'Review: acme/api#88 Rate limit headers', false],
      ['ticket', 'Card list', false],
      ['ticket', 'Card list', true],
      ['none', 'General work', false],
    ]);
    expect(items[0].id).toBe(`est:API-90:${at(0, 9, 30).toISOString()}`);
    expect(items.every((item) => item.editable && item.state === 'new')).toBe(true);
  });

  it('makes a block with a review and other evidence ticket work', () => {
    const [item] = estimateItems(
      [block('API-90', at(0, 9), at(0, 10), 'evidence', [review.id, 'jira:API-90:comment:1'])],
      context([review, evidence('jira:API-90:comment:1', 'API-90', at(0, 9), 'jira-comment')]),
    );
    expect(item.kind).toBe('ticket');
  });
});

describe('ticketComment', () => {
  it('is "Testing" on a ticket you test', () => {
    const done = {
      ...evidence('jira:APP-9:transition:1:0', 'APP-9', at(0, 11), 'jira-transition'),
      transition: { toStatusName: 'Done', toStatusCategory: 'done' as const, asTester: true },
    };
    expect(ticketComment('APP-9', context([done]))).toBe('Testing');
  });

  it('joins the titles of the week’s pull requests, else says "Development"', () => {
    const all = [
      evidence('gh:acme/web#2:commit:b', 'WEB-1', at(1, 11), 'commit'),
      evidence('gh:acme/web#1:commit:a', 'WEB-1', at(0, 11), 'commit'),
      evidence('gh:acme/web#1:push:c', 'WEB-1', at(0, 12), 'push'),
      evidence('gh:acme/web#9:commit:z', 'WEB-1', at(-3, 12), 'commit'),
    ];
    expect(ticketComment('WEB-1', context(all))).toBe('Card list; Saved cards');
    expect(ticketComment('WEB-7', context(all))).toBe('Development');
  });
});

describe('pinned blocks', () => {
  it('pins a dragged estimate with its ticket, kind and comment', () => {
    const [ticket, none] = estimateItems(
      [
        block('WEB-1', at(0, 9), at(0, 10), 'estimated'),
        block('GEN-1', at(0, 10), at(0, 11), 'none'),
      ],
      context([]),
    );
    const range = { start: at(1, 9), end: at(1, 10) };
    expect(pinFromEstimate(ticket, range, 'p1')).toEqual({
      id: 'p1',
      issueKey: 'WEB-1',
      start: at(1, 9).toISOString(),
      end: at(1, 10).toISOString(),
      kind: 'ticket',
      comment: 'Development',
    });
    expect(pinFromEstimate(none, range, 'p2')).toMatchObject({
      issueKey: 'GEN-1',
      kind: 'general',
      comment: 'General work',
    });
  });

  it('shows pinned blocks as editable items and numbers new ones', () => {
    const pinned = [
      {
        id: 'p2',
        issueKey: 'WEB-1',
        start: at(0, 9).toISOString(),
        end: at(0, 10).toISOString(),
        kind: 'review' as const,
        comment: 'Review: acme/web#1',
      },
    ];
    expect(pinnedItems(pinned)).toEqual([
      {
        id: 'pin:p2',
        issueKey: 'WEB-1',
        title: 'Review: acme/web#1',
        start: at(0, 9),
        end: at(0, 10),
        kind: 'review',
        state: 'new',
        editable: true,
      },
    ]);
    expect(nextPinId([])).toBe('p1');
    expect(nextPinId(pinned)).toBe('p3');
  });

  it('reads the pull request from a GitHub evidence id', () => {
    expect(pullNameOf('gh:acme/web#212:commit:abc')).toBe('acme/web#212');
    expect(pullNameOf('jira:WEB-1:comment:1')).toBeNull();
  });
});

describe('buildTicketCards', () => {
  const base = {
    weekStart: WEEK,
    worklogs: [],
    summaries: new Map([['WEB-1', 'Saved cards list']]),
    testers: new Set<string>(),
    excludedIssueKeys: [],
  };

  it('sorts by minutes this week and adds up each day', () => {
    const cards = buildTicketCards({
      ...base,
      evidence: [
        evidence('a', 'WEB-1', at(0, 9), 'commit'),
        evidence('b', 'WEB-2', at(0, 10), 'commit'),
      ],
      blocks: [
        { issueKey: 'WEB-2', start: at(0, 9), end: at(0, 10) },
        { issueKey: 'WEB-1', start: at(0, 10), end: at(0, 11, 45) },
        { issueKey: 'WEB-1', start: at(2, 9), end: at(2, 12) },
        { issueKey: 'WEB-1', start: at(2, 13, 45), end: at(2, 15, 45) },
      ],
    });
    expect(cards.map((card) => [card.key, card.total])).toEqual([
      ['WEB-1', '6h 45m'],
      ['WEB-2', '1h'],
    ]);
    expect(cards[0].days).toEqual([
      { day: 'Mon', time: '1h 45m' },
      { day: 'Wed', time: '5h' },
    ]);
    expect(cards[0].summary).toBe('Saved cards list');
  });

  it('makes a card for evidence in the week or blocks in the week only', () => {
    const cards = buildTicketCards({
      ...base,
      evidence: [
        evidence('a', 'WEB-1', at(-3, 16), 'commit'),
        evidence('b', 'WEB-2', at(-3, 16), 'commit'),
        evidence('c', 'WEB-3', at(4, 16), 'jira-comment'),
      ],
      blocks: [{ issueKey: 'WEB-1', start: at(0, 9), end: at(0, 9, 30) }],
    });
    expect(cards.map((card) => [card.key, card.total, card.evidence.length])).toEqual([
      ['WEB-1', '30m', 0],
      ['WEB-3', '–', 1],
    ]);
    // Last Friday's commit still explains Monday's time.
    expect(cards[0].why).toContain('commit a Fri 16:00');
  });

  it('names the role: Tester, Reviewer, else Developer', () => {
    const tester = {
      ...evidence('t', 'APP-9', at(0, 11), 'jira-transition'),
      transition: { toStatusName: 'Done', toStatusCategory: 'done' as const, asTester: true },
    };
    const all = [
      tester,
      evidence('r', 'API-90', at(0, 12), 'review'),
      evidence('rc', 'API-90', at(0, 12, 5), 'pr-comment'),
      evidence('d1', 'WEB-1', at(0, 13), 'review'),
      evidence('d2', 'WEB-1', at(0, 14), 'push'),
    ];
    const cards = buildTicketCards({
      ...base,
      evidence: all,
      blocks: [],
      testers: testerKeys(all),
    });
    expect(Object.fromEntries(cards.map((card) => [card.key, card.role]))).toEqual({
      'APP-9': 'Tester',
      'API-90': 'Reviewer',
      'WEB-1': 'Developer',
    });
  });

  it('lists the evidence in time order, 6 then the rest, with review starts', () => {
    const all = [
      ...[1, 2, 3, 4, 5, 6].map((n) => evidence(`c${n}`, 'WEB-1', at(0, 9 + n), 'push')),
      {
        ...evidence('gh:acme/web#1:review:9', 'WEB-1', at(1, 15), 'review'),
        startedAt: at(1, 14, 35),
      },
    ];
    const [card] = buildTicketCards({ ...base, evidence: all, blocks: [] });
    expect(card.evidence.map((line) => line.time)).toEqual([
      'Mon 10:00',
      'Mon 11:00',
      'Mon 12:00',
      'Mon 13:00',
      'Mon 14:00',
      'Mon 15:00',
    ]);
    expect(card.moreEvidence).toEqual([
      {
        id: 'gh:acme/web#1:review:9:started',
        icon: 'comment',
        time: 'Tue 14:35',
        label: 'First review comment on acme/web#1',
      },
      {
        id: 'gh:acme/web#1:review:9',
        icon: 'review',
        time: 'Tue 15:00',
        label: 'review gh:acme/web#1:review:9',
      },
    ]);
    expect(card.why).toBeNull();
  });

  it('explains the estimate with up to 4 anchors', () => {
    const all = [
      evidence('s', 'WEB-1', at(2, 9, 5), 'jira-transition'),
      evidence('c1', 'WEB-1', at(3, 10, 40), 'commit'),
      evidence('p', 'WEB-1', at(3, 12, 20), 'push'),
      evidence('c2', 'WEB-1', at(3, 15), 'commit'),
      evidence('c3', 'WEB-1', at(4, 9), 'commit'),
      evidence('o', 'WEB-1', at(4, 11, 30), 'pr-opened'),
    ];
    const [card] = buildTicketCards({ ...base, evidence: all, blocks: [] });
    expect(card.why).toBe(
      'Based on: jira-transition s Wed 09:05, commit c1 Thu 10:40, commit c2 Thu 15:00, ' +
        'commit c3 Fri 09:00. Free time goes to the ticket whose evidence is nearest; ' +
        'striped blocks had no evidence.',
    );
  });

  it('shows the time logged before and whether the ticket is included', () => {
    const [card] = buildTicketCards({
      ...base,
      evidence: [evidence('a', 'WEB-1', at(0, 9), 'commit')],
      blocks: [],
      worklogs: [
        {
          id: '1',
          issueKey: 'WEB-1',
          started: at(0, 9),
          timeSpentSeconds: 3 * 3600 + 45 * 60,
          generated: false,
        },
        { id: '2', issueKey: 'WEB-2', started: at(0, 9), timeSpentSeconds: 3600, generated: false },
      ],
      excludedIssueKeys: ['WEB-1'],
    });
    expect(card.loggedBefore).toBe('3h 45m');
    expect(card.included).toBe(false);
  });

  it('keeps a card for an unticked ticket with no evidence or blocks this week', () => {
    const cards = buildTicketCards({
      ...base,
      evidence: [evidence('a', 'WEB-9', at(-3, 9), 'commit')],
      blocks: [],
      excludedIssueKeys: ['WEB-9'],
    });
    expect(cards.map((card) => [card.key, card.included, card.total])).toEqual([
      ['WEB-9', false, '–'],
    ]);
  });
});

describe('pinned blocks and earlier layers (D13)', () => {
  const pin = {
    id: 'p1',
    issueKey: 'WEB-1',
    start: at(0, 14).toISOString(),
    end: at(0, 16).toISOString(),
    kind: 'ticket' as const,
    comment: 'Development',
  };

  it('leaves a pin alone when nothing earlier is there', () => {
    expect(pinnedItems([pin], [{ start: at(0, 9), end: at(0, 10) }]).map((i) => i.id)).toEqual([
      'pin:p1',
    ]);
  });

  it('trims a pin around earlier time, with stable ids for each part', () => {
    const items = pinnedItems([pin], [{ start: at(0, 14, 30), end: at(0, 15) }]);
    expect(items.map((i) => [i.id, i.start, i.end])).toEqual([
      ['pin:p1', at(0, 14), at(0, 14, 30)],
      ['pin:p1~60', at(0, 15), at(0, 16)],
    ]);
  });

  it('drops a pin with nothing left', () => {
    expect(pinnedItems([pin], [{ start: at(0, 13), end: at(0, 17) }])).toEqual([]);
  });
});

describe('ticketWorkSummary', () => {
  it('adds up the tickets with time and the no-evidence time', () => {
    const cards = buildTicketCards({
      weekStart: WEEK,
      evidence: [evidence('x', 'WEB-9', at(0, 9), 'push')],
      blocks: [
        { issueKey: 'WEB-1', start: at(0, 9), end: at(0, 17) },
        { issueKey: 'WEB-2', start: at(1, 9), end: at(1, 10, 30) },
      ],
      worklogs: [],
      summaries: new Map(),
      testers: new Set(),
      excludedIssueKeys: [],
    });
    expect(ticketWorkSummary(cards, 60)).toEqual({
      total: '9h 30m',
      text: 'on 2 tickets, filling the rest of your week.',
      noEvidence: '1h',
    });
    expect(ticketWorkSummary(cards.slice(1, 2), 0)).toEqual({
      total: '1h 30m',
      text: 'on 1 ticket, filling the rest of your week.',
      noEvidence: null,
    });
  });
});

describe('unlinkedPullCards and idleTickets', () => {
  it('lists unlinked pull requests with activity this week, with their link', () => {
    const old = { ...pull, number: 41, actions: [{ ...pull.actions[0], at: at(-3, 10) }] };
    expect(unlinkedPullCards([pull, old], { 'acme/infra#40': 'OPS-3' }, WEEK)).toEqual([
      { name: 'acme/infra#40', title: 'acme/infra#40 Bump node image', link: 'OPS-3' },
    ]);
  });

  it('lists tickets in progress that have no card', () => {
    expect(
      idleTickets(
        [
          { key: 'WEB-160', summary: 'Address autocomplete', since: new Date(2026, 9, 21) },
          { key: 'WEB-1', summary: 'Saved cards' },
          { key: 'WEB-2', summary: 'Other' },
        ],
        ['WEB-1'],
      ),
    ).toEqual([
      { key: 'WEB-160', meta: 'Address autocomplete · In Progress since 21 Oct' },
      { key: 'WEB-2', meta: 'Other · In Progress' },
    ]);
  });
});
