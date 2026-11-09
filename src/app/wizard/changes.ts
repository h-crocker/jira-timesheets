import type { CalendarItem } from '../components/week-calendar/calendar-types';
import type { JiraWorklog } from '../models/domain';
import type { WorklogChange } from '../services/save-queue';
import type { WizardDraft } from './wizard-draft';

export interface ChangesInput {
  /** The new items in the preview: leave, meetings, general, pinned, estimate and no-evidence. */
  items: CalendarItem[];
  worklogs: JiraWorklog[];
  edits: WizardDraft['existingEdits'];
  unticked: string[];
  /** Fingerprints of worklogs that already exist: never created again. */
  saved?: string[];
}

function print(issueKey: string, start: Date, seconds: number): string {
  return `${issueKey}|${start.toISOString()}|${seconds}`;
}

/**
 * Identifies a created worklog by what it is, not by the item's id: ids are positional, and renumber
 * once the saved pieces come back from Jira as existing worklogs.
 */
export function createPrint(change: Extract<WorklogChange, { kind: 'create' }>): string {
  return print(change.issueKey, change.started, change.timeSpentSeconds);
}

export function itemPrint(item: CalendarItem): string {
  return print(item.issueKey, item.start, secondsOf(item.start, item.end));
}

export function worklogPrint(worklog: JiraWorklog): string {
  return print(worklog.issueKey, worklog.started, worklog.timeSpentSeconds);
}

/** The ticket a fingerprint is for. */
export function printIssueKey(print: string): string {
  return print.split('|')[0];
}

/**
 * The draft once `changes` are in Jira: creates remembered, edits done with. A worklog you changed
 * is no longer what was saved, so its fingerprint goes; `worklogs` are the week's as loaded.
 */
export function withSaved(
  draft: WizardDraft,
  changes: WorklogChange[],
  worklogs: JiraWorklog[] = [],
): WizardDraft {
  const creates = changes.flatMap((c) => (c.kind === 'create' ? [createPrint(c)] : []));
  const done = new Set(changes.flatMap((c) => (c.kind === 'create' ? [] : [c.worklogId])));
  const changed = new Set(worklogs.filter((w) => done.has(w.id)).map(worklogPrint));
  return {
    ...draft,
    saved: [...new Set([...draft.saved, ...creates])].filter((print) => !changed.has(print)),
    existingEdits: Object.fromEntries(
      Object.entries(draft.existingEdits).filter(([id]) => !done.has(id)),
    ),
  };
}

function secondsOf(start: Date, end: Date): number {
  return Math.round((end.getTime() - start.getTime()) / 1000);
}

/**
 * What Save writes to Jira: creates, then updates, then deletes. The item's title is its worklog
 * comment (D24). A change with no ticket can't be written, so it is never built; edits of worklogs
 * no longer in the week have no ticket to go on either.
 */
export function buildChanges(input: ChangesInput): WorklogChange[] {
  const creates = input.items.map((item): WorklogChange => ({
    id: item.id,
    kind: 'create',
    issueKey: item.issueKey,
    started: item.start,
    timeSpentSeconds: secondsOf(item.start, item.end),
    comment: item.title,
  }));
  const edits = input.worklogs.flatMap((worklog): WorklogChange[] => {
    const edit = input.edits[worklog.id];
    if (edit === undefined) return [];
    const base = { id: `wl:${worklog.id}`, issueKey: worklog.issueKey, worklogId: worklog.id };
    if (edit === 'deleted') return [{ ...base, kind: 'delete' }];
    const started = new Date(edit.start);
    return [
      {
        ...base,
        kind: 'update',
        started,
        timeSpentSeconds: secondsOf(started, new Date(edit.end)),
      },
    ];
  });
  const updates = edits.filter((change) => change.kind === 'update');
  const deletes = edits.filter((change) => change.kind === 'delete');
  const unticked = new Set(input.unticked);
  const saved = new Set(input.saved ?? []);
  return [...creates, ...updates, ...deletes].filter(
    (change) =>
      !unticked.has(change.id) &&
      !(change.kind === 'create' && saved.has(createPrint(change))) &&
      change.issueKey.trim() !== '' &&
      (change.kind === 'delete' || change.timeSpentSeconds > 0),
  );
}
