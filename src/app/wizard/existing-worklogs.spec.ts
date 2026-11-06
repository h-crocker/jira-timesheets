import type { JiraWorklog } from '../models/domain';
import { existingWorklogItems, takenTime } from './existing-worklogs';

const worklog = (id: string, hour: number, minutes = 60): JiraWorklog => ({
  id,
  issueKey: 'WEB-142',
  started: new Date(2026, 10, 2, hour),
  timeSpentSeconds: minutes * 60,
  generated: false,
});

describe('existingWorklogItems', () => {
  const summaries = new Map([['WEB-142', 'Checkout address validation']]);

  it('shows each worklog as a logged item with its summary', () => {
    const [item] = existingWorklogItems([worklog('10001', 9, 90)], {}, summaries);
    expect(item).toEqual({
      id: 'wl:10001',
      issueKey: 'WEB-142',
      title: 'Checkout address validation',
      start: new Date(2026, 10, 2, 9),
      end: new Date(2026, 10, 2, 10, 30),
      kind: 'logged',
      editable: true,
    });
  });

  it('applies edits and deletions', () => {
    const items = existingWorklogItems(
      [worklog('1', 9), worklog('2', 11)],
      {
        '1': {
          start: new Date(2026, 10, 2, 10).toISOString(),
          end: new Date(2026, 10, 2, 10, 45).toISOString(),
        },
        '2': 'deleted',
      },
      summaries,
    );
    expect(items[0].state).toBe('edited');
    expect(items[0].start).toEqual(new Date(2026, 10, 2, 10));
    expect(items[0].end).toEqual(new Date(2026, 10, 2, 10, 45));
    expect(items[1].state).toBe('deleted');
  });

  it('counts only items that are not deleted as taken', () => {
    const items = existingWorklogItems(
      [worklog('1', 9), worklog('2', 11)],
      { '2': 'deleted' },
      summaries,
    );
    expect(takenTime(items)).toEqual([
      { start: new Date(2026, 10, 2, 9), end: new Date(2026, 10, 2, 10) },
    ]);
  });
});
