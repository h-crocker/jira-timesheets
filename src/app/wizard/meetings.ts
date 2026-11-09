import {
  formatTimeOfDay,
  minutesOf,
  weekdayName,
} from '../components/week-calendar/calendar-geometry';
import type {
  CalendarEventInfo,
  MeetingMapping,
  MeetingResponse,
  UserSettings,
} from '../models/domain';
import { findMapping } from '../services/meeting-mappings';
import {
  BLOCK_SECONDS,
  type Interval,
  addDays,
  daySlot,
  freeGaps,
  isoWeekday,
  lunchBreak,
  overlaps,
  startOfDay,
  weekKey,
} from '../services/schedule-time';
import type { WizardDraft } from './wizard-draft';

const QUARTER_MS = BLOCK_SECONDS * 1000;

/** Shaped like a Jira key: worth asking Jira about. */
const ISSUE_KEY = /^[A-Z][A-Z0-9_]*-\d+$/;

const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

const STATUS: Record<MeetingResponse, string> = {
  organizer: 'Organiser',
  accepted: 'Accepted',
  tentativelyAccepted: 'Tentative',
  declined: 'Declined',
  notResponded: 'Unanswered',
  none: 'Unanswered',
};

/** Accepted meetings and ones you organise are ticked until you say otherwise (D16). */
const TICKED_BY_DEFAULT: MeetingResponse[] = ['organizer', 'accepted'];

export type MeetingAnswer = WizardDraft['meetings'][string];

type MeetingSettings = Pick<
  UserSettings,
  'startTime' | 'hoursPerDay' | 'lunchMinutes' | 'workDays'
>;

/** One Outlook meeting in step 2, with your answers (or their defaults). */
export interface MeetingRow {
  /** The Outlook event id. */
  id: string;
  subject: string;
  seriesId?: string;
  /** yyyy-mm-dd of the start. */
  date: string;
  /** "Thu" */
  day: string;
  /** Rounded to the quarter hour, at least 15 minutes long (D14). */
  start: Date;
  end: Date;
  /** "14:00–15:00" */
  time: string;
  recurring: boolean;
  response: MeetingResponse;
  cancelled: boolean;
  /** "Accepted", "Organiser", "Tentative", "Unanswered", "Declined" or "Cancelled". */
  status: string;
  /** "during lunch", "outside your working hours". */
  notes: string[];
  attended: boolean;
  issueKey: string;
  /** The ticket is the one remembered for this meeting (D17). */
  remembered: boolean;
  remember: boolean;
}

export interface MeetingDay {
  date: string;
  /** "Wednesday 4" */
  heading: string;
  /** "2 meetings" */
  count: string;
  rows: MeetingRow[];
}

export interface MeetingRows {
  days: MeetingDay[];
  /** Declined and cancelled meetings, folded away (D16). */
  declined: MeetingRow[];
  declinedCount: number;
  cancelledCount: number;
}

/** A piece of an attended meeting, in time nothing earlier holds. */
export interface MeetingBlock {
  /** `meeting:<eventId>:<n>`, numbered from 0 in time order. */
  id: string;
  eventId: string;
  issueKey: string;
  /** The meeting's title (D24). */
  comment: string;
  start: Date;
  end: Date;
  kind: 'meeting';
}

export interface MeetingBlocks {
  blocks: MeetingBlock[];
  /** Attended meetings with nothing left once earlier time is taken out. */
  alreadyLogged: ReadonlySet<string>;
}

/** Whether a ticket can be used: Jira knows it, it says it doesn't, or it hasn't answered yet. */
export type TicketState = 'empty' | 'valid' | 'unknown' | 'checking';

export interface MeetingStepRow extends MeetingRow {
  /** The checkbox: attended, unless already logged. */
  ticked: boolean;
  alreadyLogged: boolean;
  /** After the time: "Accepted · during lunch", "Accepted · Already logged". */
  meta: string;
  error: string | null;
}

export interface MeetingStepDay extends Omit<MeetingDay, 'rows'> {
  rows: MeetingStepRow[];
}

/** What step 2 shows. */
export interface MeetingStepView {
  days: MeetingStepDay[];
  declined: MeetingRow[];
  declinedCount: number;
  cancelledCount: number;
  /** Ticked meetings still needing a valid ticket. */
  missing: number;
}

/** The nearest quarter hour; an exact half rounds up. */
export function roundToQuarter(date: Date): Date {
  return new Date(Math.round(date.getTime() / QUARTER_MS) * QUARTER_MS);
}

function ceilToQuarter(date: Date): Date {
  return new Date(Math.ceil(date.getTime() / QUARTER_MS) * QUARTER_MS);
}

function floorToQuarter(date: Date): Date {
  return new Date(Math.floor(date.getTime() / QUARTER_MS) * QUARTER_MS);
}

function formatRange(start: Date, end: Date): string {
  return `${formatTimeOfDay(minutesOf(start))}–${formatTimeOfDay(minutesOf(end))}`;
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

function toRow(
  event: CalendarEventInfo,
  answer: MeetingAnswer | undefined,
  mappings: MeetingMapping[],
  settings: MeetingSettings,
  weekStart: Date,
): MeetingRow {
  const start = roundToQuarter(event.start);
  let end = roundToQuarter(event.end);
  if (end.getTime() - start.getTime() < QUARTER_MS) end = new Date(start.getTime() + QUARTER_MS);
  const mapping = findMapping(mappings, { seriesId: event.seriesId, subject: event.subject });
  const issueKey = answer?.issueKey ?? mapping?.issueKey ?? '';
  return {
    id: event.id,
    subject: event.subject,
    ...(event.seriesId === undefined ? {} : { seriesId: event.seriesId }),
    date: weekKey(startOfDay(start)),
    day: weekdayName(start),
    start,
    end,
    time: formatRange(start, end),
    recurring: event.seriesId !== undefined && event.seriesId !== '',
    response: event.response,
    cancelled: event.isCancelled,
    status: event.isCancelled ? 'Cancelled' : STATUS[event.response],
    notes: notesFor({ start, end }, weekStart, settings),
    attended: answer?.attended ?? TICKED_BY_DEFAULT.includes(event.response),
    issueKey,
    remembered: mapping !== undefined && issueKey !== '' && issueKey === mapping.issueKey,
    remember: answer?.remember ?? true,
  };
}

const byStart = (a: MeetingRow, b: MeetingRow) =>
  a.start.getTime() - b.start.getTime() || a.end.getTime() - b.end.getTime();

/**
 * Step 2's meetings, by day (D16): all-day and out-of-office events left out, declined and cancelled ones folded
 * away, each with your answers from the draft, else the defaults and the remembered ticket (D17).
 */
export function buildMeetingRows(
  events: CalendarEventInfo[],
  draftMeetings: WizardDraft['meetings'],
  mappings: MeetingMapping[],
  settings: MeetingSettings,
  weekStart: Date,
): MeetingRows {
  const weekEnd = addDays(weekStart, 7);
  const inWeek = events.filter(
    (event) =>
      !event.isAllDay &&
      event.showAs !== 'oof' &&
      event.start >= weekStart &&
      event.start < weekEnd,
  );
  const rows = inWeek
    .map((event) => toRow(event, draftMeetings[event.id], mappings, settings, weekStart))
    .sort(byStart);
  const isOff = (row: MeetingRow) => row.cancelled || row.response === 'declined';

  const days: MeetingDay[] = [];
  for (const row of rows.filter((r) => !isOff(r))) {
    let day = days.find((d) => d.date === row.date);
    if (day === undefined) {
      day = {
        date: row.date,
        heading: `${DAY_NAMES[isoWeekday(row.start) - 1]} ${row.start.getDate()}`,
        count: '',
        rows: [],
      };
      days.push(day);
    }
    day.rows.push(row);
  }
  for (const day of days) {
    day.count = `${day.rows.length} ${day.rows.length === 1 ? 'meeting' : 'meetings'}`;
  }

  const declined = rows.filter(isOff);
  return {
    days,
    declined,
    declinedCount: declined.filter((row) => !row.cancelled).length,
    cancelledCount: declined.filter((row) => row.cancelled).length,
  };
}

/**
 * The attended meetings as blocks (D13, D16), earliest first: each goes around `taken` (existing
 * worklogs and leave) and the meetings before it, keeping the pieces on the quarter-hour grid
 * (D14) of 15 minutes or more.
 */
export function buildMeetingBlocks(rows: MeetingRow[], taken: Interval[]): MeetingBlocks {
  const held = [...taken];
  const blocks: MeetingBlock[] = [];
  const alreadyLogged = new Set<string>();
  for (const row of rows.filter((r) => r.attended).sort(byStart)) {
    const pieces = freeGaps(row, held)
      .map((gap) => ({ start: ceilToQuarter(gap.start), end: floorToQuarter(gap.end) }))
      .filter((piece) => piece.end.getTime() - piece.start.getTime() >= QUARTER_MS);
    if (pieces.length === 0) {
      alreadyLogged.add(row.id);
      continue;
    }
    pieces.forEach((piece, n) =>
      blocks.push({
        id: `meeting:${row.id}:${n}`,
        eventId: row.id,
        issueKey: row.issueKey,
        comment: row.subject,
        start: piece.start,
        end: piece.end,
        kind: 'meeting',
      }),
    );
    held.push(...pieces);
  }
  return { blocks, alreadyLogged };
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

const ERRORS: Record<TicketState, string | null> = {
  empty: 'Choose a ticket, or untick the meeting.',
  unknown: 'No such ticket in Jira',
  checking: null,
  valid: null,
};

/** Step 2 as shown: meetings already logged unticked, ticket errors, and how many still need one. */
export function meetingStep(
  rows: MeetingRows,
  alreadyLogged: ReadonlySet<string>,
  stateOf: (key: string) => TicketState,
): MeetingStepView {
  let missing = 0;
  const days = rows.days.map((day) => ({
    ...day,
    rows: day.rows.map((row): MeetingStepRow => {
      const logged = alreadyLogged.has(row.id);
      const ticked = row.attended && !logged;
      const state = ticked ? stateOf(row.issueKey) : 'valid';
      if (state !== 'valid') missing++;
      const meta = [row.status, ...row.notes, ...(logged ? ['Already logged'] : [])].join(' · ');
      return { ...row, ticked, alreadyLogged: logged, meta, error: ERRORS[state] };
    }),
  }));
  return {
    days,
    declined: rows.declined,
    declinedCount: rows.declinedCount,
    cancelledCount: rows.cancelledCount,
    missing,
  };
}

/**
 * The tickets offered for meetings: remembered ones, those with evidence this week, then those of
 * the week's existing worklogs, each once.
 */
export function meetingTicketOptions(
  mappings: MeetingMapping[],
  evidence: { issueKey: string; at: Date }[],
  worklogKeys: string[],
  summaries: ReadonlyMap<string, string | null>,
  weekStart: Date,
): { key: string; summary: string }[] {
  const weekEnd = addDays(weekStart, 7);
  const keys = [
    ...mappings.map((mapping) => mapping.issueKey),
    ...evidence.filter((e) => e.at >= weekStart && e.at < weekEnd).map((e) => e.issueKey),
    ...worklogKeys,
  ].filter((key) => key !== '');
  return [...new Set(keys)].map((key) => ({ key, summary: summaries.get(key) ?? '' }));
}
