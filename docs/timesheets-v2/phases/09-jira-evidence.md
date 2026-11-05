# Phase 09: Jira evidence

**Goal.** Everything you did in Jira around a week, as `Evidence`: your comments and status changes
on any ticket, tickets you test, and the tickets you have in progress.

**Read first.** `docs/timesheets-v2/estimation.md` ("The function", "Step 1"),
`docs/timesheets-v2/decisions.md` (D8, D9), `src/app/services/jira-integration.service.ts` (+ spec),
`mock-jira-server.ts` (+ spec, especially `parseJql`).

**Dependencies allowed.** None.

## Tasks

### 09.1 Estimation types

Create `src/app/estimation/types.ts` and `src/app/estimation/constants.ts` exactly as in
estimation.md (they're shared by phases 09–12).

### 09.2 Jira reads

Add to `JiraIntegrationService` (all through the existing client and relay):

- `fetchProfile(): Promise<{ accountId; displayName; timeZone }>` (`/myself`, cached like the
  account id is now).
- `fetchStatuses(): Promise<Map<statusId, { name; category: 'new' | 'indeterminate' | 'done' }>>`
  (`GET /rest/api/3/status`; `statusCategory.key`).
- `findFieldId(name): Promise<string | null>` (`GET /rest/api/3/field`, case-insensitive name match).
- `fetchTouchedIssues(from: Date, to: Date): Promise<TouchedIssue[]>`: one JQL search:
  `issue in updatedBy("<accountId>", "<from>", "<to>") OR (worklogAuthor = currentUser() AND worklogDate >= "<from>" AND worklogDate <= "<to>")`,
  plus `OR (<testerField> = currentUser() AND updated >= "<from>")` when the tester field exists
  (use `cf[<number>]` from the field id). Dates `yyyy-MM-dd`. Fields: summary, status, assignee,
  created, and the tester field.
- `fetchChangelog(key)` and `fetchComments(key)`, both paginated (`startAt`/`maxResults`/`total`).
- `fetchInProgressAssigned(): Promise<{ key; summary; since?: Date }[]>`: JQL
  `assignee = currentUser() AND statusCategory = "In Progress"`.

Requests run at most 4 at a time (`mapLimited`).

### 09.3 Mapping to evidence

`src/app/estimation/evidence-from-jira.ts`, pure:

```ts
export function evidenceFromJira(input: {
  accountId: string;
  issues: {
    key: string;
    summary: string;
    testerAccountId?: string;
    changelog: ChangelogEntry[];
    comments: JiraComment[];
  }[];
  statuses: Map<string, { name: string; category: 'new' | 'indeterminate' | 'done' }>;
  from: Date; // timeline start
  to: Date; // timeline end
}): Evidence[];
```

- A comment you wrote (author `accountId`) created in `[from, to)` → `jira-comment`, label
  "Commented in Jira".
- A status change you made in `[from, to)` → `jira-transition` with `toStatusName`,
  `toStatusCategory` (from `statuses` by the item's `to` id) and `asTester` (the issue's tester is
  you), label "Moved <from name> → <to name>".
- Also take the single **latest** status change you made **before** `from`, and include it only if
  it is a start anchor (not as Tester, category `indeterminate`, name without `NOT_STARTED_WORDS`).
  If that latest change is anything else, include nothing from before `from`. Its `at` stays the
  real time (estimation snaps it to the timeline's start).
- Ids: `jira:<key>:comment:<id>` and `jira:<key>:transition:<historyId>:<itemIndex>`.

### 09.4 Mock

Extend the mock: `/myself` returns `timeZone`; `/status`; `/field` with a custom user field named
"Tester" (`customfield_10050`); issues with changelogs (status transitions by you and by someone
else) and comments by you and others; `parseJql` understands the clauses above (it may ignore the
date arguments of `updatedBy` but must check the account id); a seeded ticket where you're the
Tester. Keep the seed relative to "this week" like the existing seed. All names invented.

## Tests

Mapper: your comment in range included, someone else's excluded, one outside range excluded; a
transition to "In Progress" not as Tester; a transition as Tester; "In Review" (category
`indeterminate`) keeps its name so estimation treats it as finish; the latest pre-range start
transition included and an older one not; a pre-range finish transition not included; a start
followed by a finish, both before the range, gives nothing. Service
against the mock: the JQL sent contains `updatedBy` with the account id and the tester clause;
pagination of changelog and comments works.

## Done when

- [ ] Tests pass; `npm run check` passes.
- [ ] No UI changes.
