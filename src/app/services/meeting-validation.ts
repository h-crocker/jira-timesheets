import type { MeetingRepeat, ScheduledMeeting } from '../models/domain';
import { addDays, parseDateKey, weekKey } from './schedule-time';

// Kept apart from the rest of meeting-schedule.ts (which re-exports it) because settings load
// with it: only this much of the schedule is in the initial bundle.

export type MeetingPlace = 'step' | 'schedule';

export type MeetingField = 'title' | 'issueKey' | 'end' | 'days' | 'startsOn' | 'endsOn';

export type MeetingErrors = Partial<Record<MeetingField, string>>;

/** The messages of D29. */
export const MEETING_ERRORS: Record<MeetingField, string> = {
  title: 'Give the meeting a title.',
  issueKey: 'Enter a ticket key, like OPS-12.',
  end: 'To must be after From.',
  days: 'Choose at least one day.',
  startsOn: 'Choose a day in this week.',
  endsOn: "Ends on can't be before Starts on.",
};

export const MAX_TITLE_LENGTH = 120;

/** The app's issue key pattern (settings use it too): letters, a hyphen and a number. */
const ISSUE_KEY = /^[A-Z]+-\d+$/;
const QUARTER_TIME = /^([01]\d|2[0-3]):(00|15|30|45)$/;
/**
 * What is wrong with a meeting, by field, with the messages of D29. On the Schedule page a
 * meeting must repeat; in step 2 a one-off must be on a day of `weekStart`'s week.
 */
export function validateMeeting(
  meeting: ScheduledMeeting,
  place: MeetingPlace,
  weekStart?: Date,
): MeetingErrors {
  const errors: MeetingErrors = {};
  const title = meeting.title.trim();
  if (title === '' || title.length > MAX_TITLE_LENGTH) errors.title = MEETING_ERRORS.title;
  if (!ISSUE_KEY.test(meeting.issueKey)) errors.issueKey = MEETING_ERRORS.issueKey;
  if (
    !QUARTER_TIME.test(meeting.start) ||
    !QUARTER_TIME.test(meeting.end) ||
    meeting.end <= meeting.start
  ) {
    errors.end = MEETING_ERRORS.end;
  }
  const repeat = meeting.repeat;
  if (repeat.kind === 'weekly' && repeat.days.length === 0) errors.days = MEETING_ERRORS.days;

  const startsOn = parseDateKey(meeting.startsOn);
  if (repeat.kind === 'none') {
    // The form never offers "Doesn't repeat" on the Schedule page, so this message only shows
    // in step 2.
    const inWeek =
      place === 'step' &&
      weekStart !== undefined &&
      startsOn !== null &&
      meeting.startsOn >= weekKey(weekStart) &&
      meeting.startsOn <= weekKey(addDays(weekStart, 6));
    if (!inWeek) errors.startsOn = MEETING_ERRORS.startsOn;
    return errors;
  }
  if (startsOn === null) errors.startsOn = MEETING_ERRORS.startsOn;
  if (
    meeting.endsOn !== '' &&
    (parseDateKey(meeting.endsOn) === null || meeting.endsOn < meeting.startsOn)
  ) {
    errors.endsOn = MEETING_ERRORS.endsOn;
  }
  return errors;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

const isWeekday = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 7;

function parseRepeat(raw: unknown): MeetingRepeat | null {
  if (!isRecord(raw)) return null;
  switch (raw['kind']) {
    case 'none':
      return { kind: 'none' };
    case 'daily':
      return { kind: 'daily' };
    case 'weekly': {
      const every = raw['every'];
      const days = raw['days'];
      if ((every !== 1 && every !== 2 && every !== 4) || !Array.isArray(days)) return null;
      if (!days.every(isWeekday)) return null;
      return { kind: 'weekly', every, days: [...new Set(days)].sort((a, b) => a - b) };
    }
    case 'monthly-nth': {
      const nth = raw['nth'];
      const weekday = raw['weekday'];
      if (![1, 2, 3, 4, -1].includes(nth as number) || !isWeekday(weekday)) return null;
      return { kind: 'monthly-nth', nth: nth as 1 | 2 | 3 | 4 | -1, weekday };
    }
    case 'monthly-date': {
      const day = raw['day'];
      if (typeof day !== 'number' || !Number.isInteger(day) || day < 1 || day > 31) return null;
      return { kind: 'monthly-date', day };
    }
    default:
      return null;
  }
}

/** A stored meeting read back, or null when it isn't shaped like one. */
export function parseMeeting(raw: unknown): ScheduledMeeting | null {
  if (!isRecord(raw)) return null;
  const strings = ['id', 'title', 'issueKey', 'start', 'end', 'startsOn', 'endsOn'] as const;
  if (!strings.every((name) => typeof raw[name] === 'string') || raw['id'] === '') return null;
  const repeat = parseRepeat(raw['repeat']);
  if (repeat === null) return null;
  const text = (name: (typeof strings)[number]) => raw[name] as string;
  return {
    id: text('id'),
    title: text('title'),
    issueKey: text('issueKey'),
    start: text('start'),
    end: text('end'),
    repeat,
    startsOn: text('startsOn'),
    endsOn: text('endsOn'),
  };
}
