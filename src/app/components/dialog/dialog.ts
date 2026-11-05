import {
  Component,
  afterNextRender,
  effect,
  input,
  linkedSignal,
  output,
  signal,
  viewChild,
  type ElementRef,
} from '@angular/core';

@Component({
  selector: 'app-dialog',
  template: `
    <dialog
      #dialogEl
      class="dialog"
      [class.dialog-sm]="size() === 'sm'"
      [attr.aria-labelledby]="headingId"
      [attr.closedby]="dismissable() ? null : 'none'"
      (close)="onClose()"
      (cancel)="onCancel($event)"
      (keydown)="onKeydown($event)"
    >
      <header class="dialog-header">
        <h2 [id]="headingId">{{ heading() }}</h2>
        @if (dismissable()) {
          <button type="button" class="icon-btn" aria-label="Close" (click)="closeDialog()">
            <svg class="icon" aria-hidden="true"><use href="#i-x"></use></svg>
          </button>
        }
      </header>
      <ng-content select="[dialog-body]" />
      <ng-content select="[dialog-footer]" />
    </dialog>
  `,
})
export class Dialog {
  readonly open = input.required<boolean>();
  readonly heading = input.required<string>();
  readonly size = input<'md' | 'sm'>('md');
  readonly dismissable = input<boolean>(true);
  readonly closed = output<void>();

  private readonly dialogEl = viewChild<ElementRef<HTMLDialogElement>>('dialogEl');
  private readonly dialogReady = signal<HTMLDialogElement | null>(null);

  /** Unique ID for the heading, used by aria-labelledby. */
  private static headingCounter = 0;
  readonly headingId = `dialog-heading-${++Dialog.headingCounter}`;

  constructor() {
    // Set the dialog signal after the first render, and open the dialog if needed.
    afterNextRender(() => {
      const ref = this.dialogEl();
      if (ref) {
        const dialog = ref.nativeElement;
        this.dialogReady.set(dialog);
        if (this.open()) {
          dialog.showModal();
        }
      }
    });

    // React to changes in `open` once the dialog is ready.
    effect(() => {
      const open = this.open();
      const dialog = this.dialogReady();
      if (!dialog) {
        return;
      }
      if (open && !dialog.open) {
        dialog.showModal();
      } else if (!open && dialog.open) {
        dialog.close();
      }
    });
  }

  protected onClose(): void {
    this.closed.emit();
  }

  protected onCancel(event: Event): void {
    if (!this.dismissable()) {
      event.preventDefault();
    }
  }

  /**
   * Chrome lets a repeated Escape close a modal dialog even when `cancel` is prevented, so a
   * non-dismissable dialog also blocks the key itself (and sets `closedby="none"`).
   */
  protected onKeydown(event: KeyboardEvent): void {
    if (!this.dismissable() && event.key === 'Escape') {
      event.preventDefault();
    }
  }

  protected closeDialog(): void {
    const dialog = this.dialogReady();
    dialog?.close();
  }
}
