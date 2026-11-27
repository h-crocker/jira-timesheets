# Phase 14: Step 2, Meetings

> **Superseded in part:** step 2 is rebuilt on scheduled meetings by phase 21 (D28–D33).

**Goal.** Confirm which Outlook meetings you attended and their tickets, with tickets remembered
for next time.

**Read first.** `docs/timesheets-v2/mockup.html` ("2 Meetings"), `docs/timesheets-v2/decisions.md`
(D13, D14, D16, D17, D24), `src/app/wizard/*`, `src/app/services/meeting-mappings.ts`,
`src/app/services/graph.service.ts`.

**Dependencies allowed.** None.

## Tasks

### 14.1 Meeting rows

Pure `buildMeetingRows(events, draftMeetings, mappings, settings, weekStart)` in
`src/app/wizard/meetings.ts`, grouped by day:

- All-day events excluded. Declined and cancelled go to a separate `declined` list.
- `attended` default: true for `organizer` and `accepted`; false for `tentativelyAccepted`,
  `notResponded`, `none`. The draft's answer wins once set.
- `issueKey`: the draft's, else the mapping (`findMapping`), shown as "Remembered", else empty.
- `remember` default true.
- Times rounded to the nearest quarter hour at both ends (an exact half rounds up), at least 15
  minutes (D14). Notes: "during lunch", "outside your working hours".

### 14.2 Meeting blocks

Pure `buildMeetingBlocks(rows, taken)`: for attended rows, in start order: subtract time already
taken (existing worklogs, leave, earlier meetings); keep the remaining pieces of 15 minutes or more;
a meeting with nothing left is marked "Already logged" (row disabled and unticked in the UI). Comment:
the meeting's title (D24). Kind `meeting`.

### 14.3 The step

`app-meetings-step` as in the mockup: day groups with counts; each row: checkbox (labelled with the
meeting), title, time, recurring icon, response, `app-ticket-input` (options: remembered tickets,
tickets with evidence this week, recent tickets from existing worklogs) with "Remembered" badge or
**Remember** checkbox; error "Choose a ticket, or untick the meeting." for ticked rows without a
valid ticket; the folded "Declined (n) and cancelled (n)" section. Ticket keys are checked against
Jira (`fetchIssueSummaries`, debounced 400 ms); unknown keys show "No such ticket in Jira". **Next**
is disabled while any ticked meeting lacks a valid ticket, and the bar says "Choose a ticket for N
meetings". Pressing **Next** saves mappings for rows with **Remember** ticked (`rememberMapping`).

### 14.4 Preview

Meetings appear in the preview. In this step the preview is editable for meeting items only:
dragging or resizing writes `overrides[id]`; Delete unticks the meeting.

## Tests

Rows: defaults per response; mapping by series then subject; rounding 10:05→10:00,
10:07:30→10:15, 10:08→10:15, 10:37→10:30, 10:38→10:45; a 10:00–10:05 meeting becomes 10:00–10:15. Blocks: overlap with an existing worklog trims; two overlapping meetings, the
earlier keeps; fully covered → "Already logged". Step: Next disabled without a ticket; mappings saved
on Next. e2e: with the Graph mock, untick one, choose a ticket for one, go to step 3 and back, answers
kept; `checkScreen` in all six projects.

## Done when

- [ ] Matches the mockup; keyboard-only use works.
- [ ] Re-opening the wizard next week fills remembered tickets.
- [ ] `npm run check` passes.
