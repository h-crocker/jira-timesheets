import { type Anchor, buildSpans, classifyEvidence, type Span } from './anchors';
import { claimSlots } from './claims';
import { AFTER_CAP, AFTER_WEIGHT, BEFORE_CAP, BEFORE_WEIGHT } from './constants';
import { buildTimeline, isFree, type Timeline } from './timeline';
import type { EstimateInput, EstimatedBlock, Evidence } from './types';

/** Ties between equally cheap anchors: work beats finish beats start. */
const CLASS_RANK = { work: 0, finish: 1, start: 2 } as const;

/** Whether `anchor` of `span` reaches slot `s` (Step 4). */
export function reaches(span: Span, anchor: Anchor, s: number): boolean {
  if (s >= span.first && s <= span.last) {
    return true;
  }
  if (s < span.first) {
    return anchor === span.anchors[0] && span.first - s <= BEFORE_CAP[anchor.anchorClass];
  }
  return (
    anchor === span.anchors[span.anchors.length - 1] &&
    s - span.last <= AFTER_CAP[anchor.anchorClass]
  );
}

/** How much it costs `anchor` to take slot `s` (Step 4). */
export function cost(anchor: Anchor, s: number): number {
  return s <= anchor.slot
    ? (anchor.slot - s) * BEFORE_WEIGHT[anchor.anchorClass]
    : (s - anchor.slot) * AFTER_WEIGHT[anchor.anchorClass];
}

/** Negative when anchor `a` wins slot `s` over `b`: cheaper, then after the slot, class, key. */
export function compareForSlot(a: Anchor, b: Anchor, s: number): number {
  return (
    cost(a, s) - cost(b, s) ||
    Number(b.slot >= s) - Number(a.slot >= s) ||
    CLASS_RANK[a.anchorClass] - CLASS_RANK[b.anchorClass] ||
    a.evidence.issueKey.localeCompare(b.evidence.issueKey, 'en')
  );
}

/** The anchor that wins slot `s`, or null when none reaches it. */
export function winningAnchor(spans: Span[], s: number): Anchor | null {
  let best: Anchor | null = null;
  for (const span of spans) {
    for (const anchor of span.anchors) {
      if (reaches(span, anchor, s) && (best === null || compareForSlot(anchor, best, s) < 0)) {
        best = anchor;
      }
    }
  }
  return best;
}

interface SlotOwner {
  issueKey: string;
  noEvidence: boolean;
  /** Claimed, or the own slot of one of the ticket's anchors. */
  isEvidence: boolean;
}

export function estimateTicketTime(input: EstimateInput): EstimatedBlock[] {
  const timeline = buildTimeline(input.weekStart, input.settings);
  const free = new Set<number>();
  timeline.slots.forEach((_, index) => {
    if (isFree(timeline, index, input.fixed)) {
      free.add(index);
    }
  });
  if (free.size === 0) {
    return [];
  }

  const { anchors, reviews, touches } = classifyEvidence(
    timeline,
    input.evidence,
    input.excludedIssueKeys,
  );
  const claims = claimSlots(timeline, free, reviews, touches);
  const spans = buildSpans(anchors);
  const anchorSlots = new Set(anchors.map((a) => `${a.evidence.issueKey} ${a.slot}`));

  const owners = new Map<number, SlotOwner>();
  for (const s of [...free].sort((a, b) => a - b)) {
    const claimedBy = claims.owners.get(s);
    const issueKey = claimedBy ?? winningAnchor(spans, s)?.evidence.issueKey;
    if (issueKey !== undefined) {
      const isEvidence = claimedBy !== undefined || anchorSlots.has(`${issueKey} ${s}`);
      owners.set(s, { issueKey, noEvidence: false, isEvidence });
    } else if (input.settings.generalIssueKey !== '') {
      owners.set(s, {
        issueKey: input.settings.generalIssueKey,
        noEvidence: true,
        isEvidence: false,
      });
    }
  }

  return toBlocks(timeline, owners, landingSlots(anchors, claims.claimedBy, input.evidence));
}

/** Each piece of evidence with the slots it lands in: an anchor's own slot, or what it claimed. */
function landingSlots(
  anchors: Anchor[],
  claimedBy: Map<string, number[]>,
  evidence: Evidence[],
): { evidence: Evidence; slots: number[] }[] {
  const landings = anchors.map((anchor) => ({ evidence: anchor.evidence, slots: [anchor.slot] }));
  for (const item of evidence) {
    const slots = claimedBy.get(item.id);
    if (slots !== undefined) {
      landings.push({ evidence: item, slots });
    }
  }
  return landings.sort(
    (a, b) =>
      a.evidence.at.getTime() - b.evidence.at.getTime() ||
      a.evidence.id.localeCompare(b.evidence.id, 'en'),
  );
}

/** Step 6: join consecutive slots with the same ticket and the same "no evidence or not". */
function toBlocks(
  timeline: Timeline,
  owners: Map<number, SlotOwner>,
  landings: { evidence: Evidence; slots: number[] }[],
): EstimatedBlock[] {
  const groups: { owner: SlotOwner; slots: number[] }[] = [];
  for (const [s, owner] of [...owners].sort(([a], [b]) => a - b)) {
    const last = groups[groups.length - 1];
    const previous = last?.slots[last.slots.length - 1];
    if (
      last !== undefined &&
      previous !== undefined &&
      last.owner.issueKey === owner.issueKey &&
      last.owner.noEvidence === owner.noEvidence &&
      timeline.slots[previous]?.end.getTime() === timeline.slots[s]?.start.getTime()
    ) {
      last.slots.push(s);
    } else {
      groups.push({ owner, slots: [s] });
    }
  }

  return groups.map(({ owner, slots }) => {
    const inBlock = new Set(slots);
    const confidence = owner.noEvidence
      ? 'none'
      : slots.some((s) => owners.get(s)?.isEvidence)
        ? 'evidence'
        : 'estimated';
    const evidenceIds = owner.noEvidence
      ? []
      : landings
          .filter(
            (landing) =>
              landing.evidence.issueKey === owner.issueKey &&
              landing.slots.some((s) => inBlock.has(s)),
          )
          .map((landing) => landing.evidence.id);
    const first = timeline.slots[slots[0] ?? 0];
    const last = timeline.slots[slots[slots.length - 1] ?? 0];
    return {
      issueKey: owner.issueKey,
      start: first?.start ?? new Date(0),
      end: last?.end ?? new Date(0),
      confidence,
      evidenceIds,
    };
  });
}
