import {
  formatTimeOfDay,
  minutesOf,
  minutesOnDay,
  weekdayName,
} from '../components/week-calendar/calendar-geometry';
import {
  type Interval,
  addDays,
  isoWeekday,
  overlaps,
  parseDateKey,
  startOfDay,
  timeOnDay,
  weekKey,
} from '../services/schedule-time';
import { looksLikeIssueKey } from './meetings';
import type { WizardDraft } from './wizard-draft';

export type OtherWork = WizardDraft['otherWork'][number];
export type WorkKind = OtherWork['kind'];

export const WORK_KINDS: readonly WorkKind[] = ['Training', 'Support', 'Admin', 'Other'];

/** A day the work form offers: its yyyy-mm-dd and "Thu 5". */
export interface WorkDay {
  date: string;
  label: string;
}

/** What the work form holds: a day and two times of day, as the inputs show them. */
export interface WorkFormValue {
  /** The entry being edited, or null for a new one. */
  id: string | null;
  kind: WorkKind;
  /** yyyy-mm-dd */
  date: string;
  /** "HH:mm" */
  from: string;
  to: string;
  issueKey: string;
  description: string;
}

export interface WorkFormErrors {
  time: string | null;
  ticket: string | null;
}

/** An entry in step 3's "Other work" list. */
export interface OtherWorkRow {
  id: string;
  /** The description, or the kind when there is none. */
  title: string;
  /** "Wed 15:00–16:00" */
  time: string;
  issueKey: string;
}

/** Something already in the preview that new work mustn't overlap. */
export interface TakenBlock extends Interval {
  title: string;
}

const TIME = /^(\d{2}):(\d{2})$/;

function minutesFromTime(time: string): number | null {
  const match = TIME.exec(time);
  if (match === null) return null;
  const minutes = Number(match[1]) * 60 + Number(match[2]);
  return minutes < 24 * 60 ? minutes : null;
}

function formatRange(start: Date, end: Date): string {
  return `${formatTimeOfDay(minutesOf(start))}–${formatTimeOfDay(minutesOf(end))}`;
}

/** The week's working days, for the form's Day. */
export function workDays(weekStart: Date, days: number[]): WorkDay[] {
  return [0, 1, 2, 3, 4, 5, 6]
    .map((offset) => addDays(weekStart, offset))
    .filter((day) => days.includes(isoWeekday(day)))
    .map((day) => ({ date: weekKey(day), label: `${weekdayName(day)} ${day.getDate()}` }));
}

/** "Sat 7" for a yyyy-mm-dd day, as design.md writes dates in tight spaces. */
export function dayLabel(date: string): string {
  const [year, month, day] = date.split('-').map(Number);
  const local = new Date(year, month - 1, day);
  return `${weekdayName(local)} ${local.getDate()}`;
}

/** The worklog comment (D24): "Kind: description", or just the kind. */
export function workComment(kind: WorkKind, description: string): string {
  const text = description.trim();
  return text === '' ? kind : `${kind}: ${text}`;
}

/** What's wrong with the form's times and ticket, if anything. */
export function workFormErrors(value: WorkFormValue): WorkFormErrors {
  const from = minutesFromTime(value.from);
  const to = minutesFromTime(value.to);
  let time: string | null = null;
  if (from === null || to === null) time = 'Choose a From and a To time.';
  else if (from % 15 !== 0 || to % 15 !== 0) time = 'Use quarter hours, like 09:15.';
  else if (to <= from) time = 'To must be after From.';
  const ticket = looksLikeIssueKey(value.issueKey) ? null : 'Choose a ticket.';
  return { time, ticket };
}

/** The form's day and times as dates. Only for a value without errors. */
export function workInterval(value: WorkFormValue): Interval {
  const day = parseDateKey(value.date) ?? new Date(0);
  return {
    start: minutesOnDay(day, minutesFromTime(value.from) ?? 0),
    end: minutesOnDay(day, minutesFromTime(value.to) ?? 0),
  };
}

/** "Overlaps Daily stand-up at 09:30–09:45" for the first block the new work overlaps. */
export function overlapMessage(interval: Interval, taken: TakenBlock[]): string | null {
  const hit = [...taken]
    .sort((a, b) => a.start.getTime() - b.start.getTime())
    .find((block) => overlaps(block, interval));
  return hit === undefined ? null : `Overlaps ${hit.title} at ${formatRange(hit.start, hit.end)}`;
}

/** The next free entry id: `w1`, `w2`, … */
export function nextWorkId(entries: OtherWork[]): string {
  const numbers = entries
    .map((entry) => Number(entry.id.replace(/^w/, '')))
    .filter(Number.isFinite);
  return `w${Math.max(0, ...numbers) + 1}`;
}

/** The form's value as an entry for the draft. Only for a value without errors. */
export function entryFromForm(value: WorkFormValue, id: string): OtherWork {
  const { start, end } = workInterval(value);
  return {
    id,
    kind: value.kind,
    issueKey: value.issueKey,
    start: start.toISOString(),
    end: end.toISOString(),
    description: value.description.trim(),
  };
}

/** An entry as the form shows it, for editing. */
export function formFromEntry(entry: OtherWork): WorkFormValue {
  const start = new Date(entry.start);
  return {
    id: entry.id,
    kind: entry.kind,
    date: weekKey(startOfDay(start)),
    from: formatTimeOfDay(minutesOf(start)),
    to: formatTimeOfDay(minutesOf(new Date(entry.end))),
    issueKey: entry.issueKey,
    description: entry.description,
  };
}

/** A new entry for a range (drawn on the calendar), on the general work ticket. */
export function formFromRange(range: Interval, generalIssueKey: string): WorkFormValue {
  return {
    id: null,
    kind: 'Training',
    date: weekKey(startOfDay(range.start)),
    from: formatTimeOfDay(minutesOf(range.start)),
    to: formatTimeOfDay(minutesOf(range.end)),
    issueKey: generalIssueKey,
    description: '',
  };
}

/**
 * A blank form: today when it is one of the days offered, else the first of them, from the
 * start of the working day for 30 minutes, on the general work ticket.
 */
export function newWorkForm(
  days: WorkDay[],
  today: Date,
  startTime: string,
  generalIssueKey: string,
): WorkFormValue {
  const todayKey = weekKey(startOfDay(today));
  const date = days.find((day) => day.date === todayKey)?.date ?? days[0]?.date ?? todayKey;
  const start = timeOnDay(parseDateKey(date) ?? startOfDay(today), startTime);
  return formFromRange({ start, end: new Date(start.getTime() + 30 * 60_000) }, generalIssueKey);
}

/** The entry's title: its description, or its kind when there is none. */
export function workTitle(entry: Pick<OtherWork, 'kind' | 'description'>): string {
  return entry.description.trim() || entry.kind;
}

/** Step 3's "Other work" list, in time order. */
export function otherWorkRows(entries: OtherWork[]): OtherWorkRow[] {
  return [...entries]
    .sort((a, b) => a.start.localeCompare(b.start))
    .map((entry) => {
      const start = new Date(entry.start);
      return {
        id: entry.id,
        title: workTitle(entry),
        time: `${weekdayName(start)} ${formatRange(start, new Date(entry.end))}`,
        issueKey: entry.issueKey,
      };
    });
}
