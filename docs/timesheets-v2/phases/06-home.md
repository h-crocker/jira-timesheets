# Phase 06: App shell and home

**Goal.** The new app shell and home page: the week as it is in Jira, fast to navigate, with no
sidebar. The old planning UI disappears from the screen (its code is deleted in phase 18).

**Read first.** `docs/timesheets-v2/design.md` (Layout, States), `docs/timesheets-v2/mockup.html`
("Home" and "Home (not set up)" screens), `docs/timesheets-v2/decisions.md` (D1, D5, D26),
`src/app/app.{ts,html,scss}`, `src/app/app.config.ts`, `src/main.ts`,
`src/app/services/jira-integration.service.ts`, `src/app/services/timesheet-table.ts`,
`src/app/components/week-selector/*`.

**Dependencies allowed.** None (`@angular/router` is already installed).

## Tasks

### 06.1 Routing and shell

Add `provideRouter` with routes: `''` → `HomePage` (`src/app/pages/home/home-page.ts`),
`'week/:weekKey/timesheet'` → `WizardPage` placeholder (a page that says "Coming soon" until phase
13), and `dev/calendar` → the showcase page from phase 05, registered only when `isDevMode()`. `App` becomes the shell: `<router-outlet />`, the
theme effect, and the settings dialog host (the dialog itself is phase 07; for now the gear opens
nothing). The week on show is in the URL as `?week=YYYY-MM-DD` (its Monday); no parameter means
this week.

### 06.2 Header

`app-week-nav` (‹, label, ›, **This week**) with `aria-label`s "Previous week"/"Next week", the
brand, **Copy** (uses the existing `timesheet-table.ts` to copy the week as a table, with a short
"Copied" confirmation), and the gear (`aria-label="Settings"`). Matches the mockup at all three
widths.

### 06.3 Home content

- Not set up (no Jira credentials): the empty state from the mockup.
- Otherwise: `app-week-summary` (total against the week's hours, progress bar, badges for days over,
  under and not started, **Do my timesheet** linking to the wizard route), and `app-week-calendar`
  read-only with the week's Jira worklogs as `kind: 'logged'` items, legend under it.
- Clicking an item opens a details `app-dialog` (`size="sm"`): ticket key and summary, day and time,
  duration, comment, "Open in Jira" link to `<host>/browse/<key>`.

### 06.4 Loading without lag

- A `WeekCache` (in `src/app/services/week-cache.ts`): worklogs per week key and credentials. A
  cached week shows at once and refreshes in the background.
- Navigating away cancels the previous week's requests (`AbortController`; pass its `signal` to
  `fetch`/jira.js where supported, otherwise ignore stale results).
- While loading: the thin indeterminate progress bar under the header; content never jumps.
- Errors: `.banner-error` with **Retry**.
- Rapidly clicking ‹ five times moves five weeks.

### 06.5 Time-zone banner

Read the Jira profile's `timeZone` (`/myself`). If it differs from the browser's
(`Intl.DateTimeFormat().resolvedOptions().timeZone`), show the banner from the mockup. A pure
`sameOffsetsAllWeek(zoneA, zoneB, weekStart)` (checks every 15 minutes of the week) chooses the
wording: same offsets → "Times match this week, so nothing is wrong." Otherwise a warning that
worklogs near midnight may show on a different day in Jira.

### 06.6 Retire the old screen

Remove the old layout from `app.html` (sidebar, settings panel, sync button, planned summary,
calendar-grid). Leave the old components and services in the codebase, unused (phase 18 deletes
them). Remove the `test.fail()` markers from `e2e/smoke.spec.ts` and update it for the new home.
Remove `src/app/app.scss` from stylelint's `ignoreFiles` if it was there.

### 06.7 Calendar checks

`e2e/calendar.spec.ts` on `/dev/calendar`: run `checkScreen`; drag an item down by one hour and
check `last-change`; resize an item; draw a block; move an item with the keyboard (↓ once moves it
15 minutes).

## Tests

Unit: `sameOffsetsAllWeek` (Europe/London vs Europe/Lisbon in a 2026 week: true; Europe/London vs
America/New_York: false); `WeekCache` (hit, miss, cleared on credentials change); summary badges.
Page tests with a stubbed Jira service: renders worklogs; ‹ ‹ › lands on the right week; a cached
week renders before its refresh resolves. e2e: home and the not-set-up state pass `checkScreen` in
all six projects; clicking a worklog opens the details dialog.

## Done when

- [ ] Home matches the mockup in light and dark at all three widths.
- [ ] No horizontal scroll, nothing outside the viewport, no serious axe issues.
- [ ] `npm run check` passes.
