import {
  formatTimeOfDay,
  minutesOf,
  weekdayName,
} from '../components/week-calendar/calendar-geometry';
import type { ScheduledMeeting, UserSettings } from '../models/domain';
import { occurrences, repeatSummary } from '../services/meeting-schedule';
import {
  BLOCK_SECONDS,
  type Interval,
  addDays,
  daySlot,
  freeGaps,
  isoWeekday,
  lunchBreak,
  overlaps,
  weekKey,
} from '../services/schedule-time';
import type { WizardDraft } from './wizard-draft';

const QUARTER_MS = BLOCK_SECONDS * 1000;

/** Shaped like a Jira key: worth asking Jira about. */
const ISSUE_KEY = /^[A-Z][A-Z0-9_]*-\d+$/;

const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

/** The prefix of meeting items' ids: `meeting:<occurrenceId>:<n>`. */
export const MEETING_ITEM = 'meeting:';

type MeetingSettings = Pick<
  UserSettings,
  'startTime' | 'hoursPerDay' | 'lunchMinutes' | 'workDays'
>;

type MeetingDraft = Pick<WizardDraft, 'untickedMeetings' | 'oneOffMeetings' | 'overrides'>;

/** A meeting on one day, as the preview's blocks are made from it. */
export interface MeetingBlockInput {
  /** The occurrence id, `<meetingId>:<yyyy-mm-dd>`. */
  id: string;
  title: string;
  issueKey: string;
  start: Date;
  end: Date;
  attended: boolean;
}

/** One occurrence in the week, with whether you went (D31). */
export interface WeekMeeting extends MeetingBlockInput {
  meetingId: string;
  /** False for a one-off, which lives in the draft (D28). */
  recurring: boolean;
  /** The short repeat summary (D33). */
  summary: string;
}

/** A piece of an attended meeting, in time nothing earlier holds. */
export interface MeetingBlock {
  /** `meeting:<occurrenceId>:<n>`, numbered from 0 in time order. */
  id: string;
  occurrenceId: string;
  issueKey: string;
  /** The meeting's title (D24). */
  comment: string;
  start: Date;
  end: Date;
  kind: 'meeting';
}

export interface MeetingBlocks {
  blocks: MeetingBlock[];
  /** Attended occurrences with nothing left once earlier time is taken out. */
  alreadyLogged: ReadonlySet<string>;
}

/** One row of step 2 (D31). */
export interface MeetingDayRow {
  occurrenceId: string;
  meetingId: string;
  recurring: boolean;
  title: string;
  issueKey: string;
  /** The meeting's time, or the moved one when you moved it this week. */
  start: Date;
  end: Date;
  /** The short repeat summary (D33). */
  summary: string;
  attended: boolean;
  /** Worklogs or leave already cover it: shown unticked and disabled. */
  alreadyLogged: boolean;
  /** "moved this week", "during lunch", "outside your working hours". */
  notes: string[];
  /** "09:30–09:45" */
  time: string;
  /** The checkbox's name: "Went to Daily stand-up, Mon 09:30–09:45". */
  label: string;
}

export interface MeetingDay {
  date: string;
  /** "Wednesday 4" */
  heading: string;
  /** "2 meetings" */
  count: string;
  rows: MeetingDayRow[];
}

/** Whether a ticket can be used: Jira knows it, it says it doesn't, or it hasn't answered yet. */
export type TicketState = 'empty' | 'valid' | 'unknown' | 'checking';

function ceilToQuarter(date: Date): Date {
  return new Date(Math.ceil(date.getTime() / QUARTER_MS) * QUARTER_MS);
}

function floorToQuarter(date: Date): Date {
  return new Date(Math.floor(date.getTime() / QUARTER_MS) * QUARTER_MS);
}

function formatRange(start: Date, end: Date): string {
  return `${formatTimeOfDay(minutesOf(start))}–${formatTimeOfDay(minutesOf(end))}`;
}

/**
 * Meetings in the order they claim time (D16): the earlier start first; at the same start, the
 * longer one, then the title that sorts first.
 */
export function byMeetingOrder(
  a: { start: Date; end: Date; title: string },
  b: { start: Date; end: Date; title: string },
): number {
  return (
    a.start.getTime() - b.start.getTime() ||
    b.end.getTime() - a.end.getTime() ||
    a.title.localeCompare(b.title, 'en')
  );
}

function notesFor(interval: Interval, weekStart: Date, settings: MeetingSettings): string[] {
  const weekday = isoWeekday(interval.start);
  if (!settings.workDays.includes(weekday)) return ['outside your working hours'];
  const notes: string[] = [];
  const lunch = lunchBreak(weekStart, weekday, settings);
  if (lunch !== null && overlaps(lunch, interval)) notes.push('during lunch');
  const day = daySlot(weekStart, weekday, settings);
  if (interval.start < day.start || interval.end > day.end) {
    notes.push('outside your working hours');
  }
  return notes;
}

/**
 * The week's occurrences of your recurring meetings and of its one-off meetings (D31), in the
 * order of D16, each ticked unless you unticked it this week.
 */
export function weekMeetings(
  meetings: ScheduledMeeting[],
  draft: Pick<WizardDraft, 'untickedMeetings' | 'oneOffMeetings'>,
  settings: Pick<UserSettings, 'workDays'>,
  weekStart: Date,
): WeekMeeting[] {
  const unticked = new Set(draft.untickedMeetings);
  const of = (meeting: ScheduledMeeting, recurring: boolean): WeekMeeting[] =>
    occurrences(meeting, weekStart, settings).map((o) => ({
      id: o.id,
      meetingId: o.meetingId,
      recurring,
      title: o.title,
      issueKey: o.issueKey,
      start: o.start,
      end: o.end,
      summary: repeatSummary(meeting, 'short', weekStart),
      attended: !unticked.has(o.id),
    }));
  return [
    ...meetings.filter((m) => m.repeat.kind !== 'none').flatMap((m) => of(m, true)),
    ...draft.oneOffMeetings.flatMap((m) => of(m, false)),
  ].sort(byMeetingOrder);
}

/**
 * The attended meetings as blocks (D13, D16), in the order of D16: each goes around `taken`
 * (existing worklogs and leave) and the meetings before it, keeping the pieces on the
 * quarter-hour grid (D14) of 15 minutes or more.
 */
export function buildMeetingBlocks(rows: MeetingBlockInput[], taken: Interval[]): MeetingBlocks {
  const held = [...taken];
  const blocks: MeetingBlock[] = [];
  const alreadyLogged = new Set<string>();
  for (const row of rows.filter((r) => r.attended).sort(byMeetingOrder)) {
    const pieces = freeGaps(row, held)
      .map((gap) => ({ start: ceilToQuarter(gap.start), end: floorToQuarter(gap.end) }))
      .filter((piece) => piece.end.getTime() - piece.start.getTime() >= QUARTER_MS);
    if (pieces.length === 0) {
      alreadyLogged.add(row.id);
      continue;
    }
    pieces.forEach((piece, n) =>
      blocks.push({
        id: `${MEETING_ITEM}${row.id}:${n}`,
        occurrenceId: row.id,
        issueKey: row.issueKey,
        comment: row.title,
        start: piece.start,
        end: piece.end,
        kind: 'meeting',
      }),
    );
    held.push(...pieces);
  }
  return { blocks, alreadyLogged };
}

/** The time a row shows: the meeting's own, or where you moved its pieces this week. */
function shownTime(
  meeting: WeekMeeting,
  blocks: MeetingBlock[],
  overrides: MeetingDraft['overrides'],
): Interval & { moved: boolean } {
  const pieces = blocks.filter((block) => block.occurrenceId === meeting.id);
  const moved = pieces.filter((piece) => typeof overrides[piece.id] === 'object');
  if (moved.length === 0) return { start: meeting.start, end: meeting.end, moved: false };
  const times = pieces.map((piece) => {
    const override = overrides[piece.id];
    return typeof override === 'object'
      ? { start: new Date(override.start), end: new Date(override.end) }
      : piece;
  });
  return {
    start: new Date(Math.min(...times.map((t) => t.start.getTime()))),
    end: new Date(Math.max(...times.map((t) => t.end.getTime()))),
    moved: true,
  };
}

/**
 * Step 2 (D31): the week's meetings grouped by day in start order (ties as D16), each with
 * whether you went, whether worklogs or leave in `taken` already cover it, the time you moved it
 * to this week, and notes.
 */
export function buildMeetingDays(
  meetings: ScheduledMeeting[],
  draft: MeetingDraft,
  settings: MeetingSettings,
  weekStart: Date,
  taken: Interval[],
): MeetingDay[] {
  const week = weekMeetings(meetings, draft, settings, weekStart);
  const { blocks, alreadyLogged } = buildMeetingBlocks(week, taken);
  const rows = week
    .map((meeting): MeetingDayRow => {
      const time = shownTime(meeting, blocks, draft.overrides);
      const range = formatRange(time.start, time.end);
      return {
        occurrenceId: meeting.id,
        meetingId: meeting.meetingId,
        recurring: meeting.recurring,
        title: meeting.title,
        issueKey: meeting.issueKey,
        start: time.start,
        end: time.end,
        summary: meeting.summary,
        attended: meeting.attended,
        alreadyLogged: alreadyLogged.has(meeting.id),
        notes: [...(time.moved ? ['moved this week'] : []), ...notesFor(time, weekStart, settings)],
        time: range,
        label: `Went to ${meeting.title}, ${weekdayName(time.start)} ${range}`,
      };
    })
    .sort(byMeetingOrder);

  const days: MeetingDay[] = [];
  for (let i = 0; i < 7; i++) {
    const date = addDays(weekStart, i);
    const dayRows = rows.filter(
      (row) => row.start >= date && row.start < addDays(weekStart, i + 1),
    );
    if (dayRows.length === 0) continue;
    days.push({
      date: weekKey(date),
      heading: `${DAY_NAMES[i]} ${date.getDate()}`,
      count: `${dayRows.length} ${dayRows.length === 1 ? 'meeting' : 'meetings'}`,
      rows: dayRows,
    });
  }
  return days;
}

/**
 * Whether a ticket can be used. `known` holds what Jira said: a summary for a ticket it knows,
 * null for one it doesn't. Without Jira (`canCheck` false) any key-shaped value will do.
 */
export function ticketState(
  key: string,
  known: ReadonlyMap<string, string | null>,
  canCheck: boolean,
): TicketState {
  if (key === '') return 'empty';
  if (!ISSUE_KEY.test(key)) return 'unknown';
  if (!canCheck) return 'valid';
  const summary = known.get(key);
  if (summary === undefined) return 'checking';
  return summary === null ? 'unknown' : 'valid';
}

/** Whether a value is worth asking Jira about. */
export function looksLikeIssueKey(key: string): boolean {
  return ISSUE_KEY.test(key);
}

/**
 * The tickets offered for general work: those with evidence this week, then those of the week's
 * existing worklogs, each once.
 */
export function meetingTicketOptions(
  evidence: { issueKey: string; at: Date }[],
  worklogKeys: string[],
  summaries: ReadonlyMap<string, string | null>,
  weekStart: Date,
): { key: string; summary: string }[] {
  const weekEnd = addDays(weekStart, 7);
  const keys = [
    ...evidence.filter((e) => e.at >= weekStart && e.at < weekEnd).map((e) => e.issueKey),
    ...worklogKeys,
  ].filter((key) => key !== '');
  return [...new Set(keys)].map((key) => ({ key, summary: summaries.get(key) ?? '' }));
}

/**
 * The tickets the meeting form offers (21.5): those of your scheduled meetings, the general work
 * ticket and, in step 2, those of the week's existing worklogs; each once, with its summary
 * where known.
 */
export function meetingFormTickets(
  meetings: ScheduledMeeting[],
  generalIssueKey: string,
  worklogKeys: string[],
  summaries: ReadonlyMap<string, string | null>,
): { key: string; summary: string }[] {
  const keys = [...meetings.map((m) => m.issueKey), generalIssueKey, ...worklogKeys].filter(
    (key) => key !== '',
  );
  return [...new Set(keys)].map((key) => ({ key, summary: summaries.get(key) ?? '' }));
}
