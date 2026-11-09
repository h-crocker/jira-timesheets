import { computed, signal } from '@angular/core';
import {
  type SaveResult,
  type WorklogChange,
  type WorklogWriter,
  saveChanges,
} from '../services/save-queue';

export interface SaveFigures {
  total: number;
  saved: number;
  left: number;
}

export interface SaveFailure {
  id: string;
  message: string;
}

/** One press of Save: the changes being written, how far it has got, and retrying failures. */
export class SaveRun {
  private readonly results = signal<ReadonlyMap<string, SaveResult>>(new Map());
  private controller = new AbortController();

  readonly running = signal(false);

  readonly figures = computed<SaveFigures>(() => {
    const results = [...this.results().values()];
    return {
      total: this.changes.length,
      saved: results.filter((result) => result.status === 'saved').length,
      left: this.changes.length - results.length,
    };
  });

  readonly failures = computed<SaveFailure[]>(() =>
    [...this.results().values()]
      .filter((result) => result.status === 'failed')
      .map((result) => ({ id: result.id, message: result.message ?? '' })),
  );

  readonly allSaved = computed(() => this.figures().saved === this.changes.length);

  /** The ids written so far. */
  readonly savedIds = computed(() =>
    [...this.results().values()]
      .filter((result) => result.status === 'saved')
      .map((result) => result.id),
  );

  constructor(
    private readonly changes: WorklogChange[],
    private readonly writer: WorklogWriter,
    private readonly onSaved?: (change: WorklogChange) => void,
  ) {}

  start(): Promise<void> {
    return this.write(this.changes);
  }

  /** Tries one failed change again; nothing else is written. */
  retry(id: string): Promise<void> {
    const change = this.changes.find((c) => c.id === id);
    if (change === undefined || this.running()) return Promise.resolve();
    this.results.update((results) => new Map([...results].filter(([key]) => key !== id)));
    return this.write([change]);
  }

  /** Stops everything not yet started. */
  cancel(): void {
    this.controller.abort();
  }

  private async write(changes: WorklogChange[]): Promise<void> {
    this.controller = new AbortController();
    this.running.set(true);
    try {
      await saveChanges(changes, this.writer, {
        signal: this.controller.signal,
        onResult: (result) => {
          this.results.update((results) => new Map([...results, [result.id, result]]));
          if (result.status !== 'saved') return;
          const change = this.changes.find((c) => c.id === result.id);
          if (change !== undefined) this.onSaved?.(change);
        },
      });
    } finally {
      this.running.set(false);
    }
  }
}
