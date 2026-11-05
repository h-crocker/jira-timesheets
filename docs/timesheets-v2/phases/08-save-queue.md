# Phase 08: Safe, parallel Jira writes

**Goal.** A save queue that creates, updates and deletes worklogs safely, four at a time, reports
progress, and carries on past refusals.

**Read first.** `docs/timesheets-v2/decisions.md` (D21–D24), `src/app/services/jira-integration.service.ts`
(+ spec), `src/app/services/map-limited.ts`, `mock-jira-server.ts` (+ spec),
`node_modules/jira.js/dist/cloud/parameters/{addWorklog,updateWorklog,deleteWorklog}.d.ts`.

**Dependencies allowed.** None.

## Tasks

### 08.1 Worklog writes with safe parameters

In `JiraIntegrationService`: `createWorklog`, a new `updateWorklog(issueKey, worklogId, started,
timeSpentSeconds, comment?)` and `deleteWorklog` all pass `adjustEstimate: 'leave'` and
`notifyUsers: false`. Never send `overrideEditableFlag`. Created worklogs keep the
`jira-timesheets` property.

### 08.2 Mock support

In `mock-jira-server.ts`: support `PUT /rest/api/3/issue/{key}/worklog/{id}`; record every write's
method, path and query (a `writes()` export, cleared by `resetMockJira`); reject an `adjustEstimate`
outside `new|leave|manual|auto` with 400; `lockIssue(key)` makes writes to that issue fail with 400
and Jira's error shape; `failNext(status, count, headers?)` makes the next N writes fail with that
status (for 429 with `Retry-After`, 500, 401). Test each in the mock's spec.

### 08.3 The queue

`src/app/services/save-queue.ts`:

```ts
export type WorklogChange =
  | {
      id: string;
      kind: 'create';
      issueKey: string;
      started: Date;
      timeSpentSeconds: number;
      comment: string;
    }
  | {
      id: string;
      kind: 'update';
      issueKey: string;
      worklogId: string;
      started: Date;
      timeSpentSeconds: number;
      comment?: string;
    }
  | { id: string; kind: 'delete'; issueKey: string; worklogId: string };

export interface SaveResult {
  id: string;
  status: 'saved' | 'failed' | 'skipped';
  message?: string;
}
export interface SaveProgress {
  total: number;
  saved: number;
  failed: number;
  skipped: number;
  inFlight: number;
}

export async function saveChanges(
  changes: WorklogChange[],
  writer: WorklogWriter,
  options: {
    concurrency?: number;
    signal?: AbortSignal;
    onProgress?: (p: SaveProgress) => void;
    sleep?: (ms: number) => Promise<void>;
  },
): Promise<SaveResult[]>;
```

```ts
export interface WorklogWriter {
  create(change: Extract<WorklogChange, { kind: 'create' }>): Promise<void>;
  update(change: Extract<WorklogChange, { kind: 'update' }>): Promise<void>;
  delete(change: Extract<WorklogChange, { kind: 'delete' }>): Promise<void>;
}

/** What every Jira write throws. `status` is null for a network error. */
export class JiraWriteError extends Error {
  constructor(
    message: string, // Jira's errorMessages and errors joined with "; ", else the status text
    readonly status: number | null,
    readonly retryAfterSeconds: number | null, // from the Retry-After header, when present
  ) {
    super(message);
  }
}
```

`JiraIntegrationService` gets a `worklogWriter()` that adapts its three methods to `WorklogWriter`,
catching jira.js errors and rethrowing them as `JiraWriteError`.

Rules (D23): concurrency 4; creates and updates first, then deletes; 429 waits `Retry-After`
seconds (else 1, 2, 4 s) and retries up to 3 times; 5xx or network error retries once after 1 s;
other 4xx → `failed` with Jira's `errorMessages`/`errors` joined; 401 → that change `failed` with
"Jira rejected your credentials" and every change not yet started `skipped`; `signal` aborted →
changes not yet started `skipped`. `onProgress` after every change.

## Tests

With a fake writer and a fake `sleep`: never more than 4 in flight (count them); deletes start only
after all creates/updates finished; a 429 with `Retry-After: 2` waits 2000 ms then succeeds; a 400
fails that change and the rest are saved; a 401 skips the rest; aborting skips what hasn't started;
progress counts add up. Against the mock: every recorded write has `adjustEstimate=leave` and
`notifyUsers=false`; a locked issue's change fails with the mock's message.

## Done when

- [ ] All tests above pass; `npm run check` passes.
- [ ] Nothing in the UI changes yet.
