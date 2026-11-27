# Jira Timesheets

A zoneless Angular 22 app for filling in a week of Jira worklogs. It reads what you did that week
from Jira, GitHub, Outlook and Teams, proposes a timesheet, and writes it to Jira only when you
press save.

## What it does

**Home** shows the week's worklogs exactly as they are in Jira, read-only, with daily and weekly
totals. Move between weeks with the arrows, and **Copy** the week as a table to paste into Outlook,
Teams, Word, Excel or Confluence.

**Do my timesheet** opens a five-step wizard for the week on show. Every step shows a preview of the
week as it will be after saving, updated as you answer. Once the week has loaded you can visit the
steps in any order.

1. **Time off**: whole or half days of leave, logged on your leave ticket. Out-of-office events in
   Outlook are suggested.
2. **Meetings**: your Outlook meetings. Accepted meetings and ones you organise are ticked; choose a
   ticket for each and tick **Remember** to fill it in next time.
3. **General work**: bursts of Teams messages that don't name a ticket (unticked until you tick
   them, logged on your Teams chats ticket), plus training, support or anything else you add.
4. **Ticket work**: an estimate of which tickets the rest of your working time went on, from your
   commits, pushes, pull requests, reviews, Jira comments and status changes, including tickets you
   test. Time no evidence reaches goes to your general work ticket.
5. **Review and save**: drag or resize anything, untick what you don't want, then **Save N changes**.

**Saving.** Nothing is written to Jira before step 5, and then only the ticked changes. Worklogs
already in Jira are only changed or deleted if you edited them and left the change ticked. Every
write leaves the issue's estimate alone and notifies nobody. Up to four requests run at a time,
with a progress bar; rate limits and server errors are retried, and anything that still fails is
listed with a **Retry** button. Your answers are kept as a draft for each week until the week is
saved or you press **Discard draft**, so a reload loses nothing.

## Running it

Requires Node.js 22.22.3 or later (the Angular CLI refuses older 22.x releases).

```bash
npm ci
npm run mock-server   # mock Jira on :3000, GitHub on :3001 and Microsoft Graph on :3002
npm start             # the app on http://localhost:4200
```

Open settings with the gear button. Out of the box the app talks to the mock Jira at
`http://localhost:3000`, so you can try everything without a real account.

Jira Cloud sends no CORS headers, so a web page can't call it directly. `npm start` therefore relays
the app's Jira requests through the dev server (`proxy.conf.mjs`), which forwards them to
`https://<site>.atlassian.net` or a local mock and to nothing else. Always run the app with
`npm start`: a static build served elsewhere has no relay. GitHub and Microsoft Graph send CORS
headers, so the app calls them directly.

If requests fail, the `npm start` terminal shows the relay's error. A 401 means Jira rejected the
email or token. A 403 "XSRF check failed" means Jira saw a browser's request: restart `npm start`,
as the dev server only reads `proxy.conf.mjs` when it starts. Behind a TLS-inspecting corporate
proxy, start the app with `NODE_EXTRA_CA_CERTS=/path/to/ca.pem`.

To try saving without touching a real timesheet, use a free Atlassian Cloud developer site
(<https://go.atlassian.com/cloud-dev>) rather than your company's Jira.

## Connecting your accounts

All of these are in **Settings → Connections**.

### Jira

Enter your site (for example `https://your-site.atlassian.net`), your Atlassian email (for example
`you@example.com`) and an [API token](https://id.atlassian.com/manage-profile/security/api-tokens).

In **Settings → Tickets**, set the **Leave ticket** (for example `LEAVE-1`) and the **General work
ticket** (for example `GEN-1`), used for time with no evidence. The **Teams chats ticket** is used
for the Teams bursts you tick in step 3; leave it empty to use the general work ticket. **Tester
field** is the name of the Jira user field that says who tests a ticket (`Tester` by default):
tickets where it's you count as your work.

### GitHub

Create a [classic token](https://github.com/settings/tokens) with the `repo` scope, so that private
repositories and your pushes are visible (authorise it for SSO if your organisation enforces it). A
fine-grained token may not show pushes. Leave the API URL empty for github.com, or use your GitHub
Enterprise Server's `https://host/api/v3`. Optionally limit the search to some organisations.

To use the mock, enter any token and `http://localhost:3001`.

### Microsoft 365 (Outlook and Teams)

Meetings come from Outlook and messages from Teams chats through Microsoft Graph. You need an app
registration in your organisation's Microsoft Entra ID:

1. In the [Entra admin centre](https://entra.microsoft.com), go to **App registrations → New
   registration**. Give it a name and choose single tenant (accounts in this organisational directory
   only).
2. In **Authentication**, **Add a platform → Single-page application** with the redirect URI
   `http://localhost:4200/auth-redirect.html`.
3. In **API permissions**, add **Microsoft Graph → Delegated permissions**: `User.Read`,
   `Calendars.Read` and `Chat.Read`. Grant admin consent if your organisation requires it.
4. Copy the **Directory (tenant) ID** and **Application (client) ID** from the registration's
   overview into **Settings → Connections** (Microsoft 365), save, and press **Sign in with Microsoft**.

To use the mock, set **Graph API URL** to `http://localhost:3002/v1.0`.

#### No client ID? Use a token instead

If your organisation won't register an app, you can hand the app a Graph access token and skip
sign-in. Under **Settings → Connections → Microsoft 365**, expand **No client ID? Use a token
instead** and leave Tenant ID and Application (client) ID blank. The Teams chat scan needs
`Chat.Read`, which a token from a calendar-only tool won't have; meetings only need
`Calendars.Read`.

Get a token with a Microsoft client that your tenant already trusts, for example the Azure CLI:

```bash
az login --allow-no-subscriptions
az account get-access-token --resource https://graph.microsoft.com
```

This signs in as the Azure CLI or Microsoft Graph PowerShell, not as this app, and it shows in your
tenant's sign-in logs; conditional-access rules can still block it. Then either:

- **Paste the token** into **Graph access token**. It lasts about an hour — long enough for one
  timesheet — and you paste a fresh one next time.
- **Point at a token URL.** Set **Token URL** to a local address a small helper keeps a fresh token
  at (the app reads it before the pasted token). The helper re-runs `az account get-access-token`
  and serves the result as plain text, or as the JSON `az` prints (the app reads `accessToken` from
  it). It must allow this app's origin (CORS) or be served through the same origin.

## How ticket time is estimated

Each piece of evidence pulls nearby free time towards its ticket. Work (a commit) pulls mostly the
time before it; starting a ticket (moving it to In Progress) pulls the time after it; finishing (a
pull request, moving the ticket on) pulls the time before it. Between two pieces of evidence for
the same ticket, with nothing finished in between, the ticket owns the gap unless other evidence is
closer. Reviews, comments and pushes are placed first, at the times they happened. Existing
worklogs, leave, meetings and general work are never moved, everything is on a 15-minute grid, and
nothing is random.

The exact rules, with worked examples, are in
[docs/timesheets-v2/estimation.md](docs/timesheets-v2/estimation.md).

## Privacy

Everything stays in your browser. Settings, credentials and drafts are kept in `localStorage` and
only sent to the service they belong to. Teams message text is never stored: it is scanned in memory
for ticket keys and dropped, keeping only the time, the chat and the keys found. The app only reads
your own worklogs; colleagues' worklogs on shared issues are never shown, changed or deleted.

## Scripts

| Command                     | What it does                                                                |
| --------------------------- | --------------------------------------------------------------------------- |
| `npm start`                 | The app on <http://localhost:4200>, with the Jira relay                     |
| `npm run mock-server`       | Mock Jira, GitHub and Microsoft Graph servers                               |
| `npm test -- --watch=false` | Unit tests once                                                             |
| `npm run test:tz`           | Unit tests in three time zones (UTC, Europe/London, America/New_York)       |
| `npm run e2e`               | End-to-end tests with Playwright, against the mocks                         |
| `npm run check`             | Everything: formatting, style lint, design tokens, tests, build, end-to-end |

## More

How the app is being built, and every product decision, is in
[docs/timesheets-v2/](docs/timesheets-v2/README.md).
