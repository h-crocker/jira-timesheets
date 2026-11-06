import type { ChangelogEntry, JiraComment, JiraStatus } from '../models/domain';
import { evidenceFromJira, type JiraEvidenceInput } from './evidence-from-jira';

const ME = 'account-me';
const OTHER = 'account-other';

const STATUSES = new Map<string, JiraStatus>([
  ['1', { name: 'To Do', category: 'new' }],
  ['3', { name: 'In Progress', category: 'indeterminate' }],
  ['4', { name: 'In Review', category: 'indeterminate' }],
  ['5', { name: 'In Test', category: 'indeterminate' }],
  ['6', { name: 'Done', category: 'done' }],
]);

// The timeline: Monday 8 June to Monday 29 June 2026, local time.
const FROM = new Date(2026, 5, 8);
const TO = new Date(2026, 5, 29);

function at(day: number, hours: number, minutes = 0): Date {
  return new Date(2026, 5, day, hours, minutes);
}

function move(
  id: string,
  created: Date,
  from: string,
  to: string,
  author = ME,
  extraItems: ChangelogEntry['items'] = [],
): ChangelogEntry {
  return {
    id,
    authorAccountId: author,
    created,
    items: [
      ...extraItems,
      {
        field: 'status',
        fieldId: 'status',
        from,
        fromString: STATUSES.get(from)?.name ?? null,
        to,
        toString: STATUSES.get(to)?.name ?? null,
      },
    ],
  };
}

function comment(id: string, created: Date, author = ME): JiraComment {
  return { id, authorAccountId: author, created };
}

function evidence(issue: Partial<JiraEvidenceInput['issues'][number]>) {
  return evidenceFromJira({
    accountId: ME,
    issues: [
      { key: 'WEB-142', summary: 'Card list skeleton', changelog: [], comments: [], ...issue },
    ],
    statuses: STATUSES,
    from: FROM,
    to: TO,
  });
}

describe('evidenceFromJira', () => {
  it('includes your comments in range, and not those of others or outside the range', () => {
    const result = evidence({
      comments: [
        comment('101', at(16, 10, 35)),
        comment('102', at(16, 11), OTHER),
        comment('103', at(5, 10)),
        comment('104', TO),
      ],
    });
    expect(result).toEqual([
      {
        id: 'jira:WEB-142:comment:101',
        issueKey: 'WEB-142',
        at: at(16, 10, 35),
        kind: 'jira-comment',
        label: 'Commented in Jira',
      },
    ]);
  });

  it('turns your move to In Progress into a transition, not as Tester', () => {
    const result = evidence({ changelog: [move('201', at(15, 9, 40), '1', '3')] });
    expect(result).toEqual([
      {
        id: 'jira:WEB-142:transition:201:0',
        issueKey: 'WEB-142',
        at: at(15, 9, 40),
        kind: 'jira-transition',
        transition: {
          toStatusName: 'In Progress',
          toStatusCategory: 'indeterminate',
          asTester: false,
        },
        label: 'Moved To Do → In Progress',
      },
    ]);
  });

  it("marks transitions on a ticket you test as made as Tester, and ignores others' changes", () => {
    const result = evidence({
      testerAccountId: ME,
      changelog: [move('301', at(15, 9), '4', '5', OTHER), move('302', at(15, 11, 20), '5', '6')],
    });
    expect(result).toEqual([
      expect.objectContaining({
        id: 'jira:WEB-142:transition:302:0',
        transition: { toStatusName: 'Done', toStatusCategory: 'done', asTester: true },
        label: 'Moved In Test → Done',
      }),
    ]);
  });

  it('keeps the name of an In Review status so estimation can treat it as finishing', () => {
    const result = evidence({ changelog: [move('401', at(16, 15), '3', '4')] });
    expect(result[0].transition).toEqual({
      toStatusName: 'In Review',
      toStatusCategory: 'indeterminate',
      asTester: false,
    });
  });

  it('numbers the status item by its place among all the items of the change', () => {
    const label = { field: 'labels', from: null, fromString: '', to: null, toString: 'ui' };
    const result = evidence({ changelog: [move('501', at(15, 10), '1', '3', ME, [label])] });
    expect(result.map((item) => item.id)).toEqual(['jira:WEB-142:transition:501:1']);
  });

  it('includes the latest start transition before the range, at its real time, and no older one', () => {
    const result = evidence({
      changelog: [
        move('601', at(1, 10), '1', '3'),
        move('602', at(2, 10), '3', '1'),
        move('603', at(4, 16, 40), '1', '3'),
        move('604', at(15, 11), '3', '4'),
      ],
    });
    expect(result.map((item) => [item.id, item.at])).toEqual([
      ['jira:WEB-142:transition:603:0', at(4, 16, 40)],
      ['jira:WEB-142:transition:604:0', at(15, 11)],
    ]);
  });

  it('includes no finish transition from before the range', () => {
    expect(evidence({ changelog: [move('701', at(5, 15), '3', '4')] })).toEqual([]);
  });

  it('gives nothing when a start is followed by a finish, both before the range', () => {
    const result = evidence({
      changelog: [move('801', at(3, 9), '1', '3'), move('802', at(5, 15), '3', '6')],
    });
    expect(result).toEqual([]);
  });

  it('does not carry a start made as Tester from before the range', () => {
    const result = evidence({ testerAccountId: ME, changelog: [move('901', at(5, 9), '1', '3')] });
    expect(result).toEqual([]);
  });
});
