# Phase 21: Scheduled meetings

**Goal.** Keep your recurring meetings in the app, see this week's ones ticked in step 2, and add,
edit or delete them in step 2 or on a Schedule page, with one clean meeting form.

**Read first.** `docs/timesheets-v2/decisions.md` (D13–D16, D24, D28–D33),
`docs/timesheets-v2/design.md` (Layout, Components, States, "Scheduled meetings"),
`docs/timesheets-v2/mockup.html` ("2 Meetings", "Meeting form", "Schedule", "Schedule (empty)",
the home header), `src/app/wizard/*` (`meetings.ts` from phase 20), `src/app/services/schedule-time.ts`,
`src/app/services/settings.service.ts`, `src/app/pages/home/*`, `src/app/components/work-form/*`
(as a model for a form), `src/app/components/dialog/*`.

**Dependencies allowed.** None.

## Tasks

### 21.1 Model and settings

In `src/app/models/domain.ts`:

```ts
export type MeetingRepeat =
  | { kind: 'none' } // on startsOn only; drafts only, never in settings
  | { kind: 'daily' } // every working day (settings.workDays)
  | { kind: 'weekly'; every: 1 | 2 | 4; days: number[] } // ISO weekdays, sorted, at least one
  | { kind: 'monthly-nth'; nth: 1 | 2 | 3 | 4 | -1; weekday: number } // -1 = last; ISO weekday
  | { kind: 'monthly-date'; day: number }; // 1–31

export interface ScheduledMeeting {
  id: string; // crypto.randomUUID(), given by the page when the form adds one
  title: string; // trimmed, 1–120 characters
  issueKey: string; // key-shaped, upper case
  start: string; // "HH:mm", a quarter hour
  end: string; // "HH:mm", a quarter hour, after start
  repeat: MeetingRepeat;
  startsOn: string; // yyyy-mm-dd
  endsOn: string; // yyyy-mm-dd, inclusive; '' for no end
}
```

`UserSettings.meetings: ScheduledMeeting[]`, default `[]`. Loading: a missing or non-array
`meetings` gives `[]`; each entry that fails `validateMeeting` (21.2), or has kind `'none'`, is
dropped; an old `schedules` field is ignored (D27). `SettingsService` gets `saveMeeting(meeting)`
(adds or replaces by id) and `deleteMeeting(id)`, both persisted at once. The settings dialog's
**Save** must keep `meetings` as they are now, not as they were when the dialog opened.

### 21.2 Pure helpers

`src/app/services/meeting-schedule.ts` (pure, no Angular), with a spec:

- `occurrences(meeting, weekStart, settings: { workDays })` → `MeetingOccurrence[]` in time order,
  `{ id: '<meetingId>:<yyyy-mm-dd>', meetingId, date, title, issueKey, start: Date, end: Date }`,
  exactly as D30 says. Build dates with `addDays` from `schedule-time.ts` and local
  `new Date(y, m, d, h, min)`, never by adding milliseconds. A monthly-date meeting can move into
  this week from the previous month, so look at the months of `weekStart − 7 days` to the week's
  end.
- `nextOccurrence(meeting, today, settings)` → the first occurrence on or after today's date,
  looking at most 366 days ahead, or `null`.
- `repeatSummary(meeting, 'short' | 'full', today)` → the text from D33.
- `validateMeeting(meeting, place: 'step' | 'schedule', weekStart?)` →
  `Partial<Record<'title' | 'issueKey' | 'end' | 'days' | 'startsOn' | 'endsOn', string>>` with the
  messages from D29 (`'none'` is invalid on the Schedule page; in step 2 a one-off's date must be in
  the week).
- `meetingDefaults(place, today, weekStart?)` → a new meeting as D29 says (09:00–09:30, Weekly or
  Doesn't repeat, Starts on, days from Starts on), and `monthlyDefaults(startsOn)` for the two
  monthly choices.

### 21.3 Draft

`WizardDraft` goes to `version: 3` (versions 1 and 2 give a fresh draft) and gains:

```ts
untickedMeetings: string[]; // occurrence ids unticked this week
oneOffMeetings: ScheduledMeeting[]; // repeat.kind 'none', startsOn in this week
```

Meeting item ids become `meeting:<occurrenceId>:<n>` (phase 13.2's numbering of pieces);
`overrides` keep moves and resizes by item id as before.

### 21.4 Step 2

Pure `buildMeetingDays(meetings, draft, settings, weekStart, taken)` in
`src/app/wizard/meetings.ts`: the occurrences of every settings meeting and every one-off, grouped
by day in start order (ties as D16), each row `{ occurrenceId, meetingId, recurring, title,
issueKey, start, end, summary, attended, alreadyLogged, notes }`. `attended` is false when the
occurrence id is in `untickedMeetings`, else true. Times are the override's when the meeting's item
was moved (note "moved this week"); notes also "during lunch" and "outside your working hours".
`buildMeetingBlocks` (phase 20) trims the attended ones; a row with nothing left is
`alreadyLogged` (shown unticked and disabled, D31). Comment: the title (D24).

`app-meetings-step` as in the mockup and design.md: day groups with counts, rows with checkbox
(`aria-label="Went to <title>, <Day> HH:mm–HH:mm"`), title, time, key, short summary, notes and
**Edit**; **Add meeting** and the Schedule link under the lists; the empty state from D31. Ticket
keys of ticked rows are checked against Jira (`fetchIssueSummaries`, debounced 400 ms); an unknown
one shows "No such ticket in Jira" and **Next** is disabled with "Fix the ticket for N meetings".

In this step the preview is editable for meeting items only: dragging or resizing writes
`overrides[id]`; Delete unticks the meeting.

The wizard page hosts the form in an `app-dialog` (`size="sm"`, heading "Add meeting" or "Edit
meeting"). Saving a recurring meeting calls `saveMeeting` and drops this week's `overrides` for
that meeting's items (unticks stay); saving a one-off writes `oneOffMeetings`. **Delete** on a
recurring meeting opens the confirmation from D32; on a one-off it removes it from the draft at
once. Other drafts need no clean-up: ids of a deleted meeting are simply never matched.

### 21.5 The meeting form

`app-meeting-form` (display component: inputs and outputs only, design.md table): the fields,
order, defaults, errors and buttons from D29, laid out as in the mockup ("Meeting form") and
design.md. Hidden fields keep their values while the dialog is open. The live summary line uses
`repeatSummary(…, 'full', today)` and `nextOccurrence`. It emits `saved` with `id: ''` for a new
meeting (the page gives it an id). Ticket options: the tickets of your scheduled meetings, the
general work ticket and (in step 2) the tickets of this week's existing worklogs, with summaries
where known.

### 21.6 Schedule page

`src/app/pages/schedule/schedule-page.ts` at route `schedule`, lazy-loaded with `loadComponent`.
The home header gets the **Schedule** button (`btn btn-ghost`, icon `repeat`, label hidden below
720px, `aria-label="Schedule"`) before **Copy**; it opens `/schedule?week=<weekKey>`, and the page's
**Week** button goes back to `/?week=<weekKey>` (or `/` without one). Step 2's link opens it the
same way. The page is as in the mockup ("Schedule", "Schedule (empty)") and design.md: the list
sorted by From then title, each row with time, title, key, full summary, next occurrence or
"Ended …" badge, **Edit** and **Delete**; **Add meeting** opens the form (no "Doesn't repeat");
**Delete** opens the confirmation (`app-dialog` `size="sm"`, wording from D32).

### 21.7 End-to-end

Seed meetings in `e2e/support/setup.ts` (`useMocks`, invented titles and keys: a daily stand-up on
OPS-12, a fortnightly planning, a monthly one) and:

- Step 2: the week's occurrences are ticked; untick one, go to step 3 and back, it's still
  unticked and the preview no longer shows it; drag one in the preview and see "moved this week".
- Step 2: **Edit** the stand-up's time; the change shows in this week and on the Schedule page.
- Step 2: **Add meeting** with "Doesn't repeat" on Thursday; it shows as "This week only" and isn't
  on the Schedule page.
- Schedule page: open it from home, add a monthly "On day 31" meeting, see its summary and next
  occurrence; delete one through the confirmation; **Week** returns to the same week.
- The journey (`e2e/journey.spec.ts`) step 2: untick one meeting and add a one-off.
- Keyboard only: open the form from step 2, fill it in and save.
- `checkScreen` on step 2, the meeting form (in step 2 and on the Schedule page), the Schedule page
  with meetings and empty, and the delete confirmation, in all six projects.

## Tests

`occurrences`, one test each (run in all three zones by `npm run test:tz`):

- Doesn't repeat: on its date; nothing in other weeks.
- Every working day: Monday to Friday with `workDays` `[1,2,3,4,5]`; four days with `[1,2,3,4]`.
- Weekly on Tuesday and Thursday; weekly on Saturday (a day you don't work) still happens.
- Every 2 weeks with Starts on Wednesday 21 Oct 2026: in the weeks of 19 Oct and 2 Nov, not 12 Oct,
  26 Oct or 9 Nov; every 4 weeks from the same date: of the weeks from 19 Oct to 16 Nov, only 19 Oct
  and 16 Nov.
- Starts on mid-week excludes that week's earlier days; Ends on is inclusive; nothing before
  Starts on or after Ends on.
- Monthly 1st, 2nd, 3rd, 4th and last Tuesday; "last" in a month with five Tuesdays (Dec 2026:
  29 Dec) and with four.
- Monthly on day 31: 30 Nov 2026 in November; day 31 in February 2027 is 28 Feb and day 29 in
  February 2028 is 29 Feb.
- Monthly on day 15 in November 2026 (a Sunday) moves to Monday 16 Nov.
- Monthly on day 31 in October 2026 (a Saturday) moves to Monday 2 Nov: it's in the week of 2 Nov,
  not the week of 26 Oct; with Ends on 31 Oct 2026 it doesn't happen at all.
- Daylight saving: a 09:30–10:00 meeting every working day, and one weekly on Sunday, is
  09:30–10:00 local and 30 minutes long on every day of the weeks of 2 Mar, 23 Mar, 19 Oct and
  26 Oct 2026 (they hold the New York and London changes, Sunday included); every 2 weeks from
  16 Mar 2026 lands in the week of 30 Mar.

`repeatSummary`: every row of D33's table, both forms; one, two and three weekdays; ordinals 1st,
2nd, 3rd, 4th, 11th, 12th, 13th, 21st, 22nd, 23rd, 31st; " from …" and " until …".
`nextOccurrence`: today counts; an ended meeting gives `null`; a monthly meeting next month.
`validateMeeting`: each error message; `'none'` rejected on the Schedule page; a one-off outside the
week rejected in step 2. Settings: old settings load with `meetings: []`; invalid entries dropped;
the settings dialog's Save keeps meetings added while it was open. Draft: a version 2 draft gives a
fresh version 3 one. Step 2: unticked ids honoured; an occurrence fully under an existing worklog
is "Already logged"; saving a recurring meeting drops its overrides but keeps its unticks; a
one-off lives only in the draft. Form: the fields shown per Repeats choice; values kept when
switching back; Save disabled with an error until fixed.

## Done when

- [ ] Step 2, the form and the Schedule page match the mockup at 1440, 1024 and 390 wide, light and
      dark; keyboard-only use works.
- [ ] A meeting edited in step 2 shows the change on the Schedule page and in the next week.
- [ ] Initial bundle under budget (the Schedule page is lazy-loaded); budgets unchanged.
- [ ] `npm run check` passes.
