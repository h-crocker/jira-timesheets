# Phase 12: The estimate

**Goal.** `estimateTicketTime` exactly as `estimation.md` specifies, proven by its worked examples.

**Read first.** `docs/timesheets-v2/estimation.md` (all of it), `src/app/estimation/types.ts`,
`src/app/estimation/constants.ts`, `src/app/services/schedule-time.ts` (`workIntervals`,
`lunchBreak`).

**Dependencies allowed.** None.

## Tasks

### 12.1 Write the contract tests first

`src/app/estimation/estimate.spec.ts`: one test per worked example (1–12), named
`example N: <title>`, inputs and expected blocks exactly as written. Add a small helper to build
dates (`at(dayOffset, 'HH:mm')` from `new Date(2026, 5, 15)`) and to print blocks as
`KEY Ddd HH:mm–HH:mm (confidence)` so failures are readable. Run them and watch them fail.

### 12.2 Timeline and slots

First narrow the settings parameter of `workIntervals`, `lunchBreak` and `daySlot` in
`src/app/services/schedule-time.ts` to `Pick<UserSettings, 'startTime' | 'hoursPerDay' | 'lunchMinutes'>`
(a type-only change; existing callers still compile), so the estimation module can call them with
its own settings.

`src/app/estimation/timeline.ts`: build the timeline (Step 0) and `snapBack(time)`,
`snapForward(time)`, `slotIndexOf`, `isInWeek`, `isFree`. Unit tests for snapping inside a slot,
in lunch, in the evening, on a weekend, before and after the timeline.

### 12.3 Classify, claims and spans

`src/app/estimation/anchors.ts` (Step 1 and Step 3) and `src/app/estimation/claims.ts` (Step 2),
each with unit tests: the classification table row by row; review clamping (10, 30, 130 minutes;
no comments; evening review); touches never taking a claimed slot; spans closing after a finish
anchor.

### 12.4 Estimate, no evidence and blocks

`src/app/estimation/estimate.ts` (Steps 4–6). Unit tests for reach (inside a span, before with cap,
after with cap, a middle anchor not reaching outside its span), cost, each tie-break, block joining
across lunch, confidence and `evidenceIds`.

### 12.5 All examples pass

Make every contract test pass without editing it. If one can't pass because the rules and the
example disagree, stop and report `BLOCKED` with the example, your computed result and which rule
gives it.

## Done when

- [ ] All 12 example tests pass unchanged, in all three time zones (`npm run test:tz`).
- [ ] The estimation folder has no Angular imports, no `Math.random`, no `Date.now()`/`new Date()`
      without arguments.
- [ ] `npm run check` passes.
