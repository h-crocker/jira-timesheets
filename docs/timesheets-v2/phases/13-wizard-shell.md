# Phase 13: Wizard shell and step 1 (Time off)

> **Superseded in part:** Outlook, Teams and out-of-office parts are removed by phase 20; the draft is version 3 after phase 21.

**Goal.** The wizard page with its header, stepper, panel, live preview calendar, draft saved per
week, evidence loading, and the first step working end to end.

**Read first.** `docs/timesheets-v2/mockup.html` (wizard screens), `docs/timesheets-v2/design.md`
(Layout, Components, States), `docs/timesheets-v2/decisions.md` (D2–D4, D13, D14, D18, D20),
`src/app/pages/home/*`, `src/app/components/week-calendar/*`, `src/app/services/schedule-time.ts`.

**Dependencies allowed.** None.

## Tasks

### 13.1 Draft

`src/app/wizard/wizard-draft.ts`:

```ts
export interface WizardDraft {
  version: 1;
  weekKey: string; // Monday, yyyy-mm-dd
  step: 1 | 2 | 3 | 4 | 5;
  visited: number[];
  timeOff: Record<string, 'working' | 'morning' | 'afternoon' | 'day'>; // by yyyy-mm-dd
  leaveComment: 'Annual leave' | 'Sick leave' | 'Other leave';
  meetings: Record<string, { attended: boolean; issueKey: string; remember: boolean }>; // by event id
  bursts: Record<string, { include: boolean; issueKey: string }>; // by burst id
  otherWork: {
    id: string;
    kind: 'Training' | 'Support' | 'Admin' | 'Other';
    issueKey: string;
    start: string;
    end: string;
    description: string;
  }[]; // ISO times
  excludedIssueKeys: string[];
  prLinks: Record<string, string>; // "owner/repo#123" → issue key
  pinned: {
    id: string;
    issueKey: string;
    start: string;
    end: string;
    kind: 'ticket' | 'review' | 'general';
    comment: string;
  }[];
  cleared: { start: string; end: string }[]; // time you emptied; never saved, never estimated
  overrides: Record<string, { start: string; end: string } | 'deleted'>; // leave/meeting/general item ids
  existingEdits: Record<string, { start: string; end: string } | 'deleted'>; // by worklog id
  unticked: string[]; // change ids unticked in step 5
}
```

`loadDraft(weekKey)`, `saveDraft(draft)`, `clearDraft(weekKey)` under
`jira-timesheets:wizard:<weekKey>`; a missing, corrupt or other-version draft gives a fresh one.
Save on every change (debounced 300 ms). Header shows "Draft saved".

### 13.2 Store

`src/app/wizard/wizard-store.ts`: an injectable store provided by `WizardPage` holding the draft
signal, loaded data and source statuses, and `computed` signals for each layer of the preview. Keep
the logic in pure functions in `src/app/wizard/` (one per layer, each with a spec); the store only
combines them. Item ids, unique per item (a piece of leave or a meeting is numbered from 0 in time
order; a burst piece is named by `<minutes>` from the burst's first working minute to the piece's
start before other work is taken out, so it never renumbers; a burst piece or pinned block cut in
two adds `~<minutes>` for its later parts): `wl:<worklogId>`, `leave:<date>:<n>`,
`meeting:<eventId>:<n>`, `teams:<burstId>:<minutes>`, `other:<id>`, `pin:<id>`,
`est:<issueKey>:<startISO>`. `overrides` are keyed by these item ids. The change id in step 5 is the
item id (`wl:<worklogId>` for updates and deletions).

Layer order (D13): existing worklogs (with `existingEdits`) → leave → meetings → general → pinned →
estimate. Each layer gets the blocks taken by earlier layers.

### 13.3 Loading evidence

`src/app/services/evidence.service.ts` loads, in parallel, for the timeline (week ± 7 days):
Jira worklogs of the week, Jira evidence (phase 09), in-progress tickets, GitHub evidence (phase 10),
Outlook events and Teams messages (phase 11). Each source has a status: `not-connected`,
`loading`, `done`, `error` (with message and **Retry**). The panel shows the checklist from
design.md while anything loads; steps whose data is still loading show "Waiting for <source>…". A
step whose source is `not-connected` (Outlook for step 2, Teams for step 3) shows "Outlook isn't
connected" / "Teams isn't connected" with an **Open settings** button (opens the settings dialog)
and lets you carry on. The refresh button in the wizard header (`.icon-btn`, icon `refresh`,
`aria-label="Reload data"`, as in the mockup) reloads everything. Results are cached in memory per
week for the session.

### 13.4 Page, header, stepper, panel, preview

`src/app/pages/wizard/wizard-page.ts` at `week/:weekKey/timesheet`, laid out as in the mockup:
header (**Week** back link to home on that week, title and week, `app-wizard-stepper`, and on
the right the draft status, the refresh button and **Discard draft**, as in the mockup), panel with the step's content and the sticky Back/Next bar (Next's label names the next
step; on step 5 it's **Save N changes**, built in phase 17), and the preview: legend and
`app-week-calendar` `compact`, showing the layers up to the current step. Step 1 preview isn't
editable. **Discard draft** (`btn btn-ghost btn-sm` in the header, as in the mockup) opens an
`app-dialog` (`size="sm"`, heading "Discard this draft?", body "Your answers for this week will be
lost. Nothing in Jira changes.", buttons **Cancel** and **Discard** (`btn btn-danger`)); Discard
clears the draft and starts a fresh one.

### 13.5 Step 1: Time off

`app-time-off-step`: one row per working day with the segmented control (Working, Morning off,
Afternoon off, Day off), an "Out of office in Outlook …" badge where D18 applies, and the leave
comment select. Pure `buildLeaveBlocks(timeOff, taken, settings, weekStart)`: Day off fills every
free working slot of the day; Morning off the free slots before the midday split; Afternoon off
those after it. The split is where `lunchBreak` starts lunch; with `lunchMinutes` 0 it's the same
point (half the day's hours after the start time, rounded to a 15-minute block). Contiguous runs
become blocks on the leave ticket. Pure `outOfOfficeSuggestions(events, settings,
weekStart)` for D18, applied only when a draft is first created.

## Tests

Draft: corrupt JSON gives a fresh draft; version mismatch gives a fresh draft. Leave blocks: day
off around an existing worklog leaves the worklog alone and fills the rest; morning off; afternoon
off; working = none. Out-of-office: an event 13:00–17:30 on Friday preselects Friday afternoon; one
covering an hour doesn't. Page: Next/Back move steps; stepper jumps; reload restores step and
answers. e2e: step 1 with mocks passes `checkScreen` in all six projects; choosing Day off shows
leave in the preview.

## Done when

- [ ] Wizard layout matches the mockup at all three widths, light and dark.
- [ ] A draft survives a reload; Discard draft clears it.
- [ ] A source that isn't connected doesn't block the wizard.
- [ ] `npm run check` passes.
