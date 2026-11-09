import { Component, computed, input, output } from '@angular/core';
import { Dialog } from '../dialog/dialog';

export interface SaveDialogProgress {
  total: number;
  saved: number;
  left: number;
}

export interface SaveDialogFailure {
  id: string;
  issueKey: string;
  when: string;
  message: string;
}

/** Saving to Jira: progress, what wasn't saved, and the way back. */
@Component({
  selector: 'app-save-dialog',
  imports: [Dialog],
  templateUrl: './save-dialog.html',
  styleUrl: './save-dialog.scss',
})
export class SaveDialog {
  readonly open = input.required<boolean>();
  readonly progress = input.required<SaveDialogProgress>();
  readonly failures = input<SaveDialogFailure[]>([]);
  /** Nothing is being written any more. */
  readonly finished = input<boolean>(false);
  readonly concurrency = input<number>(4);

  readonly retry = output<string>();
  readonly cancelRemaining = output<void>();
  readonly done = output<void>();
  /** Closed with Escape or the close button, once finished. */
  readonly dismissed = output<void>();

  protected readonly percent = computed(() => {
    const { saved, total } = this.progress();
    return total === 0 ? 0 : (saved / total) * 100;
  });

  protected readonly allSaved = computed(() => this.progress().saved === this.progress().total);

  protected readonly outcome = computed(() => {
    const { saved, total } = this.progress();
    return saved === total ? `All ${total} changes saved` : `Saved ${saved} of ${total}`;
  });
}
