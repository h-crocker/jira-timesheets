import { JiraWriteError, type WorklogChange, type WorklogWriter } from '../services/save-queue';
import { SaveRun } from './save-run';

function create(id: string): WorklogChange {
  return {
    id,
    kind: 'create',
    issueKey: 'WEB-1',
    started: new Date(2026, 10, 2, 9),
    timeSpentSeconds: 900,
    comment: 'x',
  };
}

function writer(fail: Set<string>): WorklogWriter & { create: ReturnType<typeof vi.fn> } {
  return {
    create: vi.fn(async (change: WorklogChange) => {
      if (fail.has(change.id)) throw new JiraWriteError('Locked', 400, null);
    }),
    update: vi.fn(),
    delete: vi.fn(),
  } as unknown as WorklogWriter & { create: ReturnType<typeof vi.fn> };
}

describe('SaveRun', () => {
  it('counts what is saved and lists what is not', async () => {
    const run = new SaveRun([create('a'), create('b')], writer(new Set(['b'])));
    expect(run.figures()).toEqual({ total: 2, saved: 0, left: 2 });
    await run.start();
    expect(run.figures()).toEqual({ total: 2, saved: 1, left: 0 });
    expect(run.failures()).toEqual([{ id: 'b', message: 'Locked' }]);
    expect(run.allSaved()).toBe(false);
    expect(run.savedIds()).toEqual(['a']);
  });

  it('retries only the change asked for', async () => {
    const fail = new Set(['b']);
    const target = writer(fail);
    const run = new SaveRun([create('a'), create('b')], target);
    await run.start();
    target.create.mockClear();
    fail.clear();
    await run.retry('b');
    expect(target.create).toHaveBeenCalledTimes(1);
    expect(target.create.mock.calls[0][0].id).toBe('b');
    expect(run.failures()).toEqual([]);
    expect(run.allSaved()).toBe(true);
  });

  it('reports each change as it saves, and only those that did, retries included', async () => {
    const fail = new Set(['b']);
    const onSaved = vi.fn();
    const run = new SaveRun([create('a'), create('b')], writer(fail), onSaved);
    await run.start();
    expect(onSaved.mock.calls.map(([change]) => change.id)).toEqual(['a']);
    fail.clear();
    await run.retry('b');
    expect(onSaved.mock.calls.map(([change]) => change.id)).toEqual(['a', 'b']);
  });

  it('cancel stops what has not started', async () => {
    const target = writer(new Set());
    const changes = Array.from({ length: 8 }, (_, n) => create(`c${n}`));
    const run = new SaveRun(changes, target);
    const done = run.start();
    run.cancel();
    await done;
    expect(target.create.mock.calls.length).toBeLessThan(8);
    expect(run.figures().left).toBe(0);
    expect(run.allSaved()).toBe(false);
    expect(run.failures()).toEqual([]);
  });
});
