# Phase 03: Settings model v2

> **Superseded in part:** the Microsoft settings and meeting mappings are removed by phase 20 (D34); meetings are in phase 21.

**Goal.** The settings the redesign needs, loaded safely from whatever is saved today.

**Read first.** `src/app/models/domain.ts`, `src/app/services/settings.service.ts` (+ spec),
`docs/timesheets-v2/decisions.md` (D5, D14, D17, D25, D27).

**Dependencies allowed.** None.

## Tasks

### 03.1 New fields

Add to `UserSettings` in `src/app/models/domain.ts`:

```ts
/** General work ticket, for time with no evidence. Replaces placeholderIssueKey. */
generalIssueKey: string;
/** Name of the Jira user field that says who tests a ticket. */
testerFieldName: string; // default 'Tester'
/** Tickets remembered for meetings. */
meetingMappings: MeetingMapping[]; // default []
microsoft: { tenantId: string; clientId: string; graphUrl: string };
// default { tenantId: '', clientId: '', graphUrl: 'https://graph.microsoft.com/v1.0' }
theme: 'system' | 'light' | 'dark'; // default 'system'
```

```ts
export interface MeetingMapping {
  id: string;
  /** Outlook seriesMasterId for recurring meetings; absent for one-offs. */
  seriesId?: string;
  /** The meeting's title as shown; matched case-insensitively and trimmed when seriesId is absent. */
  subject: string;
  issueKey: string;
  updatedAt: string; // ISO date-time
}
```

Keep every existing field for now (the old UI still uses them until phase 06; phase 18 removes
them).

### 03.2 Loading old settings

In `SettingsService.loadSettings`:

- Missing new fields get their defaults.
- `generalIssueKey` falls back to the saved `placeholderIssueKey` when absent.
- `meetingMappings` entries without `id`, `subject` or `issueKey` are dropped.
- Unknown fields are ignored; nothing throws on odd saved data.

### 03.3 Validation

A pure `validateSettings(settings): Record<string, string>` in
`src/app/services/settings-validation.ts` returning messages by field name:

- `startTime`: `HH:mm` on a quarter hour ("Use a time on the quarter hour, like 09:00").
- `hoursPerDay`: a multiple of 0.25, more than 0, at most 24.
- `lunchMinutes`: a multiple of 15 from 0 to 180.
- `workDays`: at least one day.
- `leaveIssueKey`, `generalIssueKey`: empty or a key like `ABC-123`.
- `testerFieldName`: not empty.
- `microsoft.tenantId` and `microsoft.clientId`: empty or a GUID; `graphUrl` an `http(s)` URL.

### 03.4 Meeting mapping helpers

Pure functions in `src/app/services/meeting-mappings.ts`:

- `findMapping(mappings, { seriesId, subject })`: by `seriesId` first, else by subject.
- `rememberMapping(mappings, { seriesId, subject, issueKey }, now)`: adds or replaces (same series,
  or same subject when no series) and returns a new array.
- `forgetMapping(mappings, id)`.
- `exportMappings(mappings): string` (pretty JSON) and `importMappings(text, existing)`: validates,
  merges (imported wins), returns `{ mappings, added, replaced, rejected }`.

## Tests

Loading: old settings with `placeholderIssueKey` only; settings with junk mappings; empty storage.
Validation: one passing and one failing case per rule. Mappings: series beats subject; subject
matching ignores case and spaces at the ends; import rejects entries without a key.

## Done when

- [ ] All of the above tested and passing; `npm run check` passes.
- [ ] Old settings saved by the current app load without error (test with a fixture copied from
      what the current app saves, with invented values).
