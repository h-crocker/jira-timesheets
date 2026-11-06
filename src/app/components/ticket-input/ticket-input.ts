import { Component, input, output } from '@angular/core';

export interface TicketOption {
  key: string;
  summary: string;
}

@Component({
  selector: 'app-ticket-input',
  template: `
    <div class="field">
      <label [for]="id">{{ label() }}</label>
      <input
        [id]="id"
        class="input"
        [class.input-sm]="size() === 'sm'"
        [class.is-invalid]="error() !== null"
        [value]="value()"
        [attr.list]="datalistId"
        (input)="onInput($event)"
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
  /** The value, upper-cased and trimmed. */
  readonly valueChange = output<string>();

  private static idCounter = 0;
  readonly id = `ticket-input-${++TicketInput.idCounter}`;
  readonly datalistId = `${this.id}-list`;

  protected onInput(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.valueChange.emit(input.value.trim().toUpperCase());
  }
}
