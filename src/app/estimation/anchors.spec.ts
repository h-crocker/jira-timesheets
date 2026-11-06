import { type Anchor, buildSpans, classifyEvidence } from './anchors';
import { buildTimeline } from './timeline';
import type { Evidence } from './types';

const WEEK_START = new Date(2026, 5, 15);
const SETTINGS = {
  startTime: '09:00',
  hoursPerDay: 7.5,
  lunchMinutes: 60,
  workDays: [1, 2, 3, 4, 5],
  generalIssueKey: 'GEN-1',
};
const MONDAY = 150; // index of Monday 09:00 on the timeline
const timeline = buildTimeline(WEEK_START, SETTINGS);

function at(hours: number, minutes = 0): Date {
  return new Date(2026, 5, 15, hours, minutes);
}

function item(kind: Evidence['kind'], when: Date, extra: Partial<Evidence> = {}): Evidence {
  return {
    id: `${kind}:${when.toISOString()}`,
    issueKey: 'WEB-1',
    at: when,
    kind,
    label: kind,
    ...extra,
  };
}

function moved(name: string, category: 'new' | 'indeterminate' | 'done', asTester = false) {
  return item('jira-transition', at(13), {
    transition: { toStatusName: name, toStatusCategory: category, asTester },
  });
}

function classOf(evidence: Evidence): { anchorClass: string; slot: number } | undefined {
  const [anchor] = classifyEvidence(timeline, [evidence], []).anchors;
  return anchor === undefined ? undefined : { anchorClass: anchor.anchorClass, slot: anchor.slot };
}

describe('classifyEvidence', () => {
  // 13:00 is in lunch: back is the 12:30 slot (MONDAY + 14), forward the 13:45 slot (MONDAY + 15).
  it('makes a commit a work anchor snapped back', () => {
    expect(classOf(item('commit', at(13)))).toEqual({ anchorClass: 'work', slot: MONDAY + 14 });
  });

  it('makes an opened pull request a finish anchor snapped back', () => {
    expect(classOf(item('pr-opened', at(13)))).toEqual({
      anchorClass: 'finish',
      slot: MONDAY + 14,
    });
  });

  it('makes a move to In Progress a start anchor snapped forward', () => {
    expect(classOf(moved('In Progress', 'indeterminate'))).toEqual({
      anchorClass: 'start',
      slot: MONDAY + 15,
    });
  });

  it('makes a move to a waiting In Progress status a finish anchor', () => {
    for (const name of ['In Review', 'Ready for QA', 'On hold', 'BLOCKED', 'Awaiting deploy']) {
      expect(classOf(moved(name, 'indeterminate'))).toEqual({
        anchorClass: 'finish',
        slot: MONDAY + 14,
      });
    }
  });

  it('makes moves to other categories and every move as Tester finish anchors', () => {
    expect(classOf(moved('Done', 'done'))?.anchorClass).toBe('finish');
    expect(classOf(moved('To Do', 'new'))?.anchorClass).toBe('finish');
    expect(classOf(moved('In Progress', 'indeterminate', true))?.anchorClass).toBe('finish');
    expect(classOf(item('jira-transition', at(13)))?.anchorClass).toBe('finish');
  });

  it('keeps reviews as review sessions', () => {
    const review = item('review', at(10));
    expect(classifyEvidence(timeline, [review], [])).toEqual({
      anchors: [],
      reviews: [review],
      touches: [],
    });
  });

  it('makes comments touch their slot and the slot before it', () => {
    for (const kind of ['jira-comment', 'pr-comment'] as const) {
      const comment = item(kind, at(11, 5));
      expect(classifyEvidence(timeline, [comment], []).touches).toEqual([
        { evidence: comment, slots: [MONDAY + 7, MONDAY + 8] },
      ]);
    }
  });

  it('makes pushes, merges and Teams messages touch their slot', () => {
    for (const kind of ['push', 'pr-merged', 'teams-message'] as const) {
      const touch = item(kind, at(13));
      expect(classifyEvidence(timeline, [touch], []).touches).toEqual([
        { evidence: touch, slots: [MONDAY + 14] },
      ]);
    }
  });

  it('ignores evidence for excluded tickets', () => {
    const result = classifyEvidence(
      timeline,
      [item('commit', at(10)), item('review', at(10)), item('push', at(10))],
      ['WEB-1'],
    );
    expect(result).toEqual({ anchors: [], reviews: [], touches: [] });
  });
});

describe('buildSpans', () => {
  function anchor(
    issueKey: string,
    anchorClass: Anchor['anchorClass'],
    slot: number,
    minutes = 0,
  ): Anchor {
    const when = new Date(2026, 5, 15, 9, minutes);
    return {
      evidence: {
        id: `${issueKey}:${slot}:${minutes}`,
        issueKey,
        at: when,
        kind: 'commit',
        label: '',
      },
      anchorClass,
      slot,
    };
  }

  const shape = (anchors: Anchor[]) =>
    buildSpans(anchors).map((span) => ({
      issueKey: span.issueKey,
      first: span.first,
      last: span.last,
      classes: span.anchors.map((a) => a.anchorClass),
    }));

  it('joins anchors into one span until a finish anchor closes it', () => {
    expect(
      shape([
        anchor('WEB-1', 'work', 9),
        anchor('WEB-1', 'start', 2),
        anchor('WEB-1', 'finish', 12),
      ]),
    ).toEqual([{ issueKey: 'WEB-1', first: 2, last: 12, classes: ['start', 'work', 'finish'] }]);
  });

  it('opens a new span after a finish anchor', () => {
    expect(
      shape([anchor('WEB-1', 'work', 3), anchor('WEB-1', 'finish', 5), anchor('WEB-1', 'work', 8)]),
    ).toEqual([
      { issueKey: 'WEB-1', first: 3, last: 5, classes: ['work', 'finish'] },
      { issueKey: 'WEB-1', first: 8, last: 8, classes: ['work'] },
    ]);
  });

  it('orders anchors in the same slot by time, then start before work before finish', () => {
    expect(
      shape([
        anchor('WEB-1', 'finish', 4, 5),
        anchor('WEB-1', 'work', 4, 5),
        anchor('WEB-1', 'start', 4, 10),
      ]),
    ).toEqual([
      { issueKey: 'WEB-1', first: 4, last: 4, classes: ['work', 'finish'] },
      { issueKey: 'WEB-1', first: 4, last: 4, classes: ['start'] },
    ]);
  });

  it('keeps each ticket in its own spans', () => {
    expect(shape([anchor('WEB-1', 'work', 3), anchor('WEB-2', 'work', 5)])).toEqual([
      { issueKey: 'WEB-1', first: 3, last: 3, classes: ['work'] },
      { issueKey: 'WEB-2', first: 5, last: 5, classes: ['work'] },
    ]);
  });
});
