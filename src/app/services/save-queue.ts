import { mapLimited } from './map-limited';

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
    this.name = 'JiraWriteError';
  }
}

// D23: four at a time; a 429 is retried up to 3 times, a 5xx or network error once.
export const DEFAULT_CONCURRENCY = 4;
const RATE_LIMIT_RETRIES = 3;
const SERVER_RETRY_MS = 1000;
const REJECTED_CREDENTIALS = 'Jira rejected your credentials';

const realSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function write(writer: WorklogWriter, change: WorklogChange): Promise<void> {
  switch (change.kind) {
    case 'create':
      return writer.create(change);
    case 'update':
      return writer.update(change);
    case 'delete':
      return writer.delete(change);
  }
}

/**
 * Writes `changes` to Jira, `concurrency` at a time: creates and updates first, then deletes, so
 * that time is never missing from Jira while a replacement is still being written. A refusal fails
 * only its own change; rejected credentials or `signal` stop everything not yet started.
 * Results come back in the order of `changes`.
 */
export async function saveChanges(
  changes: WorklogChange[],
  writer: WorklogWriter,
  options: {
    concurrency?: number;
    signal?: AbortSignal;
    onProgress?: (p: SaveProgress) => void;
    /** Each change as it finishes, so failures can be shown while the rest carries on. */
    onResult?: (result: SaveResult) => void;
    sleep?: (ms: number) => Promise<void>;
  },
): Promise<SaveResult[]> {
  const {
    concurrency = DEFAULT_CONCURRENCY,
    signal,
    onProgress,
    onResult,
    sleep = realSleep,
  } = options;
  const progress: SaveProgress = {
    total: changes.length,
    saved: 0,
    failed: 0,
    skipped: 0,
    inFlight: 0,
  };
  const results = new Map<string, SaveResult>();
  let credentialsRejected = false;

  const settle = (result: SaveResult) => {
    results.set(result.id, result);
    progress[result.status]++;
    onProgress?.({ ...progress });
    onResult?.(result);
  };

  const attempt = async (change: WorklogChange): Promise<SaveResult> => {
    let rateLimitRetries = 0;
    let retriedFailure = false;
    for (;;) {
      try {
        await write(writer, change);
        return { id: change.id, status: 'saved' };
      } catch (error) {
        const { status, retryAfterSeconds, message } =
          error instanceof JiraWriteError
            ? error
            : new JiraWriteError(
                error instanceof Error ? error.message : String(error),
                null,
                null,
              );
        if (status === 429 && rateLimitRetries < RATE_LIMIT_RETRIES) {
          await sleep((retryAfterSeconds ?? 2 ** rateLimitRetries) * 1000);
          rateLimitRetries++;
          continue;
        }
        if ((status === null || status >= 500) && !retriedFailure) {
          await sleep(SERVER_RETRY_MS);
          retriedFailure = true;
          continue;
        }
        if (status === 401) {
          credentialsRejected = true;
          return { id: change.id, status: 'failed', message: REJECTED_CREDENTIALS };
        }
        return { id: change.id, status: 'failed', message };
      }
    }
  };

  const run = async (change: WorklogChange) => {
    if (credentialsRejected || signal?.aborted === true) {
      settle({ id: change.id, status: 'skipped' });
      return;
    }
    progress.inFlight++;
    const result = await attempt(change);
    progress.inFlight--;
    settle(result);
  };

  const writesFirst = changes.filter((change) => change.kind !== 'delete');
  const deletes = changes.filter((change) => change.kind === 'delete');
  await mapLimited(writesFirst, concurrency, run);
  await mapLimited(deletes, concurrency, run);
  return changes.map((change) => results.get(change.id) as SaveResult);
}
