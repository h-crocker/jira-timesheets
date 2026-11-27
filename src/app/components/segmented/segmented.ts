import { Component, computed, input, output } from '@angular/core';

export interface SegmentedOption {
  value: string;
  label: string;
}

@Component({
  selector: 'app-segmented',
  template: `
    <div
      class="segmented"
      [class.segmented-compact]="compact()"
      role="group"
      [attr.aria-label]="label()"
    >
      @for (button of buttons(); track button.value) {
        <button type="button" [attr.aria-pressed]="button.pressed" (click)="toggle(button.value)">
          {{ button.label }}
        </button>
      }
    </div>
  `,
})
export class Segmented {
  readonly options = input.required<SegmentedOption[]>();
  readonly value = input.required<string | string[]>();
  readonly multiple = input<boolean>(false);
  /** Narrower buttons, for a row of weekdays in a small dialog. */
  readonly compact = input<boolean>(false);
  /** The group's aria-label. */
  readonly label = input.required<string>();
  readonly valueChange = output<string | string[]>();

  /** The options, each with whether it is pressed. */
  protected readonly buttons = computed(() => {
    const current = this.value();
    return this.options().map((option) => ({
      ...option,
      pressed: Array.isArray(current) ? current.includes(option.value) : current === option.value,
    }));
  });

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
