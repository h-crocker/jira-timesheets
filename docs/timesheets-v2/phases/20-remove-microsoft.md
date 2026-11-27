# Phase 20: Remove Microsoft 365

**Goal.** Take out everything to do with Outlook, Teams, Microsoft Graph and MSAL, so the app
works with Jira and GitHub alone and the bundle gets smaller. Scheduled meetings (phase 21) replace
the meetings that came from Outlook.

**Read first.** `docs/timesheets-v2/decisions.md` (D6, D7, D16–D19, D24, D34),
`docs/timesheets-v2/mockup.html` (Settings dialog, "1 Time off", "2 Meetings", "3 General work"),
`docs/timesheets-v2/estimation.md` (Step 1 table), the code from phase 11 and from commit
`e08500f` ("sign in with a pasted token or a token URL"): `git show --stat e08500f`.

**Dependencies allowed.** None added. Remove `@azure/msal-browser` with `npm uninstall` so
`package.json` and `package-lock.json` both lose it.

## Tasks

### 20.1 Services, mock and dependency

- Delete `src/app/services/microsoft-auth.service.ts`, `src/app/services/graph.service.ts`,
  `src/app/services/meeting-mappings.ts` and their specs.
- Delete `mock-graph-server.ts` and its spec; remove it (and `GRAPH_PORT`) from `mock-servers.ts`.
  `playwright.config.ts` no longer waits for port 3002; `e2e/support/setup.ts` (`useMocks`) no
  longer sets `graphUrl`.
- Delete `public/auth-redirect.html`.
- `npm uninstall @azure/msal-browser`. Remove anything in `angular.json` or `tsconfig*.json` that
  exists only for MSAL (for example an `allowedCommonJsDependencies` entry).

### 20.2 Settings

- `UserSettings` loses `microsoft`, `teamsIssueKey` and `meetingMappings`; `MeetingMapping`,
  `MicrosoftSettings`, `CalendarEventInfo`, `MeetingResponse` and `SentMessage` go from
  `src/app/models/domain.ts`. Their defaults, parsing and validation go from `settings.service.ts`
  and `settings-validation.ts`.
- Old saved settings that still have those fields load without error; the fields are ignored and
  not written back on the next save (D34).
- `app-settings-dialog`, as in the mockup: no Microsoft 365 connection (tenant ID, client ID,
  Graph API URL, the pasted token and token URL from `e08500f`, **Sign in with Microsoft** /
  **Sign out**, status badge); no **Teams chats ticket**; no **Meeting tickets** section, nav link,
  **Forget**, **Export** or **Import**. Outputs `signInMicrosoft` and `signOutMicrosoft` go, and so
  does their handling in the shell.

### 20.3 Evidence and estimation

- `evidence.service.ts` loads only Jira and GitHub; the wizard's loading checklist shows only those
  two (design.md, States). Statuses and "Not connected" handling for Outlook and Teams go, and so do
  the "Outlook isn't connected" / "Teams isn't connected" messages.
- `EvidenceKind` loses `'teams-message'`, and its row in the classifier, as estimation.md now says.
  `buildEstimateInput` adds no Teams evidence. The worked examples don't change (none uses it).

### 20.4 Wizard

- **Draft.** `WizardDraft` loses `meetings` (keyed by Outlook event id) and `bursts`, and goes to
  `version: 2`; a version 1 draft gives a fresh one (D34). Everything else in the draft stays.
- **Step 1.** Out-of-office suggestions (D18) go: `outOfOfficeSuggestions`, its use when a draft is
  created, and the "Out of office in Outlook …" badge.
- **Step 2.** `buildMeetingRows` (from Outlook events, responses, declined/cancelled, remembered
  tickets, **Remember**) goes, with the folded "Declined" section. Keep `buildMeetingBlocks` and its
  tests for trimming (D13, D16), re-typed on a neutral input
  `{ id, title, issueKey, start: Date, end: Date, attended: boolean }[]`, with the tie rule D16 now
  states (same start: longer first, then title). Phase 21 feeds it. Until then the step shows the
  empty state "No meetings in your schedule this week." with no buttons, and **Next** is enabled.
- **Step 3.** `src/app/wizard/bursts.ts`, its spec and the "From your Teams messages" section go;
  the step is just Other work, with the head text from the mockup and the empty text from design.md
  (States). The `teams:` item id prefix (phase 13.2) goes.
- **Step 5 and comments.** The "Teams chats" comment (D24) goes from `buildChanges`.

### 20.5 Tests and docs

- Update every spec and e2e test that used Microsoft: drop the Graph and auth tests and the
  "Signed in as Mock User" e2e; the journey (`e2e/journey.spec.ts`) skips its step 2 actions (phase
  21 adds new ones) and in step 3 only adds training with the form and draws a block; the
  robustness test "Microsoft not signed in" goes. Don't weaken any other assertion.
- The root `README.md` loses the Microsoft 365 set-up (Entra registration, token options, Graph
  API URL for the mocks) and the Teams privacy note.
- When done, this finds nothing (outside `docs/` and `node_modules/`):
  `grep -rniE "msal|graph\.microsoft|graphUrl|outlook|teams|microsoft|meetingMapping|auth-redirect|burst|localhost:3002" src e2e mock*.ts public README.md package.json angular.json playwright.config.ts`

### 20.6 Budget

Record the initial bundle size from `npm run build` before you start and after. It must not grow;
the budgets in `angular.json` don't change.

## Tests

Settings: old settings with `microsoft`, `teamsIssueKey` and `meetingMappings` load, and saving
them doesn't write those fields back. Draft: a version 1 draft gives a fresh version 2 draft.
Meeting blocks: overlap with an existing worklog trims; two overlapping meetings, the earlier
keeps; same start, the longer keeps; fully covered → "Already logged". Evidence: only Jira and
GitHub are loaded. e2e: the settings dialog and steps 1–3 pass `checkScreen` in all six projects;
the journey passes.

## Done when

- [ ] No Microsoft code, mock, setting, dependency or text is left (the grep in 20.5 is empty).
- [ ] Old settings and old drafts load without errors.
- [ ] Initial bundle no larger than before; budgets unchanged.
- [ ] `npm run check` passes.
