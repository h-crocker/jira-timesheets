import {
  JiraWriteError,
  saveChanges,
  type SaveProgress,
  type WorklogChange,
  type WorklogWriter,
} from './save-queue';

const STARTED = new Date('2026-10-01T09:00:00Z');

function create(id: string, issueKey = 'WEB-142'): WorklogChange {
  return { id, kind: 'create', issueKey, started: STARTED, timeSpentSeconds: 900, comment: 'Work' };
}

function update(id: string, issueKey = 'WEB-142'): WorklogChange {
  return {
    id,
    kind: 'update',
    issueKey,
    worklogId: `w-${id}`,
    started: STARTED,
    timeSpentSeconds: 900,
  };
}

function remove(id: string, issueKey = 'WEB-142'): WorklogChange {
  return { id, kind: 'delete', issueKey, worklogId: `w-${id}` };
}

/**
 * A writer that takes a moment over each write and fails as `outcome` says: return an error to
 * throw it, or nothing to succeed. `attempt` counts from 1 for each change.
 */
function fakeWriter(outcome: (change: WorklogChange, attempt: number) => Error | void = () => {}) {
  const attempts = new Map<string, number>();
  const log: string[] = [];
  let inFlight = 0;
  let maxInFlight = 0;
  const write = async (change: WorklogChange) => {
    const attempt = (attempts.get(change.id) ?? 0) + 1;
    attempts.set(change.id, attempt);
    inFlight++;
    maxInFlight = Math.max(maxInFlight, inFlight);
    log.push(`start ${change.id}`);
    await new Promise((resolve) => setTimeout(resolve, 1));
    inFlight--;
    log.push(`end ${change.id}`);
    const error = outcome(change, attempt);
    if (error !== undefined) {
      throw error;
    }
  };
  const writer: WorklogWriter = { create: write, update: write, delete: write };
  return {
    writer,
    log,
    attempts,
    maxInFlight: () => maxInFlight,
  };
}

function fakeSleep() {
  const waits: number[] = [];
  const sleep = (ms: number) => {
    waits.push(ms);
    return Promise.resolve();
  };
  return { sleep, waits };
}

const statuses = (results: Array<{ id: string; status: string }>) =>
  Object.fromEntries(results.map(({ id, status }) => [id, status]));

describe('saveChanges', () => {
  it('never has more than 4 writes in flight', async () => {
    const changes = Array.from({ length: 12 }, (_, i) => create(`c${i}`));
    const fake = fakeWriter();
    const results = await saveChanges(changes, fake.writer, { sleep: fakeSleep().sleep });
    expect(fake.maxInFlight()).toBe(4);
    expect(results.every((result) => result.status === 'saved')).toBe(true);
  });

  it('honours a lower concurrency', async () => {
    const fake = fakeWriter();
    await saveChanges([create('a'), create('b'), create('c')], fake.writer, { concurrency: 1 });
    expect(fake.maxInFlight()).toBe(1);
  });

  it('starts deletes only after every create and update has finished', async () => {
    const changes = [remove('d1'), create('c1'), update('u1'), remove('d2'), create('c2')];
    const fake = fakeWriter();
    const results = await saveChanges(changes, fake.writer, {});

    const firstDelete = fake.log.findIndex((entry) => entry.startsWith('start d'));
    const lastOther = Math.max(...['c1', 'u1', 'c2'].map((id) => fake.log.indexOf(`end ${id}`)));
    expect(firstDelete).toBeGreaterThan(lastOther);
    // Results come back in the order the changes were given.
    expect(results.map((result) => result.id)).toEqual(['d1', 'c1', 'u1', 'd2', 'c2']);
  });

  it('waits for Retry-After on a 429, then succeeds', async () => {
    const fake = fakeWriter((change, attempt) =>
      change.id === 'a' && attempt === 1
        ? new JiraWriteError('Rate limit exceeded.', 429, 2)
        : undefined,
    );
    const { sleep, waits } = fakeSleep();
    const results = await saveChanges([create('a'), create('b')], fake.writer, { sleep });
    expect(waits).toEqual([2000]);
    expect(statuses(results)).toEqual({ a: 'saved', b: 'saved' });
  });

  it('backs off 1, 2 and 4 seconds on a 429 without Retry-After, then gives up', async () => {
    const fake = fakeWriter(() => new JiraWriteError('Rate limit exceeded.', 429, null));
    const { sleep, waits } = fakeSleep();
    const results = await saveChanges([create('a')], fake.writer, { sleep });
    expect(waits).toEqual([1000, 2000, 4000]);
    expect(fake.attempts.get('a')).toBe(4);
    expect(results).toEqual([{ id: 'a', status: 'failed', message: 'Rate limit exceeded.' }]);
  });

  it('retries a 5xx or a network error once after a second', async () => {
    const fake = fakeWriter((change, attempt) => {
      if (change.id === 'server' && attempt === 1) {
        return new JiraWriteError('Internal server error', 500, null);
      }
      if (change.id === 'network') {
        return new JiraWriteError('Failed to fetch', null, null);
      }
      return undefined;
    });
    const { sleep, waits } = fakeSleep();
    const results = await saveChanges([create('server'), create('network')], fake.writer, {
      sleep,
    });
    expect(waits).toEqual([1000, 1000]);
    expect(fake.attempts.get('network')).toBe(2);
    expect(results).toEqual([
      { id: 'server', status: 'saved' },
      { id: 'network', status: 'failed', message: 'Failed to fetch' },
    ]);
  });

  it('fails a change Jira refuses with a 400 and saves the rest', async () => {
    const fake = fakeWriter((change) =>
      change.issueKey === 'API-87'
        ? new JiraWriteError('You cannot log work on this issue: it is locked.', 400, null)
        : undefined,
    );
    const { sleep, waits } = fakeSleep();
    const results = await saveChanges(
      [create('a'), create('b', 'API-87'), update('c'), remove('d')],
      fake.writer,
      { sleep },
    );
    expect(waits).toEqual([]);
    expect(fake.attempts.get('b')).toBe(1);
    expect(results).toEqual([
      { id: 'a', status: 'saved' },
      { id: 'b', status: 'failed', message: 'You cannot log work on this issue: it is locked.' },
      { id: 'c', status: 'saved' },
      { id: 'd', status: 'saved' },
    ]);
  });

  it('fails the change on a 401 and skips everything not yet started', async () => {
    const fake = fakeWriter((change) =>
      change.id === 'c0' ? new JiraWriteError('Unauthorised', 401, null) : undefined,
    );
    const changes = [...Array.from({ length: 8 }, (_, i) => create(`c${i}`)), remove('d')];
    const results = await saveChanges(changes, fake.writer, { sleep: fakeSleep().sleep });
    expect(results[0]).toEqual({
      id: 'c0',
      status: 'failed',
      message: 'Jira rejected your credentials',
    });
    // c1–c3 were already in flight when c0 came back.
    expect(statuses(results.slice(1))).toEqual({
      c1: 'saved',
      c2: 'saved',
      c3: 'saved',
      c4: 'skipped',
      c5: 'skipped',
      c6: 'skipped',
      c7: 'skipped',
      d: 'skipped',
    });
    expect(fake.attempts.has('c4')).toBe(false);
    expect(fake.attempts.has('d')).toBe(false);
  });

  it('skips what has not started when aborted, finishing what is in flight', async () => {
    const controller = new AbortController();
    const fake = fakeWriter((change) => {
      if (change.id === 'c0') {
        controller.abort();
      }
    });
    const changes = [...Array.from({ length: 6 }, (_, i) => create(`c${i}`)), remove('d')];
    const results = await saveChanges(changes, fake.writer, {
      concurrency: 2,
      signal: controller.signal,
    });
    expect(statuses(results)).toEqual({
      c0: 'saved',
      c1: 'saved',
      c2: 'skipped',
      c3: 'skipped',
      c4: 'skipped',
      c5: 'skipped',
      d: 'skipped',
    });
  });

  it('skips everything when already aborted', async () => {
    const fake = fakeWriter();
    const results = await saveChanges([create('a'), remove('b')], fake.writer, {
      signal: AbortSignal.abort(),
    });
    expect(statuses(results)).toEqual({ a: 'skipped', b: 'skipped' });
    expect(fake.log).toEqual([]);
  });

  it('reports progress after every change, and the counts add up', async () => {
    const fake = fakeWriter((change) =>
      change.id === 'bad' ? new JiraWriteError('Refused', 400, null) : undefined,
    );
    const progress: SaveProgress[] = [];
    const changes = [create('a'), create('bad'), update('c'), remove('d'), remove('e')];
    await saveChanges(changes, fake.writer, {
      sleep: fakeSleep().sleep,
      onProgress: (p) => progress.push(p),
    });

    expect(progress).toHaveLength(changes.length);
    for (const p of progress) {
      expect(p.total).toBe(5);
      expect(p.saved + p.failed + p.skipped + p.inFlight).toBeLessThanOrEqual(5);
    }
    const settled = progress.map((p) => p.saved + p.failed + p.skipped);
    expect(settled).toEqual([1, 2, 3, 4, 5]);
    expect(progress.at(-1)).toEqual({ total: 5, saved: 4, failed: 1, skipped: 0, inFlight: 0 });
  });

  it('reports each result as it finishes', async () => {
    const fake = fakeWriter((change) =>
      change.id === 'bad' ? new JiraWriteError('Refused', 400, null) : undefined,
    );
    const results: unknown[] = [];
    await saveChanges([create('a'), create('bad')], fake.writer, {
      sleep: fakeSleep().sleep,
      onResult: (result) => results.push(result),
    });
    expect(results).toEqual([
      { id: 'a', status: 'saved' },
      { id: 'bad', status: 'failed', message: 'Refused' },
    ]);
  });

  it('returns nothing and reports nothing for no changes', async () => {
    const onProgress = vi.fn();
    expect(await saveChanges([], fakeWriter().writer, { onProgress })).toEqual([]);
    expect(onProgress).not.toHaveBeenCalled();
  });
});
