import type { CalendarItem } from '../components/week-calendar/calendar-types';
import {
  formatDuration,
  formatTimeOfDay,
  minutesOf,
  sameDay,
  targetMinutes,
  visibleDays,
  weekdayName,
} from '../components/week-calendar/calendar-geometry';
import type { JiraWorklog, UserSettings } from '../models/domain';
import type { WorklogChange } from '../services/save-queue';
import type { WeekCheck } from './week-checks';
import type { WizardDraft } from './wizard-draft';

export interface ReviewRow {
  id: string;
  issueKey: string;
  /** "Mon 09:00–10:00" */
  when: string;
  meta: string;
  time: string;
  ticked: boolean;
}

export interface ReviewDay {
  label: string;
  status: 'Full' | 'Under' | 'Over';
  total: string;
}

export interface ReviewView {
  days: ReviewDay[];
  checks: WeekCheck[];
  /** Planned leave with no leave ticket in settings (D20): nothing can be saved. */
  leaveTicketMissing: boolean;
  added: ReviewRow[];
  changed: ReviewRow[];
  deleted: ReviewRow[];
  allAddedTicked: boolean;
  /** How many changes are ticked. */
  ticked: number;
}

export interface ReviewInput {
  weekStart: Date;
  settings: UserSettings;
  checks: WeekCheck[];
  leaveTicketMissing: boolean;
  /** Every change, ticked or not. */
  changes: WorklogChange[];
  newItems: CalendarItem[];
  worklogs: JiraWorklog[];
  edits: WizardDraft['existingEdits'];
  unticked: string[];
  /** The week as it will be once saved. */
  itemsAfterSave: CalendarItem[];
}

function clock(date: Date): string {
  return formatTimeOfDay(minutesOf(date));
}

function when(start: Date, end: Date): string {
  return `${weekdayName(start)} ${clock(start)}–${clock(end)}`;
}

function minutesBetween(start: Date, end: Date): number {
  return (end.getTime() - start.getTime()) / 60_000;
}

function endOf(worklog: JiraWorklog): Date {
  return new Date(worklog.started.getTime() + worklog.timeSpentSeconds * 1000);
}

function dayRow(day: Date, items: CalendarItem[], target: number): ReviewDay {
  const total = items
    .filter((item) => sameDay(item.start, day))
    .reduce((sum, item) => sum + minutesBetween(item.start, item.end), 0);
  return {
    label: `${weekdayName(day)} ${day.getDate()}`,
    status: total === target ? 'Full' : total > target ? 'Over' : 'Under',
    total: formatDuration(total),
  };
}

/** Step 5 as shown: daily totals, checks and the rows of each list. */
export function reviewView(input: ReviewInput): ReviewView {
  const unticked = new Set(input.unticked);
  const items = new Map(input.newItems.map((item) => [item.id, item]));
  const worklogs = new Map(input.worklogs.map((worklog) => [worklog.id, worklog]));
  const target = targetMinutes(input.settings);
  const row = (change: WorklogChange, start: Date, end: Date, meta: string): ReviewRow => ({
    id: change.id,
    issueKey: change.issueKey,
    when: when(start, end),
    meta,
    time: formatDuration(minutesBetween(start, end)),
    ticked: !unticked.has(change.id),
  });

  const added = input.changes.flatMap((change) => {
    const item = items.get(change.id);
    if (change.kind !== 'create' || item === undefined) return [];
    return [row(change, item.start, item.end, item.title + (item.estimated ? ' · estimated' : ''))];
  });
  const changed = input.changes.flatMap((change) => {
    if (change.kind !== 'update') return [];
    const worklog = worklogs.get(change.worklogId) as JiraWorklog;
    const end = new Date(change.started.getTime() + change.timeSpentSeconds * 1000);
    const how = change.timeSpentSeconds === worklog.timeSpentSeconds ? 'moved' : 'resized';
    const was = `Was ${clock(worklog.started)}–${clock(endOf(worklog))} · you ${how} it`;
    return [row(change, change.started, end, was)];
  });
  const deleted = input.changes.flatMap((change) => {
    if (change.kind !== 'delete') return [];
    const worklog = worklogs.get(change.worklogId) as JiraWorklog;
    return [row(change, worklog.started, endOf(worklog), 'You deleted it')];
  });

  const all = [...added, ...changed, ...deleted];
  return {
    days: visibleDays(input.itemsAfterSave, input.settings, input.weekStart).map((day) =>
      dayRow(day, input.itemsAfterSave, target),
    ),
    checks: input.checks,
    leaveTicketMissing: input.leaveTicketMissing,
    added,
    changed,
    deleted,
    allAddedTicked: added.every((r) => r.ticked),
    ticked: all.filter((r) => r.ticked).length,
  };
}
