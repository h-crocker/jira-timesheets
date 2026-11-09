import { Component, input, linkedSignal, output } from '@angular/core';

export interface TicketOption {
  key: string;
  summary: string;
}

@Component({
  selector: 'app-ticket-input',
  template: `
    <div class="field">
      <label [for]="id" [class.visually-hidden]="labelHidden()">{{ label() }}</label>
      <input
        [id]="id"
        class="input"
        [class.input-sm]="size() === 'sm'"
        [class.is-invalid]="error() !== null"
        [value]="text()"
        [attr.list]="datalistId"
        [attr.placeholder]="placeholder() || null"
        (input)="onInput($event)"
        (blur)="onBlur()"
      />
      <datalist [id]="datalistId">
        @for (option of options(); track option.key) {
          <option [value]="option.key">{{ option.summary }}</option>
        }
      </datalist>
      @if (error() !== null) {
        <span class="field-error">{{ error() }}</span>
      }
    </div>
  `,
})
export class TicketInput {
  readonly value = input<string>('');
  readonly label = input.required<string>();
  readonly options = input<TicketOption[]>([]);
  readonly error = input<string | null>(null);
  readonly size = input<'md' | 'sm'>('md');
  readonly placeholder = input<string>('');
  /** Keeps the label for screen readers only, where the row around the input names it. */
  readonly labelHidden = input<boolean>(false);
  /** The value, upper-cased and trimmed. */
  readonly valueChange = output<string>();

  private static idCounter = 0;
  readonly id = `ticket-input-${++TicketInput.idCounter}`;
  readonly datalistId = `${this.id}-list`;

  /**
   * What the input shows. While you type it keeps your text as typed (rewriting it would move
   * the caret); a new value from the parent replaces it unless it is just your text normalised.
   */
  protected readonly text = linkedSignal<string, string>({
    source: this.value,
    computation: (value, previous) =>
      previous !== undefined && normalise(previous.value) === value ? previous.value : value,
  });

  protected onInput(event: Event): void {
    const text = (event.target as HTMLInputElement).value;
    this.text.set(text);
    this.valueChange.emit(normalise(text));
  }

  protected onBlur(): void {
    this.text.set(normalise(this.text()));
  }
}

function normalise(text: string): string {
  return text.trim().toUpperCase();
}
