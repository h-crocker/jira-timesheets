# Phase 07: Settings dialog

> **Superseded in part:** the Microsoft 365 connection and Meeting tickets are removed by phase 20 (D34).

**Goal.** All settings in one modal `<dialog>`, opened from the gear.

**Read first.** `docs/timesheets-v2/mockup.html` ("Settings dialog" screen),
`docs/timesheets-v2/design.md`, `docs/timesheets-v2/decisions.md` (D5, D17, D25),
`src/app/services/settings.service.ts`, `src/app/services/settings-validation.ts`,
`src/app/services/meeting-mappings.ts`, `src/app/components/settings-panel/*` (old, for field
behaviour only).

**Dependencies allowed.** None.

## Tasks

### 07.1 The dialog

`app-settings-dialog` (display component, `src/app/components/settings-dialog/`) inside `app-dialog`, with the left section nav
(Connections, Working week, Tickets, Meeting tickets, Appearance; clicking scrolls the body to the
section and marks it `aria-current`), hidden below 720px as in the mockup. It edits a local copy of everything in it, meeting tickets included
(**Forget** and **Import** change the copy; **Export** exports the copy); **Save** emits the whole
copy, **Cancel**/×/Escape discards it, undoing any forget or import. Save is disabled while
`validateSettings` returns errors, which show under their fields (`.field-error`, `.is-invalid`).

### 07.2 Connections

- **Jira**: site, email, API token (password field). A status badge: "Connected as <display name>"
  after a successful `/myself`, "Not connected", or the error. **Test connection** checks without
  saving.
- **GitHub**: API URL, token, organisations (comma-separated, hint as in the mockup), and a
  **Test connection** button. Status badge: "Connected as <login>" from `/user`, "Not connected",
  or the error.
- Jira and GitHub statuses are checked when the dialog opens (if credentials are saved) and when
  **Test connection** is pressed.
- **Microsoft 365**: tenant ID, client ID, Graph API URL (`settings.microsoft.graphUrl`, default
  `https://graph.microsoft.com/v1.0`, with the hint from the mockup), a status badge, and **Sign in
  with Microsoft** / **Sign out** buttons that emit events. Until phase 11 the page handles them by showing "Available
  after the Microsoft step is built" in the badge. The hint text from the mockup.
- Clearing a token field and saving clears those credentials (as the old panel's "Clear
  credentials" did).

### 07.3 Working week, tickets, appearance

Start time (`type="time"`, `step="900"`), hours a day, lunch minutes, working days, leave
ticket, general work ticket, tester field name, theme (System/Light/Dark, applied when saved).

Build two display components here, used again by the wizard:

- `app-segmented` (`src/app/components/segmented/`): inputs `options: { value: string; label: string }[]`,
  `value: string | string[]`, `multiple` (default false), `label` (the group's `aria-label`);
  output `valueChange`. Buttons with `aria-pressed`, markup and classes as the mockup's
  `.segmented`. Used for working days (multiple), theme, and step 1.
- `app-ticket-input` (`src/app/components/ticket-input/`): inputs `value`, `label`,
  `options: { key: string; summary: string }[]`, `error: string | null`, `size: 'md' | 'sm'`;
  output `valueChange` (upper-cased, trimmed). Renders `.input` (`.input-sm` when small) with a
  `<datalist>` of the options ("KEY" with the summary as the option label), `.is-invalid` and a
  `.field-error` when `error` is set. Used for the leave and general tickets here, and in steps 2–4.

### 07.4 Meeting tickets

List of mappings (title, "Series" badge when it has a series id, ticket, **Forget**). **Export**
downloads `meeting-tickets.json`; **Import** reads a chosen file and reports
"Added N, replaced N, skipped N".

### 07.5 Wire it up

The gear in the header and **Open settings** on home's empty state open it. Saving writes through
`SettingsService` and, when Jira credentials changed, clears the week cache and reloads.

## Tests

Dialog component: Save disabled with an invalid start time; Cancel emits nothing; Save emits the
edited copy. Page: saving new Jira credentials reloads the week. e2e: open with the gear, tab through
every field (focus never leaves the dialog), Escape closes, `checkScreen` with the dialog open in all
six projects.

## Done when

- [ ] Matches the mockup's settings dialog in light and dark at all three widths.
- [ ] Every field has a label; keyboard-only use works.
- [ ] `npm run check` passes.
