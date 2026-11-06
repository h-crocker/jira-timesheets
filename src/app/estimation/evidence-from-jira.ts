import type { ChangelogEntry, JiraComment, JiraStatus } from '../models/domain';
import { NOT_STARTED_WORDS } from './constants';
import type { Evidence } from './types';

export interface JiraEvidenceInput {
  accountId: string;
  issues: {
    key: string;
    summary: string;
    testerAccountId?: string;
    changelog: ChangelogEntry[];
    comments: JiraComment[];
  }[];
  statuses: Map<string, JiraStatus>;
  from: Date; // timeline start
  to: Date; // timeline end
}

type Issue = JiraEvidenceInput['issues'][number];

/** A status change you made, before it becomes evidence. */
interface Transition {
  historyId: string;
  itemIndex: number;
  at: Date;
  fromName: string;
  to: JiraStatus;
}

/** Your comments and status changes on the issues, as evidence (estimation.md, Step 1). */
export function evidenceFromJira(input: JiraEvidenceInput): Evidence[] {
  return input.issues.flatMap((issue) => [
    ...commentEvidence(issue, input),
    ...transitionEvidence(issue, input),
  ]);
}

function inRange(at: Date, from: Date, to: Date): boolean {
  return at.getTime() >= from.getTime() && at.getTime() < to.getTime();
}

function commentEvidence(issue: Issue, input: JiraEvidenceInput): Evidence[] {
  return issue.comments
    .filter(
      (comment) =>
        comment.authorAccountId === input.accountId &&
        inRange(comment.created, input.from, input.to),
    )
    .map((comment) => ({
      id: `jira:${issue.key}:comment:${comment.id}`,
      issueKey: issue.key,
      at: comment.created,
      kind: 'jira-comment' as const,
      label: 'Commented in Jira',
    }));
}

function transitionEvidence(issue: Issue, input: JiraEvidenceInput): Evidence[] {
  const asTester = issue.testerAccountId === input.accountId;
  const mine = myTransitions(issue, input);
  const inside = mine.filter((transition) => inRange(transition.at, input.from, input.to));
  // Only the latest change before the timeline matters: if it started the work, the work was
  // still going on when the timeline begins; anything else means it wasn't.
  const before = mine
    .filter((transition) => transition.at.getTime() < input.from.getTime())
    .reduce<Transition | null>(
      (latest, transition) =>
        latest === null || transition.at.getTime() >= latest.at.getTime() ? transition : latest,
      null,
    );
  const carried = before !== null && !asTester && isStart(before.to) ? [before] : [];
  return [...carried, ...inside].map((transition) => ({
    id: `jira:${issue.key}:transition:${transition.historyId}:${transition.itemIndex}`,
    issueKey: issue.key,
    at: transition.at,
    kind: 'jira-transition' as const,
    transition: {
      toStatusName: transition.to.name,
      toStatusCategory: transition.to.category,
      asTester,
    },
    label: `Moved ${transition.fromName} → ${transition.to.name}`,
  }));
}

/** Your status changes on the issue whose new status is known, oldest first. */
function myTransitions(issue: Issue, input: JiraEvidenceInput): Transition[] {
  return issue.changelog
    .filter((entry) => entry.authorAccountId === input.accountId)
    .flatMap((entry) =>
      entry.items.flatMap((item, itemIndex): Transition[] => {
        const to = item.to === null ? undefined : input.statuses.get(item.to);
        if (!isStatusItem(item) || to === undefined) {
          return [];
        }
        const fromName =
          (item.from === null ? undefined : input.statuses.get(item.from)?.name) ??
          item.fromString ??
          '';
        return [{ historyId: entry.id, itemIndex, at: entry.created, fromName, to }];
      }),
    )
    .sort((a, b) => a.at.getTime() - b.at.getTime());
}

function isStatusItem(item: ChangelogEntry['items'][number]): boolean {
  return item.fieldId === 'status' || (item.fieldId === undefined && item.field === 'status');
}

/** A start anchor's status (estimation.md, Step 1), leaving out the Tester rule. */
function isStart(status: JiraStatus): boolean {
  const name = status.name.toLowerCase();
  return (
    status.category === 'indeterminate' && !NOT_STARTED_WORDS.some((word) => name.includes(word))
  );
}
