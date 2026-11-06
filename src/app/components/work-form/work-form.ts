import {
  Component,
  type ElementRef,
  afterRenderEffect,
  computed,
  input,
  linkedSignal,
  output,
  viewChild,
} from '@angular/core';
import {
  WORK_KINDS,
  dayLabel,
  type WorkDay,
  type WorkFormValue,
  type WorkKind,
  workFormErrors,
} from '../../wizard/other-work';
import { TicketInput, type TicketOption } from '../ticket-input/ticket-input';

/** Step 3's form for other work (training, support, admin): add one, or edit one. */
@Component({
  selector: 'app-work-form',
  imports: [TicketInput],
  templateUrl: './work-form.html',
  styleUrl: './work-form.scss',
})
export class WorkForm {
  /** The days it offers: the week's working days. */
  readonly days = input.required<WorkDay[]>();
  readonly initial = input.required<WorkFormValue>();
  readonly tickets = input<TicketOption[]>([]);
  /** Why the last submission wasn't added, such as an overlap; cleared by the next change. */
  readonly error = input<string | null>(null);

  readonly submitted = output<WorkFormValue>();
  readonly cancelled = output<void>();

  private static idCounter = 0;
  protected readonly id = `gw-${++WorkForm.idCounter}`;
  protected readonly kinds = WORK_KINDS;

  protected readonly value = linkedSignal(() => ({ ...this.initial() }));
  /** Errors show once you have tried to add. */
  private readonly tried = linkedSignal({ source: this.initial, computation: () => false });
  /** What was last submitted: `error` is about that, so it hides once you change something. */
  private readonly lastSubmitted = linkedSignal<WorkFormValue, string | null>({
    source: this.initial,
    computation: () => null,
  });
  protected readonly shownError = computed(() =>
    this.lastSubmitted() === JSON.stringify(this.value()) ? this.error() : null,
  );

  protected readonly errors = computed(() =>
    this.tried() ? workFormErrors(this.value()) : { time: null, ticket: null },
  );
  /** The week's working days, and the day being edited when it isn't one of them. */
  protected readonly dayOptions = computed(() => {
    const date = this.value().date;
    const days = this.days();
    return days.some((day) => day.date === date)
      ? days
      : [...days, { date, label: dayLabel(date) }];
  });
  protected readonly editing = computed(() => this.initial().id !== null);

  private readonly kindSelect = viewChild<ElementRef<HTMLSelectElement>>('kind');

  protected readonly focusOnOpen = afterRenderEffect(() => {
    // A new form (from Add work, an entry or the calendar) takes the focus, for the keyboard.
    this.initial();
    this.kindSelect()?.nativeElement.focus();
  });

  protected patch(change: Partial<WorkFormValue>): void {
    this.value.update((value) => ({ ...value, ...change }));
  }

  protected onKind(event: Event): void {
    this.patch({ kind: (event.target as HTMLSelectElement).value as WorkKind });
  }

  protected onText(field: 'date' | 'from' | 'to' | 'description', event: Event): void {
    this.patch({ [field]: (event.target as HTMLInputElement | HTMLSelectElement).value });
  }

  protected submit(event: Event): void {
    event.preventDefault();
    this.tried.set(true);
    const errors = workFormErrors(this.value());
    if (errors.time !== null || errors.ticket !== null) return;
    this.lastSubmitted.set(JSON.stringify(this.value()));
    this.submitted.emit(this.value());
  }
}
