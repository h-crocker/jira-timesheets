# Phase 19: End-to-end flow and polish

> **Superseded in part:** the Microsoft and Teams steps of the journey change in phases 20 and 21.

**Goal.** Prove the whole journey works with the mocks, on every screen size and theme, and fix
what that turns up.

**Read first.** `docs/timesheets-v2/design.md`, `docs/timesheets-v2/decisions.md`, `e2e/`,
`playwright.config.ts`.

**Dependencies allowed.** None.

## Tasks

### 19.1 The full journey

`e2e/journey.spec.ts` (desktop-light and phone-dark projects are enough for the journey; the
screen checks run everywhere):

1. Home shows this week's mock worklogs; **Do my timesheet**.
2. Step 1: Friday afternoon off; leave appears in the preview.
3. Step 2: untick the tentative meeting; choose a ticket for the unmapped one with **Remember**.
4. Step 3: tick a Teams burst; add training with the form; draw another block.
5. Step 4: exclude one ticket; link the unlinked pull request; drag one block one hour later.
6. Step 5: untick one change; **Save N changes**; wait for "All N changes saved"; **Back to week**.
7. Home shows the new worklogs; every recorded mock write has `adjustEstimate=leave` and
   `notifyUsers=false`; no write touched a worklog that wasn't edited or deleted in the wizard.
8. Open the wizard again: the remembered ticket is filled in, and step 5 has 0 new changes for
   time already saved.

### 19.2 Robustness

- Reload in the middle of step 3: answers and step kept.
- GitHub not connected: the wizard still completes.
- Microsoft not signed in: steps 2 and 3 say "Not connected" with a button to open settings, and the
  wizard still completes.
- A locked issue in the mock: its change fails, the rest save, **Retry** works after unlocking.

### 19.3 Every screen, every size

`checkScreen` on: home, home not set up, settings dialog, each wizard step, the save dialog, in all
six projects. Keyboard-only: complete step 2 using only the keyboard.

### 19.4 Fix what fails

Fix failures within the rules: match the mockup, follow decisions. If a fix needs a decision that
isn't written down, stop and report.

## Done when

- [ ] `npm run check` passes with all journey and screen tests.
- [ ] `docs/timesheets-v2/TODO.md` shows every phase done.
