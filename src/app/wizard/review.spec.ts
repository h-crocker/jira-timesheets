import type { CalendarItem } from '../components/week-calendar/calendar-types';
import type { JiraWorklog, UserSettings } from '../models/domain';
import { buildChanges } from './changes';
import { type ReviewInput, reviewView } from './review';

const WEEK = new Date(2026, 10, 2);
const settings = {
  startTime: '09:00',
  hoursPerDay: 1,
  lunchMinutes: 0,
  workDays: [1, 2],
} as UserSettings;

const worklog: JiraWorklog = {
  id: '7',
  issueKey: 'WEB-1',
  started: new Date(2026, 10, 3, 9),
  timeSpentSeconds: 3600,
  generated: false,
};

const item: CalendarItem = {
  id: 'pin:p1',
  issueKey: 'WEB-2',
  title: 'Development',
  kind: 'ticket',
  start: new Date(2026, 10, 2, 9),
  end: new Date(2026, 10, 2, 10),
  state: 'new',
  estimated: true,
};

function view(edits: ReviewInput['edits'], unticked: string[] = []) {
  const changes = buildChanges({ items: [item], worklogs: [worklog], edits, unticked: [] });
  return reviewView({
    weekStart: WEEK,
    settings,
    checks: [],
    leaveTicketMissing: false,
    changes,
    newItems: [item],
    worklogs: [worklog],
    edits,
    unticked,
    itemsAfterSave: [item],
  });
}

function iso(hour: number, minute = 0): string {
  return new Date(2026, 10, 3, hour, minute).toISOString();
}

describe('reviewView', () => {
  it('lists new worklogs and counts the ticked ones', () => {
    const shown = view({});
    expect(shown.added).toEqual([
      {
        id: 'pin:p1',
        issueKey: 'WEB-2',
        when: 'Mon 09:00–10:00',
        meta: 'Development · estimated',
        time: '1h',
        ticked: true,
      },
    ]);
    expect(shown.ticked).toBe(1);
    expect(view({}, ['pin:p1']).ticked).toBe(0);
    expect(view({}, ['pin:p1']).allAddedTicked).toBe(false);
  });

  it('says whether a worklog was moved or resized', () => {
    expect(view({ '7': { start: iso(10), end: iso(11) } }).changed[0].meta).toBe(
      'Was 09:00–10:00 · you moved it',
    );
    expect(view({ '7': { start: iso(9), end: iso(9, 30) } }).changed[0].meta).toBe(
      'Was 09:00–10:00 · you resized it',
    );
  });

  it('lists deletions', () => {
    expect(view({ '7': 'deleted' }).deleted[0]).toMatchObject({
      when: 'Tue 09:00–10:00',
      ticked: true,
    });
  });

  it('gives each day its badge', () => {
    expect(view({}).days).toEqual([
      { label: 'Mon 2', status: 'Full', total: '1h' },
      { label: 'Tue 3', status: 'Under', total: '0m' },
    ]);
  });
});
