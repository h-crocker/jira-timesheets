import type { Touch } from './anchors';
import { REVIEW_DEFAULT_MINUTES, REVIEW_MAX_MINUTES, REVIEW_MIN_MINUTES } from './constants';
import { snapBack, type Timeline } from './timeline';
import type { Evidence } from './types';

export interface Claims {
  /** Claimed slot index → the ticket that claimed it. */
  owners: Map<number, string>;
  /** Evidence id → the slots it claimed (only evidence that claimed something). */
  claimedBy: Map<string, number[]>;
}

/** Reviews and touches are processed by time, then issue key, then id. */
function compareEvidence(a: Evidence, b: Evidence): number {
  return (
    a.at.getTime() - b.at.getTime() ||
    a.issueKey.localeCompare(b.issueKey, 'en') ||
    a.id.localeCompare(b.id, 'en')
  );
}

/** A review session's start: its first comment or the default length, kept within the limits. */
export function reviewStart(review: Evidence): Date {
  const minute = 60000;
  const end = review.at.getTime();
  let start = review.startedAt?.getTime() ?? end - REVIEW_DEFAULT_MINUTES * minute;
  if (end - start < REVIEW_MIN_MINUTES * minute) {
    start = end - REVIEW_MIN_MINUTES * minute;
  } else if (end - start > REVIEW_MAX_MINUTES * minute) {
    start = end - REVIEW_MAX_MINUTES * minute;
  }
  return new Date(start);
}

/** The timeline slots a review session overlaps, or the slot its end snaps back to. */
export function reviewSlots(timeline: Timeline, review: Evidence): number[] {
  const start = reviewStart(review);
  const slots: number[] = [];
  timeline.slots.forEach((slot, index) => {
    if (slot.start < review.at && start < slot.end) {
      slots.push(index);
    }
  });
  return slots.length > 0 ? slots : [snapBack(timeline, review.at)];
}

/**
 * Step 2: reviews then touches, each in order, claim the free slots they cover. A slot is
 * claimed at most once.
 */
export function claimSlots(
  timeline: Timeline,
  free: Set<number>,
  reviews: Evidence[],
  touches: Touch[],
): Claims {
  const claims: Claims = { owners: new Map(), claimedBy: new Map() };
  const claim = (evidence: Evidence, slots: number[]) => {
    const taken = slots.filter((slot) => free.has(slot) && !claims.owners.has(slot));
    for (const slot of taken) {
      claims.owners.set(slot, evidence.issueKey);
    }
    if (taken.length > 0) {
      claims.claimedBy.set(evidence.id, taken);
    }
  };

  for (const review of [...reviews].sort(compareEvidence)) {
    claim(review, reviewSlots(timeline, review));
  }
  for (const touch of [...touches].sort((a, b) => compareEvidence(a.evidence, b.evidence))) {
    claim(touch.evidence, touch.slots);
  }
  return claims;
}
