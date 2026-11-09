# Phase 17: Step 5, Review and save

**Goal.** See every change, untick what you don't want, and save with a progress bar.

**Read first.** `docs/timesheets-v2/mockup.html` ("5 Review & save", "Saving"),
`docs/timesheets-v2/decisions.md` (D3, D4, D15, D21–D24), `src/app/wizard/*`,
`src/app/services/save-queue.ts`.

**Dependencies allowed.** None.

## Tasks

### 17.1 Changes

Pure `buildChanges(...)` in `src/app/wizard/changes.ts` returning `WorklogChange[]` (phase 08):

- `create` for every new item in the preview (leave, meetings, general, pinned, estimate and
  no-evidence blocks), with `started`, `timeSpentSeconds` and the comment from D24. Change id = item
  id.
- `update` for each `existingEdits` entry with times; `delete` for each `'deleted'` entry.
- Excluded: ids in `unticked`.

### 17.2 Week checks

Pure `weekChecks(...)` in `src/app/wizard/week-checks.ts` returning
`{ day: Date, level: 'warning' | 'info', message: string }[]`, in day order, these rules and
messages exactly:

| Rule                                                                                             | Level   | Message                                                 |
| ------------------------------------------------------------------------------------------------ | ------- | ------------------------------------------------------- |
| Day total over its hours                                                                         | warning | "Wed is 45m over 7h 30m"                                |
| Working day total under its hours                                                                | warning | "Thu has 30m not logged"                                |
| Anything but leave on a day marked Day off                                                       | warning | "Fri is a day off but has 1h of WEB-1"                  |
| Two items overlap (you dragged one onto the other)                                               | warning | "Mon 14:00–14:30 has both WEB-1 and OPS-12"             |
| An item outside working hours                                                                    | info    | "Tue 18:00–18:30 is outside your working hours"         |
| Time on a ticket after you moved it to Done (your Jira evidence), unless you moved it back later | info    | "WEB-1 has 1h on Thu after you moved it to Done on Wed" |
| A new block with no ticket, which Save can't write (leave has its own warning, D20)              | warning | "Fri 16:00–17:00 has no ticket and won't be saved"      |
| No-evidence time on a day                                                                        | info    | "Fri has 1h with no evidence, on GEN-1"                 |

### 17.3 The step

`app-review-step` as in the mockup: daily totals table with Full/Under/Over badges, the checks
list ("Checks (n)", one `.check-item` per check: `is-warning` with the `alert` icon for warnings,
the `info` icon for info, as in the mockup; hidden when there are none), "New worklogs (n)" with **All** and per-row checkboxes (first 6 rows, then **Show n more**),
"Changed (n)" with "Was HH:mm–HH:mm · you resized it" / "you moved it", "Deleted (n)". All ticked
by default. The preview is fully editable here. The primary button is **Save N changes** (N =
ticked), disabled at 0 with "Nothing to save". While any leave item is planned and the leave ticket
in settings is empty (D20), it's also disabled, whatever is ticked, and the checks list shows a
warning "Set a leave ticket in settings to save leave" with an **Open settings** button.

### 17.4 Saving

`app-save-dialog` (non-dismissable while saving): progress bar (`role="progressbar"` with
values), "N of M saved" and "K left · 4 at a time", a "Not saved (n)" list with Jira's message and
**Retry** per failure, **Cancel remaining** (aborts), and when finished "All M changes saved" or
"Saved N of M" with **Back to week** (and the dialog becomes dismissable). Uses `saveChanges`.
After a run with no failures, the draft is cleared. **Back to week** goes home on that week,
bypassing the week cache.

## Tests

Changes: comments per D24; unticked excluded; updates and deletes from `existingEdits`. Checks: one
test per rule and none for a clean week. Save dialog: progress text, retry calls the queue for that
change only, cancel aborts. e2e with mocks: untick one change, save, see progress finish, back on home
the new worklogs show; the mock's recorded writes all have `adjustEstimate=leave` and
`notifyUsers=false`; with a locked issue in the mock the failure is listed and **Retry** is offered;
`checkScreen` on the step and the dialog in all six projects.

## Done when

- [ ] Matches the mockup; keyboard-only use works.
- [ ] Nothing is written before **Save N changes**; only ticked changes are written.
- [ ] `npm run check` passes.
