import type { CalendarItem } from '../components/week-calendar/calendar-types';
import {
  formatDuration,
  formatTimeOfDay,
  minutesOf,
  weekdayName,
} from '../components/week-calendar/calendar-geometry';
import { evidenceForPull } from '../estimation/evidence-from-github';
import type { EstimateInput, EstimatedBlock, Evidence, EvidenceKind } from '../estimation/types';
import type { InProgressIssue, JiraWorklog, SentMessage } from '../models/domain';
import type { PullRequestActivity } from '../services/github-integration.service';
import { type Interval, addDays, overlaps } from '../services/schedule-time';
import { leftOver } from './bursts';
import type { WizardDraft } from './wizard-draft';

export type Pinned = WizardDraft['pinned'][number];

/** Everything the estimate is built from (16.1). */
export interface TicketWorkSources {
  weekStart: Date;
  settings: EstimateInput['settings'];
  /** Time the earlier layers take: existing worklogs as edited, leave, meetings, general work. */
  taken: Interval[];
  pinned: Pinned[];
  cleared: WizardDraft['cleared'];
  jiraEvidence: Evidence[];
  githubEvidence: Evidence[];
  unlinkedPulls: PullRequestActivity[];
  /** "owner/repo#123" → the ticket you linked it to. */
  prLinks: Record<string, string>;
  messages: SentMessage[];
  /** Whether Jira knows the key (Teams messages are only evidence for keys it knows). */
  isValidKey: (key: string) => boolean;
  excludedIssueKeys: string[];
}

/** "owner/repo#123" */
export function pullName(pull: Pick<PullRequestActivity, 'repo' | 'number'>): string {
  return `${pull.repo}#${pull.number}`;
}

/** The pull request a GitHub evidence id is about ("gh:owner/repo#123:commit:…"), or null. */
export function pullNameOf(evidenceId: string): string | null {
  if (!evidenceId.startsWith('gh:')) return null;
  const end = evidenceId.indexOf(':', 3);
  return end === -1 ? null : evidenceId.slice(3, end);
}

/** One `teams-message` evidence per message that names a valid key, on its first valid key. */
export function teamsEvidence(
  messages: SentMessage[],
  isValidKey: (key: string) => boolean,
): Evidence[] {
  return messages.flatMap((message): Evidence[] => {
    const issueKey = message.issueKeys.find(isValidKey);
    if (issueKey === undefined) return [];
    return [
      {
        id: `teams:${message.id}`,
        issueKey,
        at: message.at,
        kind: 'teams-message',
        label: 'Teams message',
      },
    ];
  });
}

/** The estimate's input: what is already decided, and the evidence of what you did (16.1). */
export function buildEstimateInput(sources: TicketWorkSources): EstimateInput {
  const pulls = sources.unlinkedPulls.flatMap((pull) => {
    const issueKey = sources.prLinks[pullName(pull)] ?? sources.settings.generalIssueKey;
    return issueKey === '' ? [] : evidenceForPull(pull, issueKey);
  });
  return {
    weekStart: sources.weekStart,
    settings: sources.settings,
    evidence: [
      ...sources.jiraEvidence,
      ...sources.githubEvidence,
      ...pulls,
      ...teamsEvidence(sources.messages, sources.isValidKey),
    ],
    fixed: [
      ...sources.taken,
      ...[...sources.pinned, ...sources.cleared].map((block) => ({
        start: new Date(block.start),
        end: new Date(block.end),
      })),
    ],
    excludedIssueKeys: sources.excludedIssueKeys,
  };
}

/** Whether a time falls in the week starting `weekStart`. */
function inWeek(at: Date, weekStart: Date): boolean {
  return at >= weekStart && at < addDays(weekStart, 7);
}

/** Tickets you test: a status change you made on it as its Tester (D8). */
export function testerKeys(evidence: Evidence[]): Set<string> {
  return new Set(evidence.filter((e) => e.transition?.asTester === true).map((e) => e.issueKey));
}

/** What worklog comments (D24) need to know about the week's evidence. */
export interface CommentContext {
  weekStart: Date;
  evidence: Evidence[];
  testers: ReadonlySet<string>;
  /** "owner/repo#123" → title. */
  pullTitles: ReadonlyMap<string, string>;
}

/**
 * The comment for ticket work (D24): "Testing" as its Tester, else the titles of the ticket's pull
 * requests with evidence that week joined with "; ", else "Development".
 */
export function ticketComment(issueKey: string, context: CommentContext): string {
  if (context.testers.has(issueKey)) return 'Testing';
  const names = context.evidence
    .filter((e) => e.issueKey === issueKey && inWeek(e.at, context.weekStart))
    .sort((a, b) => a.at.getTime() - b.at.getTime())
    .map((e) => pullNameOf(e.id))
    .filter((name) => name !== null);
  const titles = [...new Set(names)]
    .map((name) => context.pullTitles.get(name) ?? '')
    .filter((title) => title !== '');
  return titles.length === 0 ? 'Development' : titles.join('; ');
}

/** The comment for review time (D24): "Review: owner/repo#123 title", per pull request. */
export function reviewComment(
  reviews: Evidence[],
  pullTitles: ReadonlyMap<string, string>,
): string {
  const names = [...new Set(reviews.map((e) => pullNameOf(e.id)).filter((n) => n !== null))];
  return names.map((name) => `Review: ${name} ${pullTitles.get(name) ?? ''}`.trim()).join('; ');
}

/** The id of an estimate block in the preview. */
export const ESTIMATE_ITEM = 'est:';
/** The id prefix of a block you placed (pinned) in the preview. */
export const PINNED_ITEM = 'pin:';

/**
 * Estimate blocks as preview items: a review when all the evidence in it is reviews, "none" for
 * no-evidence time, otherwise ticket work; dashed when only estimated.
 */
export function estimateItems(blocks: EstimatedBlock[], context: CommentContext): CalendarItem[] {
  const byId = new Map(context.evidence.map((e) => [e.id, e]));
  return blocks.map((block): CalendarItem => {
    const found = block.evidenceIds.map((id) => byId.get(id)).filter((e) => e !== undefined);
    const review =
      block.evidenceIds.length > 0 &&
      block.evidenceIds.every((id) => byId.get(id)?.kind === 'review');
    const kind = block.confidence === 'none' ? 'none' : review ? 'review' : 'ticket';
    const title =
      kind === 'none'
        ? 'General work'
        : kind === 'review'
          ? reviewComment(found, context.pullTitles)
          : ticketComment(block.issueKey, context);
    return {
      id: `${ESTIMATE_ITEM}${block.issueKey}:${block.start.toISOString()}`,
      issueKey: block.issueKey,
      title,
      start: block.start,
      end: block.end,
      kind,
      state: 'new',
      estimated: block.confidence === 'estimated',
      editable: true,
    };
  });
}

/**
 * Blocks you placed, as preview items, giving way to `taken` by earlier layers (D13): what is left
 * in pieces of 15 minutes or more. Pieces after the first add `~<minutes into the block>` to the id.
 */
export function pinnedItems(pinned: Pinned[], taken: Interval[] = []): CalendarItem[] {
  return pinned.flatMap((block) => {
    const range = { start: new Date(block.start), end: new Date(block.end) };
    const pieces = taken.some((t) => overlaps(t, range)) ? leftOver([range], taken) : [range];
    return pieces.map((piece, n): CalendarItem => ({
      id:
        n === 0
          ? `${PINNED_ITEM}${block.id}`
          : `${PINNED_ITEM}${block.id}~${minutesBetween(range.start, piece.start)}`,
      issueKey: block.issueKey,
      title: block.comment,
      start: piece.start,
      end: piece.end,
      kind: block.kind,
      state: 'new',
      editable: true,
    }));
  });
}

/**
 * Before one part of a trimmed pinned block changes, each part becomes a pinned block of its own,
 * so the others stay where they are. Returns the pinned list and the id the item's part now has.
 */
export function separatePinParts(
  pinned: Pinned[],
  items: CalendarItem[],
  itemId: string,
): { pinned: Pinned[]; id: string } {
  const rootId = itemId.slice(PINNED_ITEM.length).split('~')[0];
  const root = `${PINNED_ITEM}${rootId}`;
  const parts = items.filter((item) => item.id === root || item.id.startsWith(`${root}~`));
  const source = pinned.find((block) => block.id === rootId);
  if (parts.length <= 1 || source === undefined) return { pinned, id: rootId };
  let all = pinned;
  let id = rootId;
  for (const part of parts) {
    const times = { start: part.start.toISOString(), end: part.end.toISOString() };
    const partId = part.id === root ? rootId : nextPinId(all);
    all =
      part.id === root
        ? all.map((block) => (block.id === rootId ? { ...block, ...times } : block))
        : [...all, { ...source, ...times, id: partId }];
    if (part.id === itemId) id = partId;
  }
  return { pinned: all, id };
}

/** The next free pinned id: `p1`, `p2`, … */
export function nextPinId(pinned: Pinned[]): string {
  const numbers = pinned.map((block) => Number(block.id.replace(/^p/, ''))).filter(Number.isFinite);
  return `p${Math.max(0, ...numbers) + 1}`;
}

/**
 * An estimate block dragged or resized: a pinned block at the new time with the same ticket, kind
 * and comment. No-evidence time becomes general work, "General work".
 */
export function pinFromEstimate(item: CalendarItem, range: Interval, id: string): Pinned {
  const kind = item.kind === 'review' ? 'review' : item.kind === 'ticket' ? 'ticket' : 'general';
  return {
    id,
    issueKey: item.issueKey,
    start: range.start.toISOString(),
    end: range.end.toISOString(),
    kind,
    comment: kind === 'general' ? 'General work' : item.title,
  };
}

// ---- Step 4's panel ----

export type TicketRole = 'Developer' | 'Reviewer' | 'Tester';

export type EvidenceIcon = 'move' | 'commit' | 'push' | 'pr' | 'comment' | 'review';

/** One line of a ticket card's evidence list. */
export interface EvidenceLine {
  id: string;
  icon: EvidenceIcon;
  /** "Thu 10:40" */
  time: string;
  label: string;
}

export interface TicketCard {
  key: string;
  summary: string;
  role: TicketRole;
  minutes: number;
  /** "13h 15m" */
  total: string;
  /** Days with time on the ticket: "Wed" and "1h 45m". */
  days: { day: string; time: string }[];
  /** "3h 45m" already logged this week before the wizard, or null. */
  loggedBefore: string | null;
  /** The week's evidence in time order: the first 6, then the rest. */
  evidence: EvidenceLine[];
  moreEvidence: EvidenceLine[];
  /** "Why this estimate?", or null when no start, work or finish evidence explains it. */
  why: string | null;
  included: boolean;
}

export interface TicketCardSources {
  weekStart: Date;
  /** All the estimate's evidence, excluded tickets' too. */
  evidence: Evidence[];
  /** Estimate blocks with evidence and pinned blocks. */
  blocks: Pick<CalendarItem, 'issueKey' | 'start' | 'end'>[];
  /** The week's worklogs as they are in Jira. */
  worklogs: JiraWorklog[];
  summaries: ReadonlyMap<string, string | null>;
  testers: ReadonlySet<string>;
  excludedIssueKeys: string[];
}

const ICONS: Record<EvidenceKind, EvidenceIcon> = {
  commit: 'commit',
  push: 'push',
  'pr-opened': 'pr',
  'pr-merged': 'pr',
  review: 'review',
  'pr-comment': 'comment',
  'jira-comment': 'comment',
  'jira-transition': 'move',
  'teams-message': 'comment',
};

const ANCHOR_KINDS: EvidenceKind[] = ['commit', 'pr-opened', 'jira-transition'];
const REVIEWER_KINDS: EvidenceKind[] = ['review', 'pr-comment'];

/** How many evidence lines a card shows before "Show all". */
export const EVIDENCE_SHOWN = 6;

function when(at: Date): string {
  return `${weekdayName(at)} ${formatTimeOfDay(minutesOf(at))}`;
}

function minutesBetween(start: Date, end: Date): number {
  return Math.round((end.getTime() - start.getTime()) / 60_000);
}

function byTime(a: Evidence, b: Evidence): number {
  return a.at.getTime() - b.at.getTime() || a.id.localeCompare(b.id, 'en');
}

/** A review with a first comment shows as two lines, as it lasts from one to the other. */
function evidenceLines(evidence: Evidence[]): EvidenceLine[] {
  return evidence.flatMap((e): EvidenceLine[] => {
    const line = { id: e.id, icon: ICONS[e.kind], time: when(e.at), label: e.label };
    if (e.kind !== 'review' || e.startedAt === undefined) return [line];
    const name = pullNameOf(e.id) ?? '';
    const first: EvidenceLine = {
      id: `${e.id}:started`,
      icon: 'comment',
      time: when(e.startedAt),
      label: `First review comment on ${name}`.trim(),
    };
    return [first, line];
  });
}

function roleOf(key: string, week: Evidence[], testers: ReadonlySet<string>): TicketRole {
  if (testers.has(key)) return 'Tester';
  if (week.length > 0 && week.every((e) => REVIEWER_KINDS.includes(e.kind))) return 'Reviewer';
  return 'Developer';
}

/** "Based on: …" with up to 4 of the ticket's start, work and finish evidence. */
function whyText(all: Evidence[], weekStart: Date): string | null {
  const anchors = all.filter((e) => ANCHOR_KINDS.includes(e.kind)).sort(byTime);
  const inside = anchors.filter((e) => inWeek(e.at, weekStart));
  const shown = (inside.length > 0 ? inside : anchors).slice(0, 4);
  if (shown.length === 0) return null;
  const based = shown.map((e) => `${e.label} ${when(e.at)}`).join(', ');
  return (
    `Based on: ${based}. Free time goes to the ticket whose evidence is nearest; ` +
    'striped blocks had no evidence.'
  );
}

/**
 * One card per ticket with evidence or blocks in the week, or unticked, most time first (16.2).
 */
export function buildTicketCards(sources: TicketCardSources): TicketCard[] {
  const { weekStart } = sources;
  const blocks = sources.blocks.filter((block) => inWeek(block.start, weekStart));
  const weekEvidence = sources.evidence.filter((e) => inWeek(e.at, weekStart));
  // An unticked ticket keeps its card so it can be ticked again, even with nothing else this week.
  const keys = [
    ...new Set([
      ...[...weekEvidence, ...blocks].map((item) => item.issueKey),
      ...sources.excludedIssueKeys,
    ]),
  ];
  const cards = keys.map((key): TicketCard => {
    const own = blocks.filter((block) => block.issueKey === key);
    const minutes = own.reduce((sum, block) => sum + minutesBetween(block.start, block.end), 0);
    const perDay = new Map<string, number>();
    for (const block of [...own].sort((a, b) => a.start.getTime() - b.start.getTime())) {
      const day = weekdayName(block.start);
      perDay.set(day, (perDay.get(day) ?? 0) + minutesBetween(block.start, block.end));
    }
    const logged = sources.worklogs
      .filter((worklog) => worklog.issueKey === key && inWeek(worklog.started, weekStart))
      .reduce((sum, worklog) => sum + Math.round(worklog.timeSpentSeconds / 60), 0);
    const week = weekEvidence.filter((e) => e.issueKey === key).sort(byTime);
    const lines = evidenceLines(week);
    return {
      key,
      summary: sources.summaries.get(key) ?? '',
      role: roleOf(key, week, sources.testers),
      minutes,
      total: minutes === 0 ? '–' : formatDuration(minutes),
      days: [...perDay].map(([day, m]) => ({ day, time: formatDuration(m) })),
      loggedBefore: logged === 0 ? null : formatDuration(logged),
      evidence: lines.slice(0, EVIDENCE_SHOWN),
      moreEvidence: lines.slice(EVIDENCE_SHOWN),
      why: whyText(
        sources.evidence.filter((e) => e.issueKey === key),
        weekStart,
      ),
      included: !sources.excludedIssueKeys.includes(key),
    };
  });
  return cards.sort((a, b) => b.minutes - a.minutes || a.key.localeCompare(b.key, 'en'));
}

/** The summary card's two lines. */
export interface TicketWorkSummary {
  /** "15h 30m" */
  total: string;
  /** "on 4 tickets, filling the rest of your week." */
  text: string;
  /** "1h", the no-evidence time on the general ticket, or null when there is none. */
  noEvidence: string | null;
}

export function ticketWorkSummary(
  cards: TicketCard[],
  noEvidenceMinutes: number,
): TicketWorkSummary {
  const counted = cards.filter((card) => card.minutes > 0);
  const minutes = counted.reduce((sum, card) => sum + card.minutes, 0);
  const tickets = `${counted.length} ${counted.length === 1 ? 'ticket' : 'tickets'}`;
  return {
    total: formatDuration(minutes),
    text: `on ${tickets}, filling the rest of your week.`,
    noEvidence: noEvidenceMinutes === 0 ? null : formatDuration(noEvidenceMinutes),
  };
}

/** A "No ticket" card: a pull request with your activity this week that names no ticket. */
export interface UnlinkedPullCard {
  /** "owner/repo#123" */
  name: string;
  /** "acme/infra#40 Bump node image" */
  title: string;
  /** The ticket you linked it to, or ''. */
  link: string;
}

export function unlinkedPullCards(
  pulls: PullRequestActivity[],
  prLinks: Record<string, string>,
  weekStart: Date,
): UnlinkedPullCard[] {
  return pulls
    .filter((pull) => pull.actions.some((action) => inWeek(action.at, weekStart)))
    .map((pull) => {
      const name = pullName(pull);
      return { name, title: `${name} ${pull.title}`.trim(), link: prLinks[name] ?? '' };
    });
}

/** A ticket in progress with no activity this week, offered to add time to. */
export interface IdleTicket {
  key: string;
  /** "Address autocomplete · In Progress since 21 Oct" */
  meta: string;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function idleTickets(inProgress: InProgressIssue[], cardKeys: string[]): IdleTicket[] {
  return inProgress
    .filter((issue) => !cardKeys.includes(issue.key))
    .map((issue) => {
      const since =
        issue.since === undefined
          ? 'In Progress'
          : `In Progress since ${issue.since.getDate()} ${MONTHS[issue.since.getMonth()]}`;
      return { key: issue.key, meta: [issue.summary, since].filter((s) => s !== '').join(' · ') };
    });
}

/** Step 4 as the panel shows it. */
export interface TicketWorkView {
  summary: TicketWorkSummary;
  cards: TicketCard[];
  pulls: (UnlinkedPullCard & { error: string | null })[];
  idle: IdleTicket[];
  generalIssueKey: string;
}
