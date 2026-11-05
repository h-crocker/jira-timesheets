# Estimating ticket time

This is the contract for `src/app/estimation/estimate.ts`. It is fully decided: implement it exactly.
If something here seems wrong or doesn't cover a case, **stop and report it**. Don't change a rule,
a constant or a worked example to make an implementation pass.

## What it does

Given a week's free working time and the evidence of what you did (commits, pushes, pull requests,
reviews, comments, status changes, Teams messages that name a ticket), it proposes which ticket
each free 15-minute slot of the week belongs to. It never touches time that is already decided
(existing worklogs, leave, meetings, general work, blocks you placed yourself). It fills every
free slot: with a ticket when some evidence reaches it, otherwise with the general work ticket,
marked "no evidence".

The idea in one paragraph: each piece of evidence pulls nearby time towards its ticket. Work
evidence (a commit) pulls mostly the time **before** it; starting evidence (moving a ticket to In
Progress) pulls mostly the time **after** it; finishing evidence (opening a pull request, moving a
ticket on) pulls the time before it and only a little after. Between two pieces of evidence for
the same ticket, with nothing finished in between, the ticket is "in progress" and owns the gap
unless other evidence is closer. Short, precise things (reviews, comments, pushes) are placed
first at the times they happened.

## The function

```ts
// src/app/estimation/types.ts
export type EvidenceKind =
  | 'commit' // GitHub: a commit you authored on a pull request (author date)
  | 'push' // GitHub: you pushed to a pull request's branch (includes rebases and merges)
  | 'pr-opened' // GitHub: you opened the pull request
  | 'pr-merged' // GitHub: you merged the pull request
  | 'review' // GitHub: you submitted a review (any state); see startedAt
  | 'pr-comment' // GitHub: a comment of yours that isn't part of a review you submitted
  | 'jira-comment' // Jira: a comment you wrote
  | 'jira-transition' // Jira: a status change you made; see transition
  | 'teams-message'; // Teams: a message you sent that names this ticket

export interface Evidence {
  id: string; // unique and stable, e.g. "gh:acme/web#212:commit:<sha>"
  issueKey: string; // never empty: callers map unlinked pull requests first
  at: Date;
  kind: EvidenceKind;
  /** review only: your first comment in that review, if any. */
  startedAt?: Date;
  /** jira-transition only. */
  transition?: {
    toStatusName: string;
    toStatusCategory: 'new' | 'indeterminate' | 'done';
    /** You were the ticket's Tester (the Tester field is you). */
    asTester: boolean;
  };
  label: string; // for the UI, e.g. "Commit · card list skeleton"
  url?: string;
}

export interface TimeBlock {
  start: Date;
  end: Date;
}

export interface EstimateInput {
  /** Monday 00:00 local time of the week being filled. */
  weekStart: Date;
  settings: {
    startTime: string; // "HH:mm", a multiple of 15 minutes
    hoursPerDay: number; // a multiple of 0.25
    lunchMinutes: number; // a multiple of 15
    workDays: number[]; // ISO weekdays, 1 = Monday
    generalIssueKey: string; // may be ''
  };
  /** Evidence from the timeline (see below); evidence outside it is allowed. */
  evidence: Evidence[];
  /** Everything already decided: existing worklogs, leave, meetings, general work, pinned blocks. */
  fixed: TimeBlock[];
  /** Tickets the user unticked in the Ticket work step; their evidence is ignored. */
  excludedIssueKeys: string[];
}

export interface EstimatedBlock {
  issueKey: string;
  start: Date;
  end: Date;
  confidence: 'evidence' | 'estimated' | 'none';
  /** Ids of evidence whose own slot or claimed slots fall inside this block. */
  evidenceIds: string[];
}

// src/app/estimation/estimate.ts
export function estimateTicketTime(input: EstimateInput): EstimatedBlock[];
```

The function is pure: no Angular, no `Date.now()`, no I/O. Output is sorted by `start`.

## Constants

Export these from `src/app/estimation/constants.ts` and use them by name.

```ts
export const SLOT_MINUTES = 15;

/** How strongly each class of evidence pulls time before and after it (lower pulls harder). */
export const BEFORE_WEIGHT = { start: 2, work: 1, finish: 1 } as const;
export const AFTER_WEIGHT = { start: 1, work: 2, finish: 4 } as const;

/** How many slots a span's first anchor reaches back, and its last anchor reaches forward. */
export const BEFORE_CAP = { start: 16, work: 16, finish: 16 } as const;
export const AFTER_CAP = { start: 30, work: 8, finish: 2 } as const;

/** Reviews: default length with no comments, and limits. */
export const REVIEW_DEFAULT_MINUTES = 30;
export const REVIEW_MIN_MINUTES = 15;
export const REVIEW_MAX_MINUTES = 90;

/**
 * A status in Jira's In Progress category whose name contains one of these (case-insensitive)
 * means waiting or handed over, not started.
 */
export const NOT_STARTED_WORDS = [
  'review',
  'test',
  'qa',
  'verif',
  'block',
  'wait',
  'hold',
  'ready',
  'done',
  'deploy',
  'release',
] as const;

/** Days of evidence context either side of the week. */
export const CONTEXT_DAYS = 7;
```

## Step 0: the timeline and slots

1. The **timeline** covers every working day (ISO weekday in `settings.workDays`) from
   `addDays(weekStart, −CONTEXT_DAYS)` up to but not including `addDays(weekStart, 7 + CONTEXT_DAYS)`
   (calendar days with `addDays` from `schedule-time.ts`, not milliseconds, so daylight-saving
   changes don't shift it): the previous week, the week, and the next week.
2. Each working day's working time is the existing `workIntervals(…)` from
   `src/app/services/schedule-time.ts`: from `startTime`, `hoursPerDay` hours of work with the
   lunch break inserted where `lunchBreak(…)` puts it. Cut each interval into 15-minute **slots**
   from its start.
3. Number every slot of the timeline in time order from 0. That number is the slot's **index**.
   Distance between two slots is the difference of their indexes, so nights, weekends and lunch
   don't count, and Friday's last slot is next to Monday's first.
4. A slot is **in the week** when it falls inside `[weekStart, weekStart + 7 days)`.
5. A slot is **free** when it is in the week and doesn't overlap any `fixed` block (overlap means
   the open intervals intersect; touching ends don't overlap).
6. **Snapping a time to a slot**: if the time lies inside a slot `[s, s + 15 min)`, it's that slot.
   Otherwise it snaps **back** to the last slot that ends at or before it, or **forward** to the
   first slot that starts at or after it, depending on the rule using it. A time before the whole
   timeline snaps to slot 0; a time after it snaps to the last slot.

## Step 1: classify evidence

Ignore evidence whose `issueKey` is in `excludedIssueKeys`.

| Evidence                                                                                      | Becomes                                    | Snaps   |
| --------------------------------------------------------------------------------------------- | ------------------------------------------ | ------- |
| `commit`                                                                                      | anchor, class **work**                     | back    |
| `pr-opened`                                                                                   | anchor, class **finish**                   | back    |
| `jira-transition`, not `asTester`, to category `indeterminate`, name has no NOT_STARTED_WORDS | anchor, class **start**                    | forward |
| any other `jira-transition` (including every transition made as Tester)                       | anchor, class **finish**                   | back    |
| `review`                                                                                      | review session (Step 2)                    | –       |
| `jira-comment`, `pr-comment`                                                                  | touch: its slot **and the slot before it** | back    |
| `push`, `pr-merged`, `teams-message`                                                          | touch: its slot                            | back    |

## Step 2: precise claims

Precise claims take free slots before any estimating. A claimed slot is never claimed twice.

Ordering: reviews and touches are processed by `at`, earliest first; equal `at` → issue key
alphabetically (`localeCompare(…, 'en')`) → `id` alphabetically.

1. **Review sessions**, in that order. The session ends at
   `at`. It starts at `startedAt` if given, else `at − REVIEW_DEFAULT_MINUTES`. If it is shorter
   than `REVIEW_MIN_MINUTES`, start it `REVIEW_MIN_MINUTES` before `at`; if longer than
   `REVIEW_MAX_MINUTES`, start it `REVIEW_MAX_MINUTES` before `at`. It claims every free slot that
   overlaps `[start, at)`. If it overlaps no slot of the timeline at all (for example an evening
   review), it claims the slot `at` snaps back to, if free.
2. **Touches**, in that order: each claims its slot(s) from the table, if free and unclaimed.

## Step 3: spans

For each ticket, take its anchors (start, work and finish evidence only) ordered by slot index,
then by `at`, then by class (start before work before finish). Walk them in that order:

- the first anchor opens a span;
- each following anchor joins the current span;
- a **finish** anchor joins the current span and then closes it; the next anchor opens a new span.

A span runs from its first anchor's slot to its last anchor's slot, inclusive.

## Step 4: estimate the remaining free slots

For every free, unclaimed slot `s`, look at every anchor `a` (slot `p`, class `c`) in span `S`:

- **Reach.** `a` reaches `s` when `s` is inside `S`; or `s` is before `S`, `a` is `S`'s first
  anchor and `S.first − s ≤ BEFORE_CAP[c]`; or `s` is after `S`, `a` is `S`'s last anchor and
  `s − S.last ≤ AFTER_CAP[c]`.
- **Cost.** If `s ≤ p`: `(p − s) × BEFORE_WEIGHT[c]`. If `s > p`: `(s − p) × AFTER_WEIGHT[c]`.

The slot goes to the ticket of the reaching anchor with the lowest cost. Ties, in this order:

1. an anchor at or after the slot (`p ≥ s`) beats one before it;
2. class: work beats finish beats start;
3. issue key: the one that sorts first with `a.localeCompare(b, 'en')` wins.

## Step 5: no evidence

Free slots that no anchor reaches go to `settings.generalIssueKey` with confidence `none`. If it
is empty, they're left out of the result (they show as unlogged).

## Step 6: blocks

Join slots into blocks: consecutive slots (one ends where the next starts, so lunch and nights
split blocks) with the same issue key and the same "no evidence or not". A block's confidence is
`none` for no-evidence slots, otherwise `evidence` if it contains a claimed slot or the own slot
of one of its ticket's anchors, otherwise `estimated`.

`evidenceIds` lists that ticket's evidence that **lands in** the block, ordered by `at` then `id`:
an anchor lands in the block when its snapped slot is inside it; a review or touch lands in it when
any slot it claimed is inside it. A review or touch that claimed nothing (its slots were taken)
lands nowhere. No-evidence blocks have `[]`. Only examples 3 and 5 check `evidenceIds`; the other
examples don't assert it.

## Worked examples (contract tests)

Put each example in `src/app/estimation/estimate.spec.ts` as its own test, named after the example,
with exactly these inputs and expected blocks. **Don't edit an example to make it pass.** If one
seems wrong, stop and report it.

Shared setup for every example unless it says otherwise:

- `weekStart` = Monday 15 June 2026, 00:00 local time (built with `new Date(2026, 5, 15)`, so the
  tests pass in every time zone; no daylight-saving change falls in the timeline).
- Settings: `startTime "09:00"`, `hoursPerDay 7.5`, `lunchMinutes 60`, `workDays [1,2,3,4,5]`,
  `generalIssueKey "GEN-1"`. Lunch is 12:45–13:45, so each day has 30 slots: 15 from 09:00 to
  12:45 and 15 from 13:45 to 17:30. In the week, Monday's slots are 0–29 relative to the week
  (Tuesday 30–59 and so on); the previous Friday's are −30 to −1.
- "Only Monday is free": `fixed` contains one block per day covering 09:00–17:30 on Tuesday to
  Friday of the week.
- All times are local wall-clock times. Blocks are listed as `ticket start–end (confidence)`.
- `excludedIssueKeys` is empty.

### 1. One ticket through the day

Only Monday is free. Evidence, all on WEB-1, Monday: moved to "In Progress" (category
`indeterminate`) at 09:40; commits at 11:10 and 15:20; pull request opened at 16:05.

Expected:

- WEB-1 09:00–12:45 (evidence)
- WEB-1 13:45–16:45 (evidence)
- GEN-1 16:45–17:30 (none)

Why: In Progress snaps to the 09:30 slot and reaches back 2 slots; the span runs to the pull
request (16:00 slot); a finish anchor reaches only 2 slots after (to 16:45).

### 2. Picked up the next ticket before moving it to In Progress

Only Monday is free. WEB-1: commit 10:10, pull request opened 11:20. WEB-2: moved to "In
Progress" 15:05, commit 16:50.

Expected:

- WEB-1 09:00–12:00 (evidence)
- WEB-2 12:00–12:45 (estimated)
- WEB-2 13:45–17:30 (evidence)

Why: after WEB-1's pull request (slot 9) its finish anchor reaches slots 10–11 at cost 4 and 8;
WEB-2's In Progress (slot 20) reaches back at cost `(20 − s) × 2`, which wins from slot 12.

### 3. Interruptions: a comment, a rebase push and a review

Only Monday is free. Evidence ids in brackets. WEB-2: moved to "In Progress" 09:05 [a], commits
11:40 [b] and 16:20 [c]. WEB-3: Jira comment 10:35 [d]. WEB-1: push 14:10 [e]. API-7: review
submitted 15:35 with your first review comment at 15:10 [f].

Expected (with `evidenceIds`):

- WEB-2 09:00–10:15 (evidence) [a]
- WEB-3 10:15–10:45 (evidence) [d]
- WEB-2 10:45–12:45 (evidence) [b]
- WEB-2 13:45–14:00 (estimated) []
- WEB-1 14:00–14:15 (evidence) [e]
- WEB-2 14:15–15:00 (estimated) []
- API-7 15:00–15:45 (evidence) [f]
- WEB-2 15:45–17:30 (evidence) [c]

### 4. Splitting the gap between two tickets

Only Monday is free. WEB-1: commit 10:10. WEB-4: commit 12:10.

Expected:

- WEB-1 09:00–10:45 (evidence)
- WEB-4 10:45–12:45 (evidence)
- WEB-4 13:45–15:15 (estimated)
- GEN-1 15:15–17:30 (none)

Why: between slot 4 and slot 12, WEB-1 costs `(s − 4) × 2` and WEB-4 costs `12 − s`; WEB-4 wins
from slot 7. WEB-4's work anchor reaches 8 slots after it (to 15:15); nothing reaches further.

### 5. Monday morning carries on from last Friday

Only Monday is free. Evidence ids in brackets. WEB-5: commit on the **previous Friday** (12 June)
at 16:40 [g]. WEB-6: moved to "In Progress" Monday 11:00 [h], commit Monday 15:00 [i].

Expected (with `evidenceIds`):

- WEB-5 09:00–09:30 (estimated) []
- WEB-6 09:30–12:45 (evidence) [h]
- WEB-6 13:45–17:15 (evidence) [i]
- GEN-1 17:15–17:30 (none) []

Why: last Friday's commit is slot −4. At Monday slot 2 both cost 12; the tie goes to the anchor
after the slot (WEB-6). WEB-6's last commit (slot 20) reaches 8 slots after it, to slot 28.

### 6. Testing a ticket, around a meeting

Only Monday is free, plus `fixed` has a meeting Monday 09:30–09:45. APP-9 (you are its Tester):
Jira comment 11:05; transition "In Test" → "Done" (category `done`, `asTester: true`) at 11:20.
WEB-7: commit 15:30.

Expected:

- APP-9 09:00–09:30 (estimated)
- APP-9 09:45–12:00 (evidence)
- WEB-7 12:00–12:45 (estimated)
- WEB-7 13:45–17:30 (evidence)

Why: the comment claims 10:45 and 11:00 first. The transition is a finish anchor (made as Tester)
in slot 9: it reaches back over the morning and 2 slots after.

### 7. In progress across days

`fixed` covers Thursday and Friday 09:00–17:30, plus a meeting Tuesday 10:00–11:00. WEB-8: moved
to "In Progress" Monday 09:00; commit Wednesday 16:00. No other evidence.

Expected:

- WEB-8 Mon 09:00–12:45 (evidence)
- WEB-8 Mon 13:45–17:30 (estimated)
- WEB-8 Tue 09:00–10:00 (estimated)
- WEB-8 Tue 11:00–12:45 (estimated)
- WEB-8 Tue 13:45–17:30 (estimated)
- WEB-8 Wed 09:00–12:45 (estimated)
- WEB-8 Wed 13:45–17:30 (evidence)

### 8. A weekend commit

`fixed` covers Monday to Thursday 09:00–17:30. WEB-12: commit on **Saturday** 20 June at 11:00.

Expected:

- GEN-1 Fri 09:00–12:15 (none)
- WEB-12 Fri 12:15–12:45 (estimated)
- WEB-12 Fri 13:45–17:30 (evidence)

Why: a work anchor snaps back to Friday's last slot and reaches 16 slots before it.

### 9. Excluding a ticket

Example 2 again with `excludedIssueKeys: ["WEB-2"]`.

Expected:

- WEB-1 09:00–12:00 (evidence)
- GEN-1 12:00–12:45 (none)
- GEN-1 13:45–17:30 (none)

### 10. Reviews: default length and the 90-minute limit

Only Monday is free. API-7: review submitted 10:35, no review comments. API-8: review submitted
15:10, first review comment at 13:00.

Expected:

- GEN-1 09:00–10:00 (none)
- API-7 10:00–10:45 (evidence)
- GEN-1 10:45–12:45 (none)
- API-8 13:45–15:15 (evidence)
- GEN-1 15:15–17:30 (none)

Why: API-7's session is 10:05–10:35, overlapping three slots. API-8's would be 130 minutes, so it
starts 90 minutes before 15:10, at 13:40, and overlaps the slots from 13:45 to 15:00.

### 11. Nothing free

`fixed` covers Monday to Friday 09:00–17:30. Evidence as in example 1. Expected: `[]`.

### 12. No general ticket

Example 4 with `generalIssueKey: ""`. Expected: example 4 without the GEN-1 block.

## Must not

- No randomness, no `Math.random`, no hashing to spread tickets around.
- No rounding other than the 15-minute slots described here.
- No reading settings, services or the clock inside the estimation module.
- Don't reorder the steps (claims, then spans, then estimate, then no evidence).
