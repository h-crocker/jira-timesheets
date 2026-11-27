# Phase 16: Step 4, Ticket work

> **Superseded in part:** Teams message evidence is removed by phase 20.

**Goal.** Show the estimated ticket time with the evidence behind it, and let you correct it: drop
a ticket, link a pull request, drag blocks, add time to a ticket with no activity.

**Read first.** `docs/timesheets-v2/mockup.html` ("4 Ticket work"), `docs/timesheets-v2/estimation.md`
("What it does"), `docs/timesheets-v2/decisions.md` (D12, D13, D21, D24), `src/app/wizard/*`,
`src/app/estimation/*`.

**Dependencies allowed.** None.

## Tasks

### 16.1 Estimate input

Pure `buildEstimateInput(...)` in `src/app/wizard/ticket-work.ts`:

- `fixed`: every block from the earlier layers (existing worklogs as edited, leave, meetings,
  general work), pinned blocks and `cleared` ranges.
- `evidence`: Jira evidence; GitHub evidence; for each unlinked pull request,
  `evidenceForPull(pull, prLinks[repo#n] ?? generalIssueKey)` (skip the pull if that's empty);
  and one `teams-message` evidence per
  message that names a valid key (on its first key).
- `excludedIssueKeys` from the draft; settings from the user's settings.

Estimate blocks become preview items: `kind: 'review'` when the block's `evidenceIds` is non-empty
and every one is a review, `'none'` for no-evidence blocks, otherwise `'ticket'`; `estimated: true` when confidence is
`estimated`.

### 16.2 Ticket cards

Pure `buildTicketCards(...)`: one card per ticket with evidence in the week or estimate/pinned
blocks in the week, sorted by minutes this week (most first). Each: key, summary, role ("Tester"
if the Tester field is you, "Reviewer" if all its evidence is reviews or pull request comments,
else "Developer"), total, minutes per day, minutes already logged this week before the wizard, the
week's evidence in time order (first 6, then **Show all**), and the "Why this estimate?" text (this wording is the one to use; the mockup shows it filled in):
"Based on: <up to 4 anchor labels with day and time>. Free time goes to the ticket whose evidence
is nearest; striped blocks had no evidence."

### 16.3 The step

`app-ticket-work-step` as in the mockup: the summary card ("<total> on N tickets, filling the rest
of your week." and "<time> with no evidence went to <general ticket> (striped)."), ticket cards with
**Include this ticket** (unticking adds to `excludedIssueKeys`), "No ticket" cards for unlinked pull
requests with a ticket input (writes `prLinks`) and "Until linked, its time goes to <general
ticket>", and the folded "In progress with no activity this week" list with **Add time** (opens
`app-work-form` with the ticket filled in; adds a pinned block).

### 16.4 Editing in the preview

From this step the preview is editable and `creatable`:

- Dragging or resizing an estimate block replaces it with a pinned block at the new time (same
  ticket, kind and comment; a no-evidence block becomes kind `general` with comment "General
  work"); the estimate re-runs around it.
- Deleting an estimate block adds its time to `cleared`.
- Dragging, resizing or deleting an existing worklog writes `existingEdits` (D21); its item gets
  state `edited` or `deleted`.
- Drawing a block opens `app-work-form` with the ticket field required; the result is pinned.
- Overrides for leave, meeting and general items work as in the earlier steps.

## Tests

Input building: a linked PR's evidence goes to the linked key, an unlinked one to the general
ticket; excluded tickets dropped; Teams evidence only for valid keys. Cards: role rules; sorting;
per-day minutes. Editing: dragging an estimate creates a pinned block and the new estimate doesn't
overlap it; deleting an estimate leaves the time empty; editing an existing worklog marks it edited.
e2e with mocks: exclude a ticket and see its blocks go; link the unlinked PR; drag a block;
`checkScreen` in all six projects.

## Done when

- [ ] Matches the mockup; keyboard-only use works (including moving a block with the keyboard).
- [ ] Every free slot of the week is either estimated, no-evidence or deliberately cleared.
- [ ] `npm run check` passes.
