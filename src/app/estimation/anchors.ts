import { NOT_STARTED_WORDS } from './constants';
import { snapBack, snapForward, type Timeline } from './timeline';
import type { Evidence } from './types';

export type AnchorClass = 'start' | 'work' | 'finish';

/** Evidence that pulls nearby time towards its ticket, at its snapped slot. */
export interface Anchor {
  evidence: Evidence;
  anchorClass: AnchorClass;
  slot: number;
}

/** Short, precise evidence that claims the slot(s) it happened in. */
export interface Touch {
  evidence: Evidence;
  slots: number[];
}

export interface ClassifiedEvidence {
  anchors: Anchor[];
  reviews: Evidence[];
  touches: Touch[];
}

/** A run of one ticket's anchors with nothing finished in between. */
export interface Span {
  issueKey: string;
  anchors: Anchor[];
  first: number;
  last: number;
}

const CLASS_ORDER: Record<AnchorClass, number> = { start: 0, work: 1, finish: 2 };

/** A move into In Progress made by the developer, not a handover or a wait. */
function isStartTransition(evidence: Evidence): boolean {
  const transition = evidence.transition;
  if (transition === undefined || transition.asTester) {
    return false;
  }
  const name = transition.toStatusName.toLowerCase();
  return (
    transition.toStatusCategory === 'indeterminate' &&
    !NOT_STARTED_WORDS.some((word) => name.includes(word))
  );
}

/** Step 1: sort evidence into anchors, review sessions and touches; drop excluded tickets. */
export function classifyEvidence(
  timeline: Timeline,
  evidence: Evidence[],
  excludedIssueKeys: string[],
): ClassifiedEvidence {
  const result: ClassifiedEvidence = { anchors: [], reviews: [], touches: [] };
  const anchor = (item: Evidence, anchorClass: AnchorClass, slot: number) =>
    result.anchors.push({ evidence: item, anchorClass, slot });

  for (const item of evidence) {
    if (excludedIssueKeys.includes(item.issueKey)) {
      continue;
    }
    const back = snapBack(timeline, item.at);
    switch (item.kind) {
      case 'commit':
        anchor(item, 'work', back);
        break;
      case 'pr-opened':
        anchor(item, 'finish', back);
        break;
      case 'jira-transition':
        if (isStartTransition(item)) {
          anchor(item, 'start', snapForward(timeline, item.at));
        } else {
          anchor(item, 'finish', back);
        }
        break;
      case 'review':
        result.reviews.push(item);
        break;
      case 'jira-comment':
      case 'pr-comment':
        result.touches.push({ evidence: item, slots: back > 0 ? [back - 1, back] : [back] });
        break;
      case 'push':
      case 'pr-merged':
      case 'teams-message':
        result.touches.push({ evidence: item, slots: [back] });
        break;
    }
  }
  return result;
}

/** Anchors in walking order: slot, then time, then start before work before finish. */
function compareAnchors(a: Anchor, b: Anchor): number {
  return (
    a.slot - b.slot ||
    a.evidence.at.getTime() - b.evidence.at.getTime() ||
    CLASS_ORDER[a.anchorClass] - CLASS_ORDER[b.anchorClass]
  );
}

/** Step 3: each ticket's anchors split into spans, a finish anchor closing its span. */
export function buildSpans(anchors: Anchor[]): Span[] {
  const byTicket = new Map<string, Anchor[]>();
  for (const anchor of anchors) {
    const list = byTicket.get(anchor.evidence.issueKey) ?? [];
    list.push(anchor);
    byTicket.set(anchor.evidence.issueKey, list);
  }

  const spans: Span[] = [];
  for (const [issueKey, list] of byTicket) {
    let current: Anchor[] = [];
    for (const anchor of [...list].sort(compareAnchors)) {
      current.push(anchor);
      if (anchor.anchorClass === 'finish') {
        spans.push(toSpan(issueKey, current));
        current = [];
      }
    }
    if (current.length > 0) {
      spans.push(toSpan(issueKey, current));
    }
  }
  return spans;
}

function toSpan(issueKey: string, anchors: Anchor[]): Span {
  return {
    issueKey,
    anchors,
    first: anchors[0]?.slot ?? 0,
    last: anchors[anchors.length - 1]?.slot ?? 0,
  };
}
