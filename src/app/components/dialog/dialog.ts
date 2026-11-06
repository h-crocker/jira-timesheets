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

/** Controls Tab can reach. */
const TABBABLE = 'a[href], button, input, select, textarea, [tabindex]';

function canTabTo(element: HTMLElement): boolean {
  const disabled = (element as HTMLButtonElement).disabled === true;
  const visible =
    typeof element.checkVisibility === 'function' ? element.checkVisibility() : !element.hidden;
  return !disabled && element.tabIndex >= 0 && visible;
}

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
    if (event.key === 'Tab') {
      this.keepFocusInside(event);
    }
  }

  /**
   * Past the last control a modal dialog lets Tab leave the page (to the browser's own UI, or
   * the body), so Tab and Shift+Tab wrap round inside the dialog instead.
   */
  private keepFocusInside(event: KeyboardEvent): void {
    const dialog = this.dialogReady();
    if (!dialog) {
      return;
    }
    const controls = Array.from(dialog.querySelectorAll<HTMLElement>(TABBABLE)).filter(canTabTo);
    const first = controls[0];
    const last = controls[controls.length - 1];
    const active = dialog.ownerDocument.activeElement;
    if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    } else if (event.shiftKey && active === first) {
      event.preventDefault();
      last.focus();
    }
  }

  protected closeDialog(): void {
    const dialog = this.dialogReady();
    dialog?.close();
  }
}
