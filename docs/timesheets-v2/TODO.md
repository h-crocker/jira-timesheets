# Timesheets v2: to-do

The single list of what's done and what's left. **Implementers** tick a task (`[x]`) as soon as it's
finished. **The coordinator** sets each phase's status (`todo` → `in progress` → `done`) and fills in
the note after the phase is verified and committed. Nobody else edits this file.

Branch: `timesheet-improvements`. One commit per phase: `Phase NN: <title>`.

## Phase 01: Test baseline · status: done

- [x] 01.1 Fix the time-zone-dependent GitHub test
- [x] 01.2 Add `npm run test:tz`
- [x] 01.3 Make every test pass in all three zones

Note: GitHub spec window pinned to UTC; `npm run test:tz` added; 183 tests green in UTC, London and New York.

## Phase 02: Check tooling · status: done

- [x] 02.1 Style lint that forbids raw colours
- [x] 02.2 Playwright with the mocks
- [x] 02.3 Layout and accessibility helpers
- [x] 02.4 A smoke test of today's app
- [x] 02.5 `npm run check`

Note: Style lint, Playwright smoke test (3 expected failures across 6 projects) and `npm run check` added; all gates green.

## Phase 03: Settings model v2 · status: done

- [x] 03.1 New fields
- [x] 03.2 Loading old settings
- [x] 03.3 Validation
- [x] 03.4 Meeting mapping helpers

Note: 5 new settings fields with safe old-settings loading, validateSettings and meeting-mapping helpers; 220 tests green in all zones.

## Phase 04: Design foundation · status: done

- [x] 04.1 Tokens
- [x] 04.2 Base and primitives
- [x] 04.3 Icons
- [x] 04.4 Theme
- [x] 04.5 Dialog component
- [x] 04.6 Budget

Note: Tokens, base, primitives, icon sprite, theme service and dialog component added; smoke markers narrowed to phone projects (a11y marker kept); 236 tests green.

## Phase 05: Week calendar · status: done

- [x] 05.1 Types and pure geometry
- [x] 05.2 Rendering
- [x] 05.3 Pointer interaction
- [x] 05.4 Keyboard and announcements
- [x] 05.5 Showcase page

Note: Week calendar component with drag/resize, keyboard and announcements, plus showcase page; event-chip CSS moved to _components.scss to stay under the 4kB budget; 269 tests green.

## Phase 06: App shell and home · status: done

- [x] 06.1 Routing and shell
- [x] 06.2 Header
- [x] 06.3 Home content
- [x] 06.4 Loading without lag
- [x] 06.5 Time-zone banner
- [x] 06.6 Retire the old screen
- [x] 06.7 Calendar checks

Note: App shell, home page, week nav/summary, week cache and time-zone service; calendar CSS restored to its component file (anyComponentStyle 4→5 kB); e2e made robust (workers:3, retries:1); 289 tests green.

## Phase 07: Settings dialog · status: done

- [x] 07.1 The dialog
- [x] 07.2 Connections
- [x] 07.3 Working week, tickets, appearance
- [x] 07.4 Meeting tickets
- [x] 07.5 Wire it up

Note: Settings dialog (lazy-loaded, segmented + ticket-input components, connections/working week/meeting tickets), wired into the shell; 307 tests green. Review fixes after phase 12: calendar drag/draw/keyboard, week navigation and target, settings dialog rendering and Test connection.

## Phase 08: Safe, parallel Jira writes · status: done

- [x] 08.1 Worklog writes with safe parameters
- [x] 08.2 Mock support
- [x] 08.3 The queue

Note: Worklog create/update/delete with adjustEstimate=leave and notifyUsers=false, mock PUT/writes/lockIssue/failNext, saveChanges queue per D23; only network errors are retried.

## Phase 09: Jira evidence · status: done

- [x] 09.1 Estimation types
- [x] 09.2 Jira reads
- [x] 09.3 Mapping to evidence
- [x] 09.4 Mock

Note: Estimation types, Jira profile/statuses/touched issues/changelog/comments, evidenceFromJira; JQL dates widened a day each side for the profile's zone.

## Phase 10: GitHub evidence · status: done

- [x] 10.1 Fetch more
- [x] 10.2 Mapping to evidence
- [x] 10.3 Mock

Note: Pushes, comment-only PRs (D10), review start times, merges by you; evidenceFromGithub; mock events, merged_by and a second organisation.

## Phase 11: Microsoft 365 (Outlook and Teams) · status: done

- [x] 11.1 Sign-in
- [x] 11.2 Graph reads
- [x] 11.3 Mock Graph server
- [x] 11.4 Settings wiring
- [x] 11.5 Budget

Note: MSAL 4 sign-in (lazy), Graph calendar and Teams reads (no message text kept, D7), mock Graph server on 3002, Microsoft settings wired; Graph times trimmed to milliseconds.

## Phase 12: The estimate · status: done

- [x] 12.1 Write the contract tests first
- [x] 12.2 Timeline and slots
- [x] 12.3 Classify, claims and spans
- [x] 12.4 Estimate, no evidence and blocks
- [x] 12.5 All examples pass

Note: Timeline, classification, claims, spans and the estimate; all 12 worked examples pass in three zones.

## Phase 13: Wizard shell and step 1 (Time off) · status: done

- [x] 13.1 Draft
- [x] 13.2 Store
- [x] 13.3 Loading evidence
- [x] 13.4 Page, header, stepper, panel, preview
- [x] 13.5 Step 1: Time off

Note: Wizard page, stepper, per-week draft, evidence loading with source statuses, step 1 time off with Outlook out-of-office suggestions; 593 tests green.

## Phase 14: Step 2, Meetings · status: done

- [x] 14.1 Meeting rows
- [x] 14.2 Meeting blocks
- [x] 14.3 The step
- [x] 14.4 Preview

Note: Meeting rows from Outlook with D16 defaults, rounding, trimming, ticket check and remembered tickets (D17); meetings editable in the preview.

## Phase 15: Step 3, General work · status: done

- [x] 15.1 Teams bursts
- [x] 15.2 Other work
- [x] 15.3 The step

Note: Teams bursts (D19, no message text, D7) and other work by form or by drawing; general items editable in the preview.

## Phase 16: Step 4, Ticket work · status: done

- [x] 16.1 Estimate input
- [x] 16.2 Ticket cards
- [x] 16.3 The step
- [x] 16.4 Editing in the preview

Note: Ticket cards, estimate in the preview, exclude/link/pin/clear; every free slot accounted for.

## Phase 17: Step 5, Review and save · status: done

- [x] 17.1 Changes
- [x] 17.2 Week checks
- [x] 17.3 The step
- [x] 17.4 Saving

Note: Changes list, week checks, save dialog with progress and retry; save blocked without a leave ticket (D20); nothing with an empty ticket is ever sent; a partial save can't write twice.

## Phase 18: Remove the old app and update the docs · status: done

- [x] 18.1 Delete the old planner and UI
- [x] 18.2 Old settings fields
- [x] 18.3 Style lint list empty
- [x] 18.4 README
- [x] 18.5 Old plan docs

Note: Old planner and UI removed, old settings fields dropped (old saved settings still load), README rewritten; dumb-components spec kept as the v2 guard.

## Phase 19: End-to-end flow and polish · status: done

- [x] 19.1 The full journey
- [x] 19.2 Robustness
- [x] 19.3 Every screen, every size
- [x] 19.4 Fix what fails

Note: Full journey, robustness and every-screen checks added; no app changes needed; 739 tests in three zones, 254 e2e passed.

## Phase 20: Remove Microsoft 365 · status: done

- [x] 20.1 Services, mock and dependency
- [x] 20.2 Settings
- [x] 20.3 Evidence and estimation
- [x] 20.4 Wizard
- [x] 20.5 Tests and docs
- [x] 20.6 Budget

Note: Graph, MSAL, the Graph mock, Teams bursts, out-of-office suggestions and meeting mappings removed; draft version 2; the last meeting-model clean-up of 20.4 is done in phase 21 with the schedule.

## Phase 21: Scheduled meetings · status: done

- [x] 21.1 Model and settings
- [x] 21.2 Pure helpers
- [x] 21.3 Draft
- [x] 21.4 Step 2
- [x] 21.5 The meeting form
- [x] 21.6 Schedule page
- [x] 21.7 End-to-end

Note: Recurring meetings (daily, weekly, every 2 or 4 weeks, monthly by nth weekday or date) on a Schedule page and in step 2, all ticked; a series can't be turned into a one-off.
