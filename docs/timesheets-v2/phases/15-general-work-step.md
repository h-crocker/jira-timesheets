# Phase 15: Step 3, General work

> **Superseded in part:** Teams bursts are removed by phase 20 (D19); step 3 is other work only.

**Goal.** Turn Teams activity into optional general-work blocks, and add other work (training,
support, admin) with a form or by drawing on the calendar.

**Read first.** `docs/timesheets-v2/mockup.html` ("3 General work"), `docs/timesheets-v2/decisions.md`
(D7, D13, D19, D24), `src/app/wizard/*`, `src/app/components/week-calendar/*`.

**Dependencies allowed.** None.

## Tasks

### 15.1 Teams bursts

Pure `buildBursts(messages, isValidKey, taken, settings, weekStart)` in `src/app/wizard/bursts.ts`:

- Use only messages in the week with **no** valid ticket key (messages naming a ticket are evidence
  for step 4).
- Sort by time; a gap of more than 20 minutes starts a new burst.
- A burst covers `[first − 5 min, last + 5 min]`, widened to quarter hours (start down, end up),
  clipped to the day's `workIntervals` (so lunch is excluded; dropped if nothing is left).
- Subtract time taken by existing worklogs, leave and meetings. If less than 15 minutes is left, the
  burst is shown unticked and disabled with "Overlaps logged work".
- Id: `b-<first message id>`. Row text: "Thu 14:00–14:30", "12 messages in 3 chats, no ticket
  mentioned". Default unticked, ticket = general work ticket. Comment "Teams chats".

### 15.2 Other work

`app-work-form`: Kind (Training, Support, Admin, Other), Day (working days of the week), From and
To (`type="time"`, `step="900"`, To after From), Ticket (default general work ticket), Description.
Adding an entry that overlaps taken time (including other entries) shows "Overlaps <title> at
HH:mm–HH:mm" and isn't added. Entries are listed with **Remove**; clicking one edits it. Comment:
"Kind: description" or just the kind.

### 15.3 The step

`app-general-work-step` as in the mockup: "From your Teams messages" list (or the empty state),
"Other work" list with **Add work**. In this step the preview is editable for general items and
`creatable`: drawing a block opens `app-work-form` prefilled with its day and times.

## Tests

Bursts: grouping at 20 and 21 minutes; padding and widening; clipping to working hours; trimming
around a meeting; disabled when under 15 minutes; messages with a valid key excluded. Form:
validation and overlap message. e2e: tick a burst, add training by form and by drawing, `checkScreen`
in all six projects.

## Done when

- [ ] Matches the mockup; keyboard-only use works.
- [ ] No message text appears anywhere in the UI or storage (only times and counts).
- [ ] `npm run check` passes.
