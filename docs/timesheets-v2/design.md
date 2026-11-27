# Design

`mockup.html` (open it in a browser; the dark bar at the top switches screens and theme) is the
visual source of truth. This file says how to turn it into Angular and what the mockup can't show:
behaviour, states and sizes. When the two disagree, the mockup wins on looks and this file wins on
behaviour.

## How to port the mockup

1. **Tokens.** Copy everything between `TOKENS START` and `TOKENS END` in `mockup.html` into
   `src/styles/_tokens.scss` unchanged, except that the dark values may be written once as a mixin
   included in both places (`@media (prefers-color-scheme: dark) { :root:not([data-theme='light']) }`
   and `:root[data-theme='dark']`). Don't add, rename or retune tokens.
2. **Base and primitives.** Copy the "Base" section into `src/styles/_base.scss` and the
   "Primitives" section (`.btn`, `.icon-btn`, `.card`, `.field`, `.input`, `.select`, `.check`,
   `.segmented` with `.segmented-compact`, `.badge`, `.key`, `.banner`, `.progress`, `.dialog` with
   `.dialog-footer-start`) into `src/styles/_components.scss`. Import all three from
   `src/styles.scss`. Components use these classes; they don't restyle them.
3. **Icons.** Copy the `<svg>` sprite (the `<symbol>` list at the top of `<body>`) into
   `src/index.html`. `app-icon` renders `<svg class="icon" aria-hidden="true"><use [attr.href]="'#i-' + name()" /></svg>`.
   Add new icons only as new symbols in the same style (24×24, stroked, no fill).
4. **Screens.** Keep the class names and nesting from the mockup in component templates
   (`app-header`, `week-summary`, `cal-*`, `wizard-*`, `row`, `ticket-card`, `change-row`, …). Move
   each screen's CSS from the mockup into the matching component's `.scss` file.
5. **Text.** Use the mockup's wording for headings, buttons, hints and badges.

Anything the mockup shows only as static data (counts, names, times) comes from real state.

## Principles

- One clear primary action per screen: **Do my timesheet** on home, **Next** in the wizard,
  **Save N changes** in step 5.
- Calm surfaces, colour reserved for meaning: event kinds, statuses, the accent for primary actions
  and focus.
- Nothing jumps. Loading never moves or hides content that's already on screen.
- Every number has a unit (`7h 30m`, `09:00–12:45`). Durations as `Xh Ym`, times as 24-hour `HH:mm`,
  dates as `Mon 2` in tight spaces and `2 – 6 Nov 2026` for weeks.

## Layout

| Area          | Rule                                                                                                                                                                                                                                                                                                                                              |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| App header    | Sticky, `min-height: var(--header-height)`. Brand left, week navigation centred, Schedule, Copy and Settings right. Wraps below 720px: week navigation moves to its own full-width row and the Schedule and Copy labels hide (the buttons keep their names).                                                                                      |
| Home page     | `.page`: max width 1400px, centred, gaps of `--space-4`. Banner (if any), week summary card, calendar card, legend.                                                                                                                                                                                                                               |
| Schedule page | Full page at `/schedule`. The app header holds only **Week** (back to home on the week you came from) and the title "Schedule". `.page.schedule-page`: max width 880px. Head (heading, one line of help, **Add meeting**), then the list card, then a hint. Below 720px the head stacks and each row puts its time and actions on the first line. |
| Wizard        | Full page at `/week/:weekKey/timesheet` with its own sticky header (back to week, title and week, stepper, draft status). Body is two columns, panel (`--wizard-panel`, min 340px) and preview, from 1100px; one column below, panel first. The panel's Back/Next bar sticks to the bottom of the panel.                                          |
| Dialogs       | `<dialog class="dialog">` with header, scrolling body, footer. Max `min(880px, 100vw − 32px)` wide (`dialog-sm`: 460px) and `min(760px, 100dvh − 32px)` tall.                                                                                                                                                                                     |
| Calendar      | Inside a `.cal-scroll` that scrolls sideways when columns would be narrower than `--cal-min-day`. The page itself never scrolls sideways.                                                                                                                                                                                                         |

Breakpoints: 1100px (wizard columns) and 720px (compact header, stacked settings, step labels
hidden except the current one).

## Components

Display components take inputs and emit outputs only (see `rules.md`).

| Component       | Selector                                                                                                     | Inputs → outputs                                                                                                                                                                                                                                                                                              | Mockup                                            |
| --------------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| Icon            | `app-icon`                                                                                                   | `name`                                                                                                                                                                                                                                                                                                        | sprite                                            |
| Dialog          | `app-dialog`                                                                                                 | `open`, `heading`, `size: 'md' \| 'sm'`, `dismissable` (default true) → `closed`. Projects `[dialog-body]` and `[dialog-footer]`. Calls `showModal()`/`close()`; Escape and the × close it when dismissable; otherwise nothing but the page closes it.                                                        | Settings, Saving                                  |
| Week navigation | `app-week-nav`                                                                                               | `weekStart`, `workDays` → `weekChange(Date)`                                                                                                                                                                                                                                                                  | header                                            |
| Week summary    | `app-week-summary`                                                                                           | `days: DayTotal[]`, `targetMinutes` (week), `dayTargetMinutes` → `start()`                                                                                                                                                                                                                                    | home                                              |
| Week calendar   | `app-week-calendar`                                                                                          | see below                                                                                                                                                                                                                                                                                                     | home, wizard preview                              |
| Ticket input    | `app-ticket-input`                                                                                           | `value`, `label`, `options: {key, summary}[]`, `error: string \| null`, `size: 'md' \| 'sm'` → `valueChange` (see phase 07)                                                                                                                                                                                   | settings, meeting form, general work, ticket work |
| Segmented       | `app-segmented`                                                                                              | `options: {value, label}[]`, `value: string \| string[]`, `multiple`, `compact`, `label` → `valueChange` (see phase 07)                                                                                                                                                                                       | time off, settings, meeting form                  |
| Settings dialog | `app-settings-dialog`                                                                                        | `open`, `settings`, `credentials`, connection statuses → `save`, `closed`, `testJira`, `testGithub`. It edits a local copy and never touches `settings.meetings`.                                                                                                                                             | Settings                                          |
| Wizard stepper  | `app-wizard-stepper`                                                                                         | `current`, `done: number[]` → `go(step)`                                                                                                                                                                                                                                                                      | wizard header                                     |
| Step 1–5        | `app-time-off-step`, `app-meetings-step`, `app-general-work-step`, `app-ticket-work-step`, `app-review-step` | state slices from the store → user intents                                                                                                                                                                                                                                                                    | panels                                            |
| Work form       | `app-work-form`                                                                                              | `days`, `initial`, `tickets` → `submitted`, `cancelled`                                                                                                                                                                                                                                                       | step 3 "Add work"                                 |
| Meeting form    | `app-meeting-form`                                                                                           | `meeting: ScheduledMeeting \| null` (null: new), `place: 'step' \| 'schedule'`, `weekStart` (step only), `today`, `workDays`, `tickets: {key, summary}[]` → `saved(ScheduledMeeting)`, `deleteRequested(id)`, `cancelled`. Projected into an `app-dialog` (`size="sm"`) by its page; see "Scheduled meetings" | Meeting form                                      |
| Meetings step   | `app-meetings-step`                                                                                          | `days: MeetingDay[]` (date, rows), `ticketErrors`, `loading` → `attendedChange({occurrenceId, attended})`, `edit(meetingId)`, `add()`, `openSchedule()`                                                                                                                                                       | 2 Meetings                                        |
| Schedule page   | `app-schedule-page` (routed page, `src/app/pages/schedule/`)                                                 | reads and writes `settings.meetings` through `SettingsService`; hosts `app-meeting-form` and the delete confirmation in `app-dialog`s                                                                                                                                                                         | Schedule, Schedule (empty)                        |
| Save dialog     | `app-save-dialog`                                                                                            | `open`, `progress`, `failures`, `finished` → `retry(id)`, `cancelRemaining`, `done`                                                                                                                                                                                                                           | Saving                                            |

## Week calendar

```ts
export type CalendarKind =
  'logged' | 'leave' | 'meeting' | 'general' | 'ticket' | 'review' | 'none';
export interface CalendarItem {
  id: string;
  issueKey: string;
  title: string;
  start: Date;
  end: Date;
  kind: CalendarKind;
  state?: 'new' | 'edited' | 'deleted';
  estimated?: boolean; // dashed border
  editable?: boolean; // can be dragged, resized, deleted
}
```

Inputs: `weekStart`, `items`, `settings` (start time, hours a day, lunch, work days),
`today: Date | null`, `compact` (wizard preview), `editable` (allows drag and resize of editable
items), `creatable` (allows drawing new blocks). Outputs: `itemClicked(id)`,
`itemChanged({id, start, end})`, `itemDeleteRequested(id)`, `rangeSelected({start, end})`.

**Columns.** One per working day, plus Saturday or Sunday only when an item falls on them. Header:
weekday, date, the day's total of items that aren't deleted against the day's hours, and a meter.
States: no class at 0, `is-under` below the hours, `is-full` equal, `is-over` above. Today's date is
in the accent colour.

**Rows.** Visible hours from one hour before the start time (floored to the hour) to 30 minutes after
the working day ends (rounded up to the hour), widened to include every item. 64px an hour, 48px
when `compact`. Hour lines every hour, labels in the gutter. Lunch is a striped band labelled
"Lunch". Time outside working hours is shaded (`.cal-outside`). A "now" line (`.cal-now`) on today's
column, updated every minute.

**Items.** Positioned by time; overlapping items share the column in lanes (sort by start, then
longer first; group items that overlap into clusters; each takes the first lane free at its start;
width = 100% / lanes in its cluster). Put the lane maths in a pure `layoutLanes(items)` with tests.
Under 45 minutes an item shows key and title on one line (`is-short`); 15 minutes or less uses
`is-tiny`. Kind → class: `ev-logged`, `ev-leave`, `ev-meeting`, `ev-general`, `ev-ticket`,
`ev-review`, `ev-none`. State → `is-new` (accent dot), `is-edited` (amber dot), `is-deleted` (struck
through, faded, excluded from totals). `estimated` → `is-estimated`.

**Interaction** (only when `editable`, and only on items with `editable: true`):

- Snap everything to 15 minutes. Minimum length 15 minutes. Keep within the visible hours.
- **Move:** press on an item and drag at least 4px; the item follows the pointer as a draft
  (`is-draft`), vertically by time and sideways to the day column under the pointer. Release emits
  `itemChanged`. Escape cancels. A press without a 4px drag is a click (`itemClicked`).
- **Resize:** the top and bottom 6px of an item (`.ev-handle-top`, `.ev-handle-bottom`) change the
  start or the end.
- **Draw:** when `creatable`, pressing on empty space in a column and dragging draws a draft block;
  release emits `rangeSelected`. A click without dragging selects 30 minutes from the slot clicked.
- Use Pointer Events with pointer capture, so mouse, pen and touch all work.
- **Keyboard:** items are focusable (`tabindex="0"`, `role="button"`, an `aria-label` like
  "WEB-142 Checkout address validation, Mon 09:00 to 12:45"). Enter: `itemClicked`. When editable:
  ↑/↓ move by 15 minutes, Shift+↑/↓ shorten or lengthen by 15 minutes, ←/→ move to the
  previous/next column, Delete or Backspace: `itemDeleteRequested`. Announce each change in a
  visually hidden `aria-live="polite"` region ("WEB-142 moved to Tue 10:00–11:00").
- Put pixel↔time, snapping and drag maths in pure functions (`calendar-geometry.ts`) with tests;
  the component only wires events to them.

On home the calendar is read-only: clicking an item opens a small details dialog (ticket, summary,
time, comment, "Open in Jira" link).

## States

- **Loading a week (home):** keep the previous week's calendar until the new one arrives, with a
  thin indeterminate `.progress` under the header; never replace content with a spinner. First load:
  show the calendar grid empty with the progress bar.
- **Errors:** a `.banner-error` above the calendar with what failed and a **Retry** button.
- **Not set up:** the empty state from the mockup ("Connect to Jira to see your week", **Open
  settings**).
- **Wizard loading evidence:** the panel shows a checklist (Jira, GitHub), each
  "Reading…", "Done" or "Couldn't read: <reason>" with Retry. Sources that aren't configured say
  "Not connected" and the wizard carries on without them. The preview shows existing worklogs
  meanwhile.
- **Empty steps:** "No meetings in your schedule this week." (with **Add meeting** and a link to the
  Schedule page), "Nothing added yet. Add training, support or admin with **Add work**, or drag on
  the calendar." (step 3's Other work list), "No ticket activity found this week." with what to do
  next.
- **Disabled buttons** say why in a `title` and, for the primary button, in text next to it
  ("Fix the ticket for 1 meeting").

## Scheduled meetings

Behaviour is in decisions D28–D33; this is how it looks and works on screen.

**Meeting form** (`app-meeting-form`, mockup "Meeting form"). A single column of `.field`s in a
`dialog-sm`: Title; Ticket (`app-ticket-input`); From and To side by side in a `.field-grid`;
Repeats (`.select`); then only the fields the choice needs: **On** (`app-segmented`, `multiple`, `compact`,
Mon–Sun) for weekly kinds, the two monthly choices (radio `.check`s, each with its inline
`select input-sm`s, `.monthly-choice`) for Monthly; Starts on (or Date) and Ends on side by side; and the
summary line (`.form-summary`: `repeat` icon and text, `--text-muted` on `--surface-2`). Hidden
fields keep their values while the dialog is open, so switching Repeats back and forth loses
nothing. The first field takes focus on open; Enter in a text field submits; errors appear under
their field (`.field-error`, `aria-describedby`) after the field is touched or Save is pressed. In
step 2, when editing a recurring meeting, a `.field-hint` above the fields says "Changes apply to
every week. To skip it this week, untick it instead." The footer is `.dialog-footer` with
**Delete** pushed to the left (`.dialog-footer-start`) when editing.

**Step 2 rows** (`.meeting-list` of `.meeting-item`s, one list per day under a `.group-title`
with the day and count). A row is one line on wide panels: checkbox, then title over a meta line
(time, ticket key, `repeat` icon and the short summary, and notes such as "during lunch" or "moved
this week"), then **Edit** (`btn btn-ghost btn-sm`, `aria-label="Edit <title>"`). Rows are
separated by a border, not boxed one by one. The meta line's `repeat` icon is `.icon-sm`. An
unticked row is `is-off` (muted title on `--surface-2`); an "Already logged" row is `is-off` with its
checkbox disabled and a `.badge` "Already logged" after the title. A ticked row whose ticket Jira
doesn't know adds a `.field-error` "No such ticket in Jira" under its meta line. Under the lists,
`.meeting-foot`: **Add meeting** (`btn btn-sm`, `plus` icon) and the hint "Recurring meetings are
kept in your Schedule." where "Schedule" links to the page.

**Schedule page rows** (`.schedule-list` card of `.schedule-row`s): the time in tabular figures,
then title over a meta line (ticket key, `repeat` icon and the full summary), then the next
occurrence (`.schedule-next`), then **Edit** (`btn btn-ghost btn-sm`) and **Delete**
(`icon-btn`, `trash` icon, `aria-label="Delete <title>"`). An ended meeting is `is-ended`: muted
title and a plain `.badge` "Ended 26 Oct" in place of the next occurrence. The delete confirmation
is an `app-dialog` `size="sm"` like **Discard draft**'s. The empty state is the home empty-state
card with the `repeat` icon.

## Colour and contrast

All text meets WCAG AA (4.5:1) in light and dark. The tokens are chosen so that it does, as long as
each text colour sits only on the backgrounds below:

| Text colour                                              | Backgrounds it may sit on                                                  |
| -------------------------------------------------------- | -------------------------------------------------------------------------- |
| `--text`, `--accent`                                     | `--bg`, `--surface`, `--surface-2`, `--surface-3`, `--accent-soft`         |
| `--text-muted`                                           | the same, and striped bands (lunch)                                        |
| `--success`, `--warning`, `--danger`                     | `--bg`, `--surface`, `--surface-2`, `--surface-3` and their own `-soft`    |
| `--text-faint` (hour labels, "Draft saved", small hints) | `--bg`, `--surface`, `--surface-2` only. Anywhere else, use `--text-muted` |
| `--accent-contrast`                                      | `--accent`, `--accent-hover`                                               |
| `--ev-<kind>-text`                                       | its own `--ev-<kind>-bg`                                                   |

Don't fade text with `opacity`, except the mockup's own cases (disabled buttons, `.ev-time`,
deleted items). `npm run lint:tokens` (part of `npm run check`) checks that `_tokens.scss` matches
the mockup value for value and that every pair in this table passes in both themes; the
end-to-end axe checks catch the rest. If axe reports a contrast failure, first check the element
uses the right token for its background. If the right token still fails, report `BLOCKED`:
tokens change only in the mockup.

## Motion and theme

- Transitions only on colour, background and the progress bar width, 120–200ms; none when
  `prefers-reduced-motion: reduce`.
- Theme: `data-theme="light"`/`"dark"` on `<html>` from settings; no attribute for System.

## Checks the end-to-end tests make

At 1440×900, 1024×768 and 390×844, in light and dark: the page never scrolls sideways
(`document.documentElement.scrollWidth <= clientWidth`); every visible button, input, select and
link lies within the viewport horizontally (elements inside `.cal-scroll` are exempt); axe finds no
serious or critical violations. Phase 02 builds these checks; later phases add their screens to them.
