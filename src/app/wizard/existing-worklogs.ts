import type { CalendarItem } from '../components/week-calendar/calendar-types';
import type { JiraWorklog } from '../models/domain';
import type { Interval } from '../services/schedule-time';
import type { WizardDraft } from './wizard-draft';

/**
 * The first layer (D13): the week's worklogs in Jira as calendar items `wl:<worklogId>`, with the
 * wizard's edits applied. Edited ones are marked `edited`, deleted ones `deleted`.
 */
export function existingWorklogItems(
  worklogs: JiraWorklog[],
  edits: WizardDraft['existingEdits'],
  summaries: ReadonlyMap<string, string>,
): CalendarItem[] {
  return worklogs.map((worklog) => {
    const edit = edits[worklog.id];
    const base: CalendarItem = {
      id: `wl:${worklog.id}`,
      issueKey: worklog.issueKey,
      title: summaries.get(worklog.issueKey) ?? '',
      start: worklog.started,
      end: new Date(worklog.started.getTime() + worklog.timeSpentSeconds * 1000),
      kind: 'logged',
      editable: true,
    };
    if (edit === undefined) return base;
    if (edit === 'deleted') return { ...base, state: 'deleted' };
    return { ...base, start: new Date(edit.start), end: new Date(edit.end), state: 'edited' };
  });
}

/** The time items hold, leaving out deleted ones: what later layers have to go around. */
export function takenTime(items: CalendarItem[]): Interval[] {
  return items
    .filter((item) => item.state !== 'deleted')
    .map((item) => ({ start: item.start, end: item.end }));
}
