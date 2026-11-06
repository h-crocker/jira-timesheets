import { Component, computed, input, output } from '@angular/core';

export const STEP_LABELS = [
  'Time off',
  'Meetings',
  'General work',
  'Ticket work',
  'Review & save',
] as const;

/** The wizard's five steps, in the header: the current one, the ones done, and jumps. */
@Component({
  selector: 'app-wizard-stepper',
  templateUrl: './wizard-stepper.html',
  styleUrl: './wizard-stepper.scss',
})
export class WizardStepper {
  readonly current = input.required<number>();
  readonly done = input<number[]>([]);
  readonly go = output<number>();

  protected readonly steps = computed(() =>
    STEP_LABELS.map((label, index) => {
      const step = index + 1;
      const current = step === this.current();
      return { step, label, current, done: !current && this.done().includes(step) };
    }),
  );
}
