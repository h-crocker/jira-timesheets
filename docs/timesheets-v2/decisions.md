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
  step 5, and only the ticked changes. (Drafts and meeting-ticket mappings are saved locally as you
  go.)
- **D4. Drafts survive a reload.** Wizard answers are kept per week in `localStorage` until the week
  is saved successfully (then the draft is deleted) or you press **Discard draft**.
- **D5. Settings live in a dialog.** Connection details, working week, tickets, meeting tickets and
  appearance are in a modal HTML `<dialog>` opened from the gear button. Nothing else on screen
  shows settings.

## Data sources

- **D6. Microsoft Graph only.** Meetings come from Outlook and messages from Teams chats through
  Microsoft Graph, signed in with MSAL in the browser (delegated permissions `User.Read`,
  `Calendars.Read`, `Chat.Read`). No `.ics` fallback. Recurring schedules in settings are removed.
  Teams channel messages need admin-consented permissions and are out of scope.
- **D7. Teams message text is never stored.** Message bodies are scanned in memory for ticket keys
  and dropped. Only the time, chat id and the keys found are kept.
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
- **D14. Everything is on a 15-minute grid.** Meetings are rounded to the nearest quarter hour at
  both ends (minimum 15 minutes); everything the wizard creates starts and ends on a quarter hour.
  Settings only allow a start time on a quarter hour, hours a day in quarter hours and lunch in
  15-minute steps.
- **D15. Days aren't padded or capped.** The estimate only fills free working time, so it never
  adds time beyond a day's working hours itself. Existing worklogs, meetings and other things you
  enter are logged as they are, even outside working hours or over the day's hours; step 5 warns
  about it.
- **D16. Meetings.** Accepted meetings and ones you organise are ticked by default; tentative and
  unanswered ones are shown unticked; declined and cancelled ones are folded away under "Declined";
  all-day events and events shown as out of office aren't meetings. A meeting overlapping an existing worklog or leave is trimmed
  around it, and dropped if nothing is left. Of two overlapping attended meetings, the one that
  starts first keeps the time.
- **D17. Meeting tickets are remembered.** Choosing a ticket for a meeting with **Remember** ticked
  saves a mapping: recurring meetings by series id, others by title (case-insensitive, trimmed).
  Next time the ticket is filled in and shown as "Remembered". Mappings can be removed, exported and
  imported in settings.
- **D18. Out of office suggests time off.** An Outlook event marked "out of office" covering at least
  half of a morning or afternoon preselects that half (or the whole day) in step 1 the first time a
  draft is created. You can change it.
- **D19. Teams activity is a suggestion.** Messages without a ticket key are grouped into bursts in
  step 3. They are unticked by default; ticking one logs it as general work, on the Teams chats
  ticket from settings (the general work ticket when that's empty). You can change the ticket per
  burst. Bursts are trimmed around everything earlier and around other work you've added.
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
- **D24. Worklog comments.** Leave: the leave comment. Meeting: the meeting's title. Teams burst:
  "Teams chats". Other work: "Kind: description" (or just the kind). Review: "Review: owner/repo#123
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
  per-week allocations, recurring schedules, the sidebar settings panel, "Sync week to Jira" and the
  old planner (`TimesheetEngineService`). Old saved settings still load: unknown fields are ignored
  and `placeholderIssueKey` becomes `generalIssueKey`.
