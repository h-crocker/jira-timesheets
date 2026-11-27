# Phase 18: Remove the old app and update the docs

> **Superseded in part:** the Microsoft 365 README section is removed by phase 20.

**Goal.** No dead code from the old planner, and a README that explains the new app.

**Read first.** `docs/timesheets-v2/decisions.md` (D27), `README.md`, `src/app/` (use
`grep` to find what still imports the files below), `.stylelintrc.json`.

**Dependencies allowed.** None.

## Tasks

### 18.1 Delete the old planner and UI

Delete, with their specs, once nothing imports them: `timesheet-engine.service.ts`,
`activity-allocations.ts`, `activity.service.ts`, `leave-planner.ts` (if the wizard doesn't use it),
`components/calendar-grid/`, `components/settings-panel/`, `components/week-selector/`,
`components/dumb-components.spec.ts`. Remove recurring-schedule helpers from `schedule-time.ts`
(keep everything still used). Remove `fetchReplaced`/`saveReplaced` and the replaced-worklogs user
property code from the Jira service.

### 18.2 Old settings fields

Remove `allocations`, `schedules`, `spreadPrefixes`, `weekAllocations`, `placeholderIssueKey` and
`PercentageAllocation`/`RecurringSchedule` from the model and the settings service (and its methods
for them). Loading old saved settings must still work (keep the migration test from phase 03
passing).

### 18.3 Style lint list empty

`ignoreFiles` in `.stylelintrc.json` must be empty. Fix any file still in it.

### 18.4 README

Rewrite `README.md`: what the app does (home, the five steps, saving), running it (Node version,
`npm ci`, `npm start`, `npm run mock-server`), connecting Jira (API token), GitHub (classic token
with `repo` scope so private repositories and push events are visible; a fine-grained token may not
show pushes), Microsoft 365 (Entra app registration: single-page application platform, redirect URI
`http://localhost:4200/auth-redirect.html`, delegated `User.Read`, `Calendars.Read`, `Chat.Read`,
then tenant and client IDs in settings), how ticket time is estimated (short summary, link to
`docs/timesheets-v2/estimation.md`), privacy (everything stays in the browser; Teams message text is
never stored), scripts (`check`, `e2e`, `test:tz`).

### 18.5 Old plan docs

Add a first line to `docs/plan-activity-based-timesheets.md`: "Superseded by
docs/timesheets-v2/README.md."

## Done when

- [ ] `grep -r "TimesheetEngineService\|spreadPrefixes\|weekAllocations\|PercentageAllocation" src`
      finds nothing.
- [ ] `npm run check` passes; the initial bundle is smaller than before this phase.
- [ ] The README has no personal data (only `example.com`, invented keys).
