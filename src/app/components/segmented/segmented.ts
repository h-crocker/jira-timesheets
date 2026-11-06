import { Component, input, output } from '@angular/core';

export interface SegmentedOption {
  value: string;
  label: string;
}

@Component({
  selector: 'app-segmented',
  template: `
    <div class="segmented" role="group" [attr.aria-label]="label()">
      @for (option of options(); track option.value) {
        <button
          type="button"
          [attr.aria-pressed]="pressed(option.value)"
          (click)="toggle(option.value)"
        >
          {{ option.label }}
        </button>
      }
    </div>
  `,
})
export class Segmented {
  readonly options = input.required<SegmentedOption[]>();
  readonly value = input.required<string | string[]>();
  readonly multiple = input<boolean>(false);
  /** The group's aria-label. */
  readonly label = input.required<string>();
  readonly valueChange = output<string | string[]>();

  protected pressed(value: string): boolean {
    const current = this.value();
    return Array.isArray(current) ? current.includes(value) : current === value;
  }

  protected toggle(value: string): void {
    const current = this.value();
    if (this.multiple()) {
      const selected = Array.isArray(current) ? current : [];
      const next = selected.includes(value)
        ? selected.filter((v) => v !== value)
        : [...selected, value];
      this.valueChange.emit(next);
    } else {
      this.valueChange.emit(value);
    }
  }
}
