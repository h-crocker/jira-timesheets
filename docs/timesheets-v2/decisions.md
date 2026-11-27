# Decisions

Every product decision for timesheets v2. They're settled: agents follow them and don't make new
ones. If a phase hits a situation none of these covers, the agent stops and reports it.

## What the app is

- **D1. Home shows Jira as it is.** Opening the app shows the week's worklogs exactly as they are in
  Jira (read-only), with daily and weekly totals. Nothing predicted or planned appears there.
- **D2. One button does the timesheet.** **Do my timesheet** opens a five-step wizard for the week on
  show: 1 Time off, 2 Meetings, 3 General work, 4 Ticket work, 5 Review & save. Every step shows a
  preview calendar of the week as it will be after saving, updated as you answer. Steps can be
  visited in any order once loaded; **Next** and **Back** move one step.
- **D3. Nothing is written to Jira until step 5.** Jira is only written from **Save N changes** in
  step 5, and only the ticked changes. (Drafts are saved locally as you go, and so are meetings
  you add to or edit in your schedule, D28.)
- **D4. Drafts survive a reload.** Wizard answers are kept per week in `localStorage` until the week
  is saved successfully (then the draft is deleted) or you press **Discard draft**.
- **D5. Settings live in a dialog.** Connection details, working week, tickets and appearance are in
  a modal HTML `<dialog>` opened from the gear button. Nothing else on screen shows settings.
  Recurring meetings are stored with the settings but edited on the Schedule page (D32).

## Data sources

- **D6. Removed.** Outlook and Teams through Microsoft Graph: the company doesn't allow a Microsoft
  app registration. Meetings come from your schedule instead (D28).
- **D7. Removed.** Teams message text: the app no longer reads Teams (D6).
- **D8. Tester tickets.** The Jira user field named in settings (default `Tester`) identifies
  tickets you test. Tickets where it is you, and which changed in the period, are included.
  Transitions you make on a ticket where you're the Tester count as finishing evidence.
- **D9. Jira comments and status changes are evidence.** Your comments and your status changes on
  any ticket, found with `issue in updatedBy(<your account id>, <from>, <to>)`, count as evidence of
  working on that ticket at that time.
- **D10. GitHub covers every repository.** Pull requests are found by search across every
  repository the token can see, optionally limited to the organisations in settings. Ticket keys
  from any Jira project are recognised and checked against Jira. Pull requests you only commented
  on are now included (as small "touch" evidence). Pushes, including rebases and merges from the
  base branch, are evidence at the time pushed.
- **D11. Reviews are timed.** A review lasts from your first comment in it to its submission, or
  30 minutes before submission when there are no comments; at least 15 and at most 90 minutes.

## Placing time

- **D12. Ticket time is estimated, fully specified.** `docs/timesheets-v2/estimation.md` is the only
  rule for proposing ticket time, including time before a first commit and gaps between tickets.
  Free time that no evidence reaches goes to the general work ticket, shown as "no evidence"
  (striped). Nothing is random.
- **D13. Order of precedence.** Existing worklogs (as edited in the wizard) → leave → attended
  meetings → general work you accepted or added → blocks you placed or dragged yourself → reviews
  and touches → estimates → no evidence. Each later kind only uses time not taken by an earlier one, whatever order the steps are visited
  in: a block you placed earlier gives way if you later add leave, a meeting or general work there.
- **D14. Everything is on a 15-minute grid.** Meetings are scheduled in quarter hours, at least 15
  minutes long (D29); everything the wizard creates starts and ends on a quarter hour.
  Settings only allow a start time on a quarter hour, hours a day in quarter hours and lunch in
  15-minute steps.
- **D15. Days aren't padded or capped.** The estimate only fills free working time, so it never
  adds time beyond a day's working hours itself. Existing worklogs, meetings and other things you
  enter are logged as they are, even outside working hours or over the day's hours; step 5 warns
  about it.
- **D16. Meetings.** Every meeting your schedule has in the week is ticked by default (D31). A
  meeting overlapping an existing worklog or leave is trimmed around it, and dropped if nothing is
  left. Of two overlapping attended meetings, the one that starts first keeps the time; when both
  start together, the longer one, then the title that sorts first (`localeCompare(…, 'en')`).
- **D17. Removed.** Remembered meeting tickets: every scheduled meeting has its own ticket (D29).
- **D18. Removed.** Out-of-office suggestions for time off: they came from Outlook (D6).
- **D19. Removed.** Teams bursts in step 3 and the Teams chats ticket: they came from Teams (D6).
  Step 3 is only the other work you add (training, support, admin, other).
- **D20. Leave.** Leave fills the free working time of the chosen day or half day on the leave ticket,
  with the comment chosen in step 1 (Annual leave, Sick leave or Other leave). Leave needs a ticket:
  with no leave ticket in settings, step 1 says so and step 5 can't save while any leave is planned.

## Saving

- **D21. Existing worklogs are editable, with confirmation.** In steps 4 and 5 you can move, resize
  or delete worklogs already in Jira. Each update and deletion appears in step 5's change list and is
  only made if ticked there. Nothing deletes an existing worklog automatically.
- **D22. Safe writes.** Every create, update and delete sends `adjustEstimate=leave` and
  `notifyUsers=false`, and never `overrideEditableFlag`.
- **D23. Parallel saving.** Up to 4 requests at a time. Creates and updates first, deletions after
  them. A 429 waits for `Retry-After` (or 1, 2, 4 seconds) and retries up to 3 times; a 5xx or network
  error retries once after 1 second; any other 4xx (for example a locked ticket) is recorded and the
  rest carries on; a 401 stops everything not yet started. The dialog shows a progress bar, "N of M
  saved · K left", and each failure with a **Retry** button.
- **D24. Worklog comments.** Leave: the leave comment. Meeting: the meeting's title. Other work: "Kind: description" (or just the kind). Review: "Review: owner/repo#123
  title". Ticket work as Tester: "Testing". Other ticket work: the titles of that ticket's pull
  requests with evidence that week, joined with "; ", else "Development". No evidence: "General work".
  App-created worklogs keep the existing `jira-timesheets` worklog property.

## Look and feel

- **D25. The mockup is the design.** `docs/timesheets-v2/mockup.html` and `design.md` define the look.
  Light and dark themes, following the system by default with a Light/Dark/System choice in settings.
- **D26. Time zone.** Day maths stays in the browser's time zone. When the browser's zone differs
  from the Jira profile's, home shows a banner; it says times match if the two zones have the same
  offset for every 15 minutes of the week on show, and warns otherwise.

## Removed

- **D27.** Percentage allocations, "Fill from activity", scattered tickets (`spreadPrefixes`),
  per-week allocations, the old recurring schedules (`schedules`; scheduled meetings, D28, replace
  them and the old ones aren't converted), the sidebar settings panel, "Sync week to Jira" and the
  old planner (`TimesheetEngineService`). Old saved settings still load: unknown fields are ignored
  and `placeholderIssueKey` becomes `generalIssueKey`.

## Scheduled meetings

- **D28. Meetings come from your schedule.** You keep a list of your meetings in the app, each with
  a title, a ticket, a time and how it repeats. Recurring meetings are stored with the settings (a
  `meetings` list on `UserSettings`; old saved settings load with it empty). A meeting that doesn't
  repeat is added in step 2 and belongs to that week's draft only: it never goes into settings and
  is gone when the draft is saved or discarded. Saving a meeting in the form saves it straight away
  (settings for a recurring one, the draft for a one-off); nothing is written to Jira until step 5
  (D3).
- **D29. One meeting form.** `app-meeting-form` is used in step 2 (in a dialog) and on the Schedule
  page (in a dialog). Fields, in this order:
  - **Title**: required, trimmed, at most 120 characters. Error: "Give the meeting a title."
  - **Ticket**: required, key-shaped (the app's existing key pattern, letters then `-` and a
    number), upper-cased as typed. Error: "Enter a ticket key, like OPS-12."
  - **From** and **To**: `type="time"`, `step="900"`, quarter hours only; To after From, so at
    least 15 minutes. Error: "To must be after From." Defaults for a new meeting: 09:00–09:30.
  - **Repeats**: Doesn't repeat, Every working day, Weekly, Every 2 weeks, Every 4 weeks, Monthly.
    On the Schedule page, and when editing a recurring meeting anywhere, there is no "Doesn't
    repeat": turning a series into a one-off would silently remove it (end it with Ends on or
    Delete instead). Default: Weekly (Doesn't repeat in step 2).
  - **On** (Weekly, Every 2 weeks, Every 4 weeks): one or more weekdays, Mon to Sun, as a
    multiple-choice segmented control. Default: the weekday of Starts on. Error: "Choose at least
    one day."
  - **Monthly**: two choices, "On the [1st, 2nd, 3rd, 4th, last] [Monday … Sunday]" or "On day
    [1–31]". Defaults: the weekday and position of Starts on in its month (the 5th of a weekday is
    "last") and its day of the month; the first choice is selected.
  - **Starts on**: a date. Default: today on the Schedule page; in step 2, today if it is in the
    week being filled, else that week's first working day, so a new meeting shows in the week you
    are filling. For "Doesn't repeat" it is labelled **Date** and limited to the days of the week
    being filled (`min`/`max`); error "Choose a day in this week."
  - **Ends on**: optional date, not shown for "Doesn't repeat". Error: "Ends on can't be before
    Starts on." Hint: "Leave empty to keep it going."
  - A live line under the fields says what you'll get, e.g. "2nd Tuesday monthly · next on Tue 10
    Nov" (D33), or "Not in the next year" when nothing falls in the next 366 days.

  The dialog's buttons: **Cancel**, and **Add meeting** for a new one or **Save** for an existing
  one (disabled while anything is invalid, with the errors shown under their fields once touched or
  after pressing it). Editing an existing meeting also shows **Delete** (`btn btn-ghost btn-danger`,
  on the left).

- **D30. How meetings repeat.** `occurrences(meeting, weekStart, settings)` gives the meeting's
  occurrences in the week `[weekStart, weekStart + 7 days)`, in local time, each `start`–`end` on
  its date:
  - **Doesn't repeat**: on Starts on.
  - **Every working day**: every day whose ISO weekday is in the settings' `workDays` (as they are
    when the week is shown).
  - **Weekly, Every 2 weeks, Every 4 weeks**: on each chosen weekday, in weeks `n` = 0, 1, 2 … after
    the week (Monday to Sunday) that contains Starts on, when `n` is a multiple of 1, 2 or 4. Weeks
    are counted in calendar days, so a daylight-saving change never shifts the count.
  - **Monthly, on the nth weekday**: the 1st to 4th of that weekday in the month, or the last one.
  - **Monthly, on day N**: day N of the month; when the month is shorter, its last day. If that
    date isn't a working day, the meeting moves to the next working day, even into the next month
    (a meeting moved from 31 Oct shows in November's first week).
  - Weekly, every 2 or 4 weeks, and nth-weekday meetings happen on the day you chose, working day
    or not (logged as they are, D15).
  - **Starts on** and **Ends on** are inclusive and bound the date the meeting actually happens
    (after any move). A meeting with no occurrence in the week isn't shown in step 2 for that week.
- **D31. Step 2: which meetings did you go to?** It lists this week's occurrences of your recurring
  meetings and of the week's one-off meetings, grouped by day, in start order (ties as D16). Each
  row: a checkbox, the title, the time, the ticket key, the short repeat summary (D33) and **Edit**.
  Every occurrence is ticked by default. Unticking, and moving or resizing a meeting in the
  preview, change this week only (kept in the draft); the row shows the moved time with "moved
  this week". **Edit** opens the form for the whole meeting: for a recurring one, with the note
  "Changes apply to every week. To skip it this week, untick it instead."; saving updates settings
  at once and rebuilds the week, keeping the week's unticks but dropping its moves and resizes of
  that meeting. **Add meeting** opens the empty form. Leave and existing worklogs trim meetings
  (D13, D16); a meeting with nothing left is shown unticked and disabled with "Already logged".
  Ticket keys are checked against Jira; a ticked meeting on a key Jira doesn't know shows "No such
  ticket in Jira" and **Next** is disabled ("Fix the ticket for 1 meeting"). The comment is the
  meeting's title (D24). With no meetings this week, the step says "No meetings in your schedule
  this week." with **Add meeting** and a link to the Schedule page.
- **D32. The Schedule page.** At route `schedule`, opened from the **Schedule** button in the home
  header (icon `repeat`) and from step 2's link; **Week** goes back to home on the week you came
  from. It lists every recurring meeting, sorted by From then title, each with its title, ticket,
  time, full repeat summary (D33) and when it next happens: "Next: Today", "Next: Tue 10 Nov" (the
  first occurrence on or after today), or "Ended 26 Oct" for a meeting whose Ends on has passed.
  **Edit** opens the form; **Delete** asks first in a small dialog ("Delete Sprint planning?",
  "It won't be added to any week again, including weeks you haven't saved. Worklogs already in Jira
  don't change. To stop it from a date instead, set Ends on.", **Cancel** and **Delete**). With no
  meetings it shows "No recurring meetings yet" with **Add meeting**. Deleting a meeting also
  removes it from every draft.
- **D33. Repeat summaries.** Pure `repeatSummary(meeting, 'short' | 'full')`, British English:

  | Repeats           | Short (step 2)      | Full (Schedule page)                                                          |
  | ----------------- | ------------------- | ----------------------------------------------------------------------------- |
  | Doesn't repeat    | This week only      | (not listed)                                                                  |
  | Every working day | Every working day   | Every working day                                                             |
  | Weekly            | Weekly              | Weekly on Tuesday; Weekly on Tuesday and Thursday; Weekly on Mon, Wed and Fri |
  | Every 2 weeks     | Every 2 weeks       | Every 2 weeks on Wednesday                                                    |
  | Every 4 weeks     | Every 4 weeks       | Every 4 weeks on Monday                                                       |
  | Monthly, nth      | 2nd Tuesday monthly | 2nd Tuesday monthly; Last Friday monthly                                      |
  | Monthly, day N    | 15th monthly        | 15th monthly                                                                  |

  Full names for one or two weekdays, three-letter names for three or more (in Monday-first
  order). Ordinals: 1st, 2nd, 3rd, 4th … 21st, 22nd, 23rd … 31st. The full summary adds
  " from 16 Nov 2026" when Starts on is after today and " until 18 Dec 2026" when Ends on is set.

- **D34. Microsoft is gone.** No Outlook, Teams, Graph or MSAL code, settings, mock or dependency.
  Old saved settings still load: `microsoft`, `teamsIssueKey` and `meetingMappings` are ignored and
  not saved again. The wizard draft goes to version 2 (and 3 with scheduled meetings), so drafts
  saved before start fresh. The evidence checklist is Jira and GitHub only.
