import type { CalendarItem } from '../components/week-calendar/calendar-types';
import type { JiraWorklog } from '../models/domain';
import { type ChangesInput, buildChanges, createPrint } from './changes';

function item(
  id: string,
  issueKey: string,
  title: string,
  kind: CalendarItem['kind'],
): CalendarItem {
  return {
    id,
    issueKey,
    title,
    kind,
    start: new Date(2026, 10, 2, 9),
    end: new Date(2026, 10, 2, 10, 30),
    state: 'new',
  };
}

const worklog: JiraWorklog = {
  id: '7',
  issueKey: 'WEB-1',
  started: new Date(2026, 10, 3, 9),
  timeSpentSeconds: 3600,
  generated: false,
};

function input(overrides: Partial<ChangesInput>): ChangesInput {
  return { items: [], worklogs: [worklog], edits: {}, unticked: [], ...overrides };
}

describe('buildChanges', () => {
  it('creates each new item with its time and its comment (D24)', () => {
    const cases = [
      item('leave:a:0', 'LEAVE-1', 'Annual leave', 'leave'),
      item('meeting:b:0', 'WEB-2', 'Design review', 'meeting'),
      item('teams:c:0', 'GEN-1', 'Teams chats', 'general'),
      item('other:d', 'GEN-1', 'Admin: expenses', 'general'),
      item('est:WEB-3:e', 'WEB-3', 'Review: acme/web#1 Title', 'review'),
      item('est:GEN-1:f', 'GEN-1', 'General work', 'none'),
    ];
    const changes = buildChanges(input({ items: cases }));
    expect(changes.map((c) => c.kind === 'create' && c.comment)).toEqual(cases.map((c) => c.title));
    expect(changes[0]).toEqual({
      id: 'leave:a:0',
      kind: 'create',
      issueKey: 'LEAVE-1',
      started: cases[0].start,
      timeSpentSeconds: 5400,
      comment: 'Annual leave',
    });
  });

  it('updates and deletes from existingEdits', () => {
    const start = new Date(2026, 10, 3, 10);
    const end = new Date(2026, 10, 3, 10, 45);
    const edited = { start: start.toISOString(), end: end.toISOString() };
    expect(buildChanges(input({ edits: { '7': edited } }))).toEqual([
      {
        id: 'wl:7',
        kind: 'update',
        issueKey: 'WEB-1',
        worklogId: '7',
        started: start,
        timeSpentSeconds: 2700,
      },
    ]);
    expect(buildChanges(input({ edits: { '7': 'deleted' } }))).toEqual([
      { id: 'wl:7', kind: 'delete', issueKey: 'WEB-1', worklogId: '7' },
    ]);
  });

  it('leaves out unticked changes', () => {
    const items = [item('a', 'WEB-1', 'x', 'ticket'), item('b', 'WEB-2', 'y', 'ticket')];
    const changes = buildChanges(
      input({ items, edits: { '7': 'deleted' }, unticked: ['a', 'wl:7'] }),
    );
    expect(changes.map((c) => c.id)).toEqual(['b']);
  });

  it('never builds a change with an empty issue key', () => {
    const items = [item('a', '', 'x', 'leave'), item('b', '  ', 'y', 'meeting')];
    expect(buildChanges(input({ items }))).toEqual([]);
  });

  it('skips a create already saved, whatever position or id it has now', () => {
    const items = [item('leave:d:0', 'WEB-1', 'x', 'leave'), item('b', 'WEB-2', 'y', 'ticket')];
    const saved = [`WEB-1|${items[0].start.toISOString()}|5400`];
    expect(buildChanges(input({ items, saved })).map((c) => c.id)).toEqual(['b']);
    const moved = { ...items[0], id: 'leave:d:7' };
    expect(buildChanges(input({ items: [moved], saved }))).toEqual([]);
  });

  it('fingerprints a create by ticket, instant and length', () => {
    const [change] = buildChanges(input({ items: [item('a', 'WEB-1', 'x', 'ticket')] }));
    expect(createPrint(change as Extract<typeof change, { kind: 'create' }>)).toBe(
      `WEB-1|${new Date(2026, 10, 2, 9).toISOString()}|5400`,
    );
  });

  it('ignores edits of worklogs no longer in the week', () => {
    expect(buildChanges(input({ edits: { '99': 'deleted' } }))).toEqual([]);
  });
});
