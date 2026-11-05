# Phase 05: Week calendar

**Goal.** One calendar component, used read-only on home and editable in the wizard, matching the
mockup and the "Week calendar" section of design.md.

**Read first.** `docs/timesheets-v2/design.md` ("Week calendar", "Components"),
`docs/timesheets-v2/mockup.html` (`.cal*` and `.ev-*` styles, `layout()` and `renderCalendar()`
in the script), `src/app/components/calendar-grid/*` (the old one, for reference only),
`src/app/services/schedule-time.ts`.

**Dependencies allowed.** None (no calendar or drag-and-drop libraries).

## Tasks

### 05.1 Types and pure geometry

`src/app/components/week-calendar/calendar-types.ts`: `CalendarKind`, `CalendarItem` exactly as in
design.md.

`src/app/components/week-calendar/calendar-geometry.ts` (pure):

- `visibleHours(items, settings, weekStart): { from: number; to: number }` in minutes from midnight,
  per design.md "Rows".
- `visibleDays(items, settings, weekStart): Date[]`: working days plus Saturday/Sunday when used.
- `minutesToPx(minutes, from, hourPx)` and `pxToMinutes(px, from, hourPx)`.
- `snap(minutes)` to the nearest 15.
- `layoutLanes(items)`: returns `{ id, lane, lanes }[]` per the lane rule.
- `moveItem(item, deltaMinutes, dayDelta, bounds)` and `resizeItem(item, edge, deltaMinutes, bounds)`:
  snapped, at least 15 minutes, kept inside the visible hours.
- `dayTotals(items, days, targetMinutes)`: minutes per day (deleted items excluded) and the state
  (`''`, `is-under`, `is-full`, `is-over`).

### 05.2 Rendering

`src/app/components/week-calendar/week-calendar.{ts,html,scss}` (`app-week-calendar`): inputs and
outputs from design.md. Header, gutter, columns, hour lines, lunch band, outside-hours shading,
now line, items with kind/state classes, `is-short`/`is-tiny`. Hour height from `compact`. Wrap
in `.cal-scroll`. Use `computed` signals for everything derived; no template method calls.

### 05.3 Pointer interaction

Move, resize and draw as specified, with Pointer Events and pointer capture, a 4px drag threshold,
Escape to cancel, a draft element (`is-draft`) while dragging. Only when `editable` (and
`creatable` for drawing), and only for items with `editable: true`.

### 05.4 Keyboard and announcements

Focusable items with labels, Enter, arrows, Shift+arrows, ←/→, Delete/Backspace, and the
`aria-live` region, as specified.

### 05.5 Showcase page

Create `src/app/pages/dev-calendar/dev-calendar-page.ts`: a page that renders the calendar with the
mockup's wizard data (invented) twice, read-only and editable, applies every emitted change to its
items, and shows the last emitted output in `<pre data-testid="last-change">`. Don't add a router
or route: the app has none yet. Phase 06 registers the page at `/dev/calendar` and adds its
end-to-end tests. Give it a component test (renders both calendars; an `itemChanged` updates the
item and the `<pre>`).

## Tests

Unit tests for every geometry function (including lanes for three overlapping items and two
separate clusters, snapping at 7 and 8 minutes, resize never below 15 minutes, totals with a deleted
item). Component tests: renders one column per visible day; adds a Saturday column only when an
item is on Saturday; emits `itemDeleteRequested` on Delete; doesn't emit changes when not
`editable`.

## Done when

- [ ] The showcase page uses the mockup's step 4 preview data, so phase 06 can compare it with the
      mockup.
- [ ] `npm run check` passes.
- [ ] The calendar's `.scss` has no raw colours and is under the 4kB component style warning.
