import {
  formatTimeOfDay,
  minutesOf,
  weekdayName,
} from '../components/week-calendar/calendar-geometry';
import type { SentMessage, UserSettings } from '../models/domain';
import {
  BLOCK_SECONDS,
  type Interval,
  addDays,
  freeGaps,
  isoWeekday,
  startOfDay,
  weekKey,
  workIntervals,
} from '../services/schedule-time';
import type { TicketState } from './meetings';
import type { WizardDraft } from './wizard-draft';

const QUARTER_MS = BLOCK_SECONDS * 1000;

const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const MINUTE_MS = 60_000;

/** A longer pause between two messages starts a new burst. */
export const BURST_GAP_MS = 20 * MINUTE_MS;
/** A burst covers this long either side of its first and last message. */
export const BURST_PADDING_MS = 5 * MINUTE_MS;

/** The comment of a Teams burst's worklog (D24). */
export const BURST_COMMENT = 'Teams chats';

type BurstSettings = Pick<UserSettings, 'startTime' | 'hoursPerDay' | 'lunchMinutes' | 'workDays'>;

/** A run of Teams messages that name no ticket, as working time (D19). Times and counts only (D7). */
export interface Burst {
  /** `b-<first message id>`. */
  id: string;
  /** yyyy-mm-dd of the first message. */
  date: string;
  /** "Thu 14:00–14:30": the working time it covers. */
  title: string;
  /** "Thursday chat, 14:00–14:30", naming its checkbox and ticket. */
  label: string;
  /** "12 messages in 3 chats" */
  counts: string;
  /** The working time it covers, on the quarter-hour grid, lunch left out. */
  span: Interval[];
  /** What is left of `span` once earlier layers' time is taken out, each piece 15 minutes or more. */
  pieces: Interval[];
  /** Less than 15 minutes is left: shown unticked and disabled. */
  overlapsLogged: boolean;
}

/** A piece of a burst where it ends up. `key` is the end of its item id; it never renumbers. */
export interface PlacedPiece extends Interval {
  key: string;
}

/** What else decides where a burst's pieces go, besides its own span and earlier layers. */
export interface BurstLayers {
  overrides: WizardDraft['overrides'];
  /** Existing worklogs, leave and meetings. */
  taken: Interval[];
  otherWork: Interval[];
}

const NO_LAYERS: BurstLayers = { overrides: {}, taken: [], otherWork: [] };

/** A burst in step 3, with your answer or its defaults. */
export interface BurstRow extends Burst {
  /** The checkbox: included, unless nothing is left of it. */
  ticked: boolean;
  /** Where its pieces end up, moved ones included, each with its stable key. */
  placed: PlacedPiece[];
  issueKey: string;
  /** "12 messages in 3 chats, no ticket mentioned", "3 messages in 1 chat · overlaps logged work". */
  meta: string;
}

/** A burst as step 3 shows it, with the error for its ticket. */
export interface BurstStepRow extends BurstRow {
  error: string | null;
}

/** A piece of a ticked burst, as general work. */
export interface BurstBlock {
  /**
   * `teams:<burstId>:<minutes>`: minutes from the burst's first working minute to the piece's
   * start before other work is taken out, so pieces never renumber. A piece cut in two adds
   * `~<minutes>`, how far the later part is into it.
   */
  id: string;
  burstId: string;
  issueKey: string;
  comment: string;
  start: Date;
  end: Date;
}

function floorToQuarter(time: number): number {
  return Math.floor(time / QUARTER_MS) * QUARTER_MS;
}

function ceilToQuarter(time: number): number {
  return Math.ceil(time / QUARTER_MS) * QUARTER_MS;
}

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

/** Messages in time order, split where more than 20 minutes pass between two. */
function group(messages: SentMessage[]): SentMessage[][] {
  const groups: SentMessage[][] = [];
  let last: SentMessage | undefined;
  for (const message of [...messages].sort((a, b) => a.at.getTime() - b.at.getTime())) {
    if (last === undefined || message.at.getTime() - last.at.getTime() > BURST_GAP_MS) {
      groups.push([]);
    }
    groups[groups.length - 1].push(message);
    last = message;
  }
  return groups;
}

/** A day's working hours; none on a day that isn't a working day. */
function workingHours(day: Date, weekStart: Date, settings: BurstSettings): Interval[] {
  const weekday = isoWeekday(day);
  return settings.workDays.includes(weekday) ? workIntervals(weekStart, weekday, settings) : [];
}

/** The parts of `span` inside `hours`. */
function clip(span: Interval, hours: Interval[]): Interval[] {
  return hours
    .map((interval) => ({
      start: new Date(Math.max(interval.start.getTime(), span.start.getTime())),
      end: new Date(Math.min(interval.end.getTime(), span.end.getTime())),
    }))
    .filter((interval) => interval.start < interval.end);
}

/** The parts of `span` that none of `taken` covers, on the grid, of 15 minutes or more. */
export function leftOver(span: Interval[], taken: Interval[]): Interval[] {
  return span
    .flatMap((interval) => freeGaps(interval, taken))
    .map((gap) => ({
      start: new Date(ceilToQuarter(gap.start.getTime())),
      end: new Date(floorToQuarter(gap.end.getTime())),
    }))
    .filter((piece) => piece.end.getTime() - piece.start.getTime() >= QUARTER_MS);
}

function formatRange(start: Date, end: Date): string {
  return `${formatTimeOfDay(minutesOf(start))}–${formatTimeOfDay(minutesOf(end))}`;
}

/**
 * Step 3's Teams bursts (D19): the week's messages that name no valid ticket, grouped where less
 * than 20 minutes pass between them; each covers 5 minutes either side, widened to quarter hours,
 * inside the day's working hours (dropped when none is left), less the time `taken` by existing
 * worklogs, leave, meetings (D13) and other work you added.
 */
export function buildBursts(
  messages: SentMessage[],
  isValidKey: (key: string) => boolean,
  taken: Interval[],
  settings: BurstSettings,
  weekStart: Date,
  isIncluded: (burstId: string) => boolean = () => true,
): Burst[] {
  const weekEnd = addDays(weekStart, 7);
  const loose = messages.filter(
    (message) =>
      message.at >= weekStart &&
      message.at < weekEnd &&
      !message.issueKeys.some((key) => isValidKey(key)),
  );
  const bursts: Burst[] = [];
  // Widening can make neighbours overlap: the earlier burst keeps the time.
  const earlier: Interval[] = [];
  for (const messagesInBurst of group(loose)) {
    const first = messagesInBurst[0];
    const last = messagesInBurst[messagesInBurst.length - 1];
    const widened = {
      start: new Date(floorToQuarter(first.at.getTime() - BURST_PADDING_MS)),
      end: new Date(ceilToQuarter(last.at.getTime() + BURST_PADDING_MS)),
    };
    const span = clip(widened, workingHours(first.at, weekStart, settings));
    if (span.length === 0) continue;
    const pieces = leftOver(span, [...taken, ...earlier]);
    const id = `b-${first.id}`;
    if (isIncluded(id)) earlier.push(...span);
    const start = span[0].start;
    const range = formatRange(start, span[span.length - 1].end);
    const chats = new Set(messagesInBurst.map((message) => message.chatId)).size;
    bursts.push({
      id,
      date: weekKey(startOfDay(first.at)),
      title: `${weekdayName(start)} ${range}`,
      label: `${DAY_NAMES[isoWeekday(start) - 1]} chat, ${range}`,
      counts: `${plural(messagesInBurst.length, 'message', 'messages')} in ${plural(chats, 'chat', 'chats')}`,
      span,
      pieces,
      overlapsLogged: pieces.length === 0,
    });
  }
  return bursts;
}

function minutesBetween(start: Date, end: Date): number {
  return Math.round((end.getTime() - start.getTime()) / MINUTE_MS);
}

/** `pieces` with their keys: the first is `key`, later ones `key~<minutes into `from`>`. */
function keyed(pieces: Interval[], key: string, from: Date): PlacedPiece[] {
  return pieces.map((piece, n) => ({
    ...piece,
    key: n === 0 ? key : `${key}~${minutesBetween(from, piece.start)}`,
  }));
}

/** The keys of a burst's overrides, for those keyed by minutes (a draft may hold old positions). */
function overridesOf(
  burst: Burst,
  overrides: WizardDraft['overrides'],
): [string, { start: string; end: string } | 'deleted'][] {
  const prefix = `teams:${burst.id}:`;
  return Object.entries(overrides)
    .filter(
      ([id]) => id.startsWith(prefix) && Number(id.slice(prefix.length).split('~')[0]) % 15 === 0,
    )
    .map(([id, override]) => [id.slice(prefix.length), override]);
}

/** The pieces you moved, trimmed around `taken`, each added to `taken` for the next. */
function movedPieces(
  burst: Burst,
  overrides: WizardDraft['overrides'],
  taken: Interval[],
): PlacedPiece[] {
  const held = [...taken];
  return overridesOf(burst, overrides).flatMap(([key, override]) => {
    if (override === 'deleted') return [];
    const range = { start: new Date(override.start), end: new Date(override.end) };
    const pieces = keyed(leftOver([range], held), key, range.start);
    held.push(...pieces);
    return pieces;
  });
}

/** `pieces` with no key used twice: a split part's `key~N` can meet a moved part of that name. */
function uniquelyKeyed(pieces: PlacedPiece[]): PlacedPiece[] {
  const seen = new Set<string>();
  return pieces.map((piece) => {
    let key = piece.key;
    while (seen.has(key)) key = `${key}~${minutesOf(piece.start)}`;
    seen.add(key);
    return { ...piece, key };
  });
}

/** The pieces still where the burst has them: not moved, clear of other work and moved ones. */
function stayingPieces(
  burst: Burst,
  overrides: WizardDraft['overrides'],
  taken: Interval[],
): PlacedPiece[] {
  const moved = overridesOf(burst, overrides).filter(([key]) => !key.includes('~'));
  return burst.pieces.flatMap((piece) => {
    const minutes = minutesBetween(burst.span[0].start, piece.start);
    // An earlier layer added since may have cut the front off the slot a piece was moved from: what
    // is left of that slot still counts as moved, up to how long the moved piece is.
    const vacated = moved.some(([key, override]) => {
      if (Number(key) === minutes) return true;
      if (override === 'deleted') return false;
      const length = minutesBetween(new Date(override.start), new Date(override.end));
      return minutes > Number(key) && minutes < Number(key) + length;
    });
    return vacated ? [] : keyed(leftOver([piece], taken), String(minutes), piece.start);
  });
}

/**
 * The bursts with your answers: unticked until you tick them, on `defaultIssueKey` (D19). A piece
 * you moved lives at its new time whatever later fills the slot it left, and gives way to other
 * work and earlier layers like any other; pieces you haven't moved stay clear of moved ones.
 */
export function burstRows(
  bursts: Burst[],
  answers: WizardDraft['bursts'],
  defaultIssueKey: string,
  layers: BurstLayers = NO_LAYERS,
): BurstRow[] {
  const held = [...layers.taken, ...layers.otherWork];
  const moved = new Map(
    bursts.map((burst) => {
      const pieces = movedPieces(burst, layers.overrides, held);
      if (answers[burst.id]?.include === true) held.push(...pieces);
      return [burst.id, pieces];
    }),
  );
  const allMoved = bursts
    .filter((burst) => answers[burst.id]?.include === true)
    .flatMap((burst) => moved.get(burst.id) ?? []);
  return bursts.map((burst) => {
    const answer = answers[burst.id];
    const placed = uniquelyKeyed(
      [
        ...(moved.get(burst.id) ?? []),
        ...stayingPieces(burst, layers.overrides, [...layers.otherWork, ...allMoved]),
      ].sort((a, b) => a.start.getTime() - b.start.getTime()),
    );
    const nothingLeft = placed.length === 0;
    return {
      ...burst,
      pieces: placed.map(({ start, end }) => ({ start, end })),
      placed,
      overlapsLogged: nothingLeft,
      ticked: !nothingLeft && (answer?.include ?? false),
      issueKey: answer?.issueKey ?? defaultIssueKey,
      meta: nothingLeft
        ? `${burst.counts} · overlaps logged work`
        : `${burst.counts}, no ticket mentioned`,
    };
  });
}

const ERRORS: Record<TicketState, string | null> = {
  empty: 'Choose a ticket, or untick the chat.',
  unknown: 'No such ticket in Jira',
  checking: null,
  valid: null,
};

/** The rows with an error for each ticked burst without a valid ticket. */
export function burstStepRows(
  rows: BurstRow[],
  stateOf: (key: string) => TicketState,
): BurstStepRow[] {
  return rows.map((row) => ({ ...row, error: row.ticked ? ERRORS[stateOf(row.issueKey)] : null }));
}

/** The ticked bursts' pieces, as general work with the comment "Teams chats" (D24). */
export function burstBlocks(rows: BurstRow[]): BurstBlock[] {
  return rows
    .filter((row) => row.ticked)
    .flatMap((row) =>
      row.placed.map((piece) => ({
        id: `teams:${row.id}:${piece.key}`,
        burstId: row.id,
        issueKey: row.issueKey,
        comment: BURST_COMMENT,
        start: piece.start,
        end: piece.end,
      })),
    );
}
