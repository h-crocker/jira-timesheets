# Phase 11: Microsoft 365 (Outlook and Teams)

> **Superseded in part:** everything in this phase is removed by phase 20 (D6, D34).

**Goal.** Sign in with Microsoft in the browser and read the week's calendar events and the times
of Teams chat messages you sent, through Microsoft Graph, with a mock for tests.

**Read first.** `docs/timesheets-v2/decisions.md` (D6, D7, D16, D18), `mock-servers.ts`,
`mock-github-server.ts` (as a model for a small mock), `src/app/services/settings.service.ts`,
`src/app/components/settings-dialog/*`, `angular.json`.

**Dependencies allowed.** Runtime: `@azure/msal-browser` (latest 4.x or 5.x). Nothing else.

## Tasks

### 11.1 Sign-in

`src/app/services/microsoft-auth.service.ts`:

- Loads `@azure/msal-browser` with a dynamic `import()` so it isn't in the initial bundle.
- `PublicClientApplication` with `clientId` and authority
  `https://login.microsoftonline.com/<tenantId>` from settings, `redirectUri` =
  `${location.origin}/auth-redirect.html`, cache in `localStorage`.
- `signIn()`: `loginPopup` with scopes `User.Read`, `Calendars.Read`, `Chat.Read`.
- `getToken()`: `acquireTokenSilent`, falling back to `acquireTokenPopup` on
  `InteractionRequiredAuthError`.
- `signOut()`: `logoutPopup` (or clear the account from the cache).
- `account` signal: `{ name, username } | null`.
- When `settings.microsoft.graphUrl` starts with `http://localhost`, skip MSAL entirely: signed in
  as "Mock User" with token `mock`.

Add `public/auth-redirect.html`: a blank page (MSAL's recommended popup redirect target), with
`<title>Signing in…</title>` and no scripts.

### 11.2 Graph reads

`src/app/services/graph.service.ts` (base URL from settings, bearer token from the auth service,
follows `@odata.nextLink`, at most 4 requests at a time, 429 handled like D23):

- `fetchMe()`: `/me` → `{ id, displayName }`.
- `fetchEvents(from, to)`: `/me/calendarView?startDateTime=…&endDateTime=…&$top=100` with
  `$select=id,subject,start,end,isAllDay,isCancelled,showAs,responseStatus,seriesMasterId,type,organizer,isOrganizer`
  and header `Prefer: outlook.timezone="UTC"`. Map to
  `CalendarEventInfo { id, subject, start: Date, end: Date, isAllDay, isCancelled, showAs, response: 'organizer' | 'accepted' | 'tentativelyAccepted' | 'declined' | 'notResponded' | 'none', seriesId?, organizerName }`
  (`response` is `'organizer'` when `isOrganizer`).
- `fetchSentMessages(from, to)`: `/me/chats?$expand=lastMessagePreview&$orderby=lastMessagePreview/createdDateTime desc&$top=50`,
  stopping at the first chat whose last message is older than `from`; for each remaining chat
  `/me/chats/{id}/messages?$top=50&$orderby=createdDateTime desc&$filter=createdDateTime lt <to>`,
  paging until messages are older than `from`. Keep only `messageType === 'message'` sent by you
  (`from.user.id === me.id`) in `[from, to)`. For each, strip HTML from `body.content`, find
  ticket keys with the existing key pattern, and return only
  `SentMessage { id, chatId, at: Date, issueKeys: string[] }`. Never keep or log the text (D7).

### 11.3 Mock Graph server

`mock-graph-server.ts` on port 3002 (`GRAPH_PORT`), CORS like the GitHub mock, under `/v1.0`:
`/me`, `/me/calendarView`, `/me/chats`, `/me/chats/{id}/messages`, with `@odata.nextLink` paging.
Seed "this week": a daily stand-up series, a sprint planning (series), a one-off design review you
organise, a tentative lunch talk, a declined town hall, a cancelled meeting, an all-day event, a
Friday afternoon out-of-office event; three chats with messages from you and others, some naming
seeded ticket keys and some not, including a burst of messages. Start it from `mock-servers.ts`.
Spec file testing the endpoints and paging. All names invented.

### 11.4 Settings wiring

**Sign in with Microsoft** / **Sign out** in the settings dialog now work; the badge shows
"Signed in as <name>" or the error. `useMocks` in `e2e/support/setup.ts` sets `graphUrl` to
`http://localhost:3002/v1.0`, and `playwright.config.ts` waits for port 3002 too.

Trying it by hand must work as it does for the Jira and GitHub mocks: with `npm run mock-server`
and `npm start` running, entering `http://localhost:3002/v1.0` in the settings dialog's **Graph API
URL** field (phase 07) and saving makes the app sign in as "Mock User" and read the mock's calendar
and chats. Changing the Graph API URL signs out of any previous Microsoft account.

### 11.5 Budget

The initial bundle must stay under the warning budget (MSAL is lazy-loaded).

## Tests

Graph service against the mock: events mapped with the right `response`; paging followed; only your
messages in range returned; keys found in HTML bodies; no message text in the result object
(assert the keys of each returned object). Auth service: mock mode skips MSAL. e2e: starting
without `graphUrl` preset, type `http://localhost:3002/v1.0` into **Graph API URL** in the settings
dialog, save, and see "Signed in as Mock User".

## Done when

- [ ] Tests pass; `npm run check` passes; initial bundle under budget.
- [ ] README instructions for the Entra app registration are drafted in this phase's report (phase
      18 adds them to the README): SPA platform, redirect URI
      `http://localhost:4200/auth-redirect.html`, delegated `User.Read`, `Calendars.Read`,
      `Chat.Read`; and, for trying the mocks by hand, setting **Graph API URL** to
      `http://localhost:3002/v1.0`.
