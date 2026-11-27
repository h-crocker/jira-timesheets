import {
  Component,
  type ElementRef,
  afterRenderEffect,
  computed,
  input,
  linkedSignal,
  output,
  untracked,
  viewChild,
} from '@angular/core';
import type { MeetingRepeat, ScheduledMeeting } from '../../models/domain';
import {
  MAX_TITLE_LENGTH,
  type MeetingField,
  type MeetingPlace,
  formatShortDate,
  meetingDefaults,
  monthlyDefaults,
  nextOccurrence,
  repeatSummary,
  validateMeeting,
} from '../../services/meeting-schedule';
import {
  addDays,
  isoWeekday,
  parseDateKey,
  startOfDay,
  weekKey,
} from '../../services/schedule-time';
import { Segmented } from '../segmented/segmented';
import { TicketInput, type TicketOption } from '../ticket-input/ticket-input';

/** The Repeats select's choices (D29). */
export type RepeatChoice = 'none' | 'daily' | 'weekly' | 'every2' | 'every4' | 'monthly';

const REPEATS: { value: RepeatChoice; label: string }[] = [
  { value: 'none', label: 'Doesn’t repeat' },
  { value: 'daily', label: 'Every working day' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'every2', label: 'Every 2 weeks' },
  { value: 'every4', label: 'Every 4 weeks' },
  { value: 'monthly', label: 'Monthly' },
];

const EVERY: Record<'weekly' | 'every2' | 'every4', 1 | 2 | 4> = {
  weekly: 1,
  every2: 2,
  every4: 4,
};

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const DAY_OPTIONS = WEEKDAYS.map((name, i) => ({ value: String(i + 1), label: name.slice(0, 3) }));
const NTH_OPTIONS = [
  { value: '1', label: '1st' },
  { value: '2', label: '2nd' },
  { value: '3', label: '3rd' },
  { value: '4', label: '4th' },
  { value: '-1', label: 'last' },
];
const MONTH_DAYS = Array.from({ length: 31 }, (_, i) => i + 1);

/**
 * Everything the form holds, including the fields the current Repeats choice hides, so switching
 * back and forth loses nothing (design.md "Scheduled meetings").
 */
interface FormState {
  title: string;
  issueKey: string;
  start: string;
  end: string;
  choice: RepeatChoice;
  days: number[];
  monthly: 'nth' | 'date';
  nth: 1 | 2 | 3 | 4 | -1;
  weekday: number;
  day: number;
  startsOn: string;
  endsOn: string;
  /**
   * Which defaults still follow Starts on (D29: "the weekday of Starts on"): until you change On,
   * the nth weekday or the day of the month, they move with the date.
   */
  follows: { days: boolean; nth: boolean; day: boolean };
}

function choiceOf(repeat: MeetingRepeat): RepeatChoice {
  switch (repeat.kind) {
    case 'weekly':
      return repeat.every === 1 ? 'weekly' : repeat.every === 2 ? 'every2' : 'every4';
    case 'monthly-nth':
    case 'monthly-date':
      return 'monthly';
    default:
      return repeat.kind;
  }
}

/** The fields that follow Starts on while they keep their defaults. */
function defaultsFor(startsOn: string, follows: FormState['follows']): Partial<FormState> {
  const date = parseDateKey(startsOn);
  if (date === null) return {};
  const monthly = monthlyDefaults(startsOn);
  return {
    ...(follows.days ? { days: [isoWeekday(date)] } : {}),
    ...(follows.nth ? { nth: monthly.nth.nth, weekday: monthly.nth.weekday } : {}),
    ...(follows.day ? { day: monthly.date.day } : {}),
  };
}

/** A new meeting's fields all follow Starts on; an existing one's keep what it was saved with. */
function stateFrom(meeting: ScheduledMeeting, isNew: boolean): FormState {
  const repeat = meeting.repeat;
  const monthly = monthlyDefaults(meeting.startsOn);
  const nth = repeat.kind === 'monthly-nth' ? repeat : monthly.nth;
  const date = repeat.kind === 'monthly-date' ? repeat : monthly.date;
  const startsOn = parseDateKey(meeting.startsOn);
  return {
    title: meeting.title,
    issueKey: meeting.issueKey,
    start: meeting.start,
    end: meeting.end,
    choice: choiceOf(repeat),
    days:
      repeat.kind === 'weekly' ? [...repeat.days] : startsOn === null ? [] : [isoWeekday(startsOn)],
    monthly: repeat.kind === 'monthly-date' ? 'date' : 'nth',
    nth: nth.nth,
    weekday: nth.weekday,
    day: date.day,
    startsOn: meeting.startsOn,
    endsOn: meeting.endsOn,
    follows: {
      days: isNew || repeat.kind !== 'weekly',
      nth: isNew || repeat.kind !== 'monthly-nth',
      day: isNew || repeat.kind !== 'monthly-date',
    },
  };
}

function repeatFrom(state: FormState): MeetingRepeat {
  switch (state.choice) {
    case 'none':
      return { kind: 'none' };
    case 'daily':
      return { kind: 'daily' };
    case 'monthly':
      return state.monthly === 'nth'
        ? { kind: 'monthly-nth', nth: state.nth, weekday: state.weekday }
        : { kind: 'monthly-date', day: state.day };
    default:
      return { kind: 'weekly', every: EVERY[state.choice], days: state.days };
  }
}

/** A time typed into a field, on the nearest quarter hour (D14). '' stays ''. */
export function toQuarterHour(time: string): string {
  const match = /^(\d{2}):(\d{2})/.exec(time);
  if (match === null) return '';
  const minutes = Math.min(
    23 * 60 + 45,
    Math.round((Number(match[1]) * 60 + Number(match[2])) / 15) * 15,
  );
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
}

/** The meeting form (D29), for step 2 and the Schedule page, projected into an `app-dialog`. */
@Component({
  selector: 'app-meeting-form',
  imports: [Segmented, TicketInput],
  templateUrl: './meeting-form.html',
  styleUrl: './meeting-form.scss',
})
export class MeetingForm {
  /** The meeting to edit, or null for a new one. */
  readonly meeting = input<ScheduledMeeting | null>(null);
  readonly place = input.required<MeetingPlace>();
  /** The week being filled, in step 2. */
  readonly weekStart = input<Date | null>(null);
  readonly today = input.required<Date>();
  readonly workDays = input<number[]>([1, 2, 3, 4, 5]);
  readonly tickets = input<TicketOption[]>([]);

  /** The meeting as saved; a new one has id '' (the page gives it one). */
  readonly saved = output<ScheduledMeeting>();
  readonly deleteRequested = output<string>();
  readonly cancelled = output<void>();

  private static idCounter = 0;
  protected readonly id = `mf-${++MeetingForm.idCounter}`;
  protected readonly dayOptions = DAY_OPTIONS;
  protected readonly nthOptions = NTH_OPTIONS;
  protected readonly weekdays = WEEKDAYS;
  protected readonly monthDays = MONTH_DAYS;
  protected readonly maxTitle = MAX_TITLE_LENGTH;

  /**
   * No "Doesn't repeat" on the Schedule page, nor when editing a recurring meeting anywhere:
   * turning a series into a one-off would silently remove it (D29).
   */
  protected readonly repeats = computed(() => {
    const meeting = this.meeting();
    const recurring = meeting !== null && meeting.repeat.kind !== 'none';
    return this.place() === 'schedule' || recurring
      ? REPEATS.filter((r) => r.value !== 'none')
      : REPEATS;
  });

  protected readonly editing = computed(() => this.meeting() !== null);

  /** In step 2, editing a recurring meeting changes every week (D31). */
  protected readonly seriesNote = computed(() => {
    const meeting = this.meeting();
    return this.place() === 'step' && meeting !== null && meeting.repeat.kind !== 'none';
  });

  /** Reset only when another meeting is opened, not when `today` moves on. */
  protected readonly state = linkedSignal<ScheduledMeeting | null, FormState>({
    source: this.meeting,
    computation: (meeting) =>
      meeting !== null
        ? stateFrom(meeting, false)
        : stateFrom(
            untracked(() =>
              meetingDefaults(
                this.place(),
                this.today(),
                this.weekStart() ?? undefined,
                this.workDays(),
              ),
            ),
            true,
          ),
  });

  private readonly touched = linkedSignal<ScheduledMeeting | null, ReadonlySet<MeetingField>>({
    source: this.meeting,
    computation: () => new Set(),
  });
  private readonly tried = linkedSignal({ source: this.meeting, computation: () => false });

  /** The meeting as the form stands. */
  protected readonly value = computed<ScheduledMeeting>(() => {
    const state = this.state();
    const repeat = repeatFrom(state);
    return {
      id: this.meeting()?.id ?? '',
      title: state.title.trim(),
      issueKey: state.issueKey.trim().toUpperCase(),
      // Rounded here too, so saving before leaving a time field still gives quarter hours (D14).
      start: toQuarterHour(state.start),
      end: toQuarterHour(state.end),
      repeat,
      startsOn: state.startsOn,
      endsOn: repeat.kind === 'none' ? '' : state.endsOn,
    };
  });

  protected readonly errors = computed(() =>
    validateMeeting(this.value(), this.place(), this.weekStart() ?? undefined),
  );
  protected readonly valid = computed(() => Object.keys(this.errors()).length === 0);

  /** Errors under their fields, once touched or after trying to save (D29). */
  protected readonly shown = computed(() => {
    const errors = this.errors();
    const touched = this.touched();
    const all = this.tried();
    const shown: Partial<Record<MeetingField, string>> = {};
    for (const field of Object.keys(errors) as MeetingField[]) {
      if (all || touched.has(field)) shown[field] = errors[field];
    }
    return shown;
  });

  /** Why Save is disabled, for its title (design.md "Disabled buttons"). */
  protected readonly blockedReason = computed(() => Object.values(this.errors())[0] ?? null);

  protected readonly weekly = computed(() =>
    ['weekly', 'every2', 'every4'].includes(this.state().choice),
  );
  protected readonly once = computed(() => this.state().choice === 'none');
  protected readonly dayValues = computed(() => this.state().days.map(String));

  /** In step 2 a one-off's date is limited to the week (D29). */
  protected readonly dateMin = computed(() => {
    const week = this.weekStart();
    return this.once() && week !== null ? weekKey(week) : null;
  });
  protected readonly dateMax = computed(() => {
    const week = this.weekStart();
    return this.once() && week !== null ? weekKey(addDays(week, 6)) : null;
  });

  protected readonly ticketSummary = computed(() => {
    const key = this.value().issueKey;
    return this.tickets().find((ticket) => ticket.key === key)?.summary ?? '';
  });

  /** "2nd Tuesday monthly · next on Tue 10 Nov" (D29, D33). */
  protected readonly summary = computed(() => {
    const meeting = this.value();
    const today = this.today();
    if (meeting.repeat.kind === 'none') {
      const date = parseDateKey(meeting.startsOn);
      return date === null ? 'This week only' : `This week only · ${formatShortDate(date)}`;
    }
    const next = nextOccurrence(meeting, today, { workDays: this.workDays() });
    if (next === null) return 'Not in the next year';
    const when =
      next.date === weekKey(startOfDay(today))
        ? 'next today'
        : `next on ${formatShortDate(next.start)}`;
    return `${repeatSummary(meeting, 'full', today)} · ${when}`;
  });

  private readonly titleInput = viewChild<ElementRef<HTMLInputElement>>('title');

  protected readonly focusOnOpen = afterRenderEffect(() => {
    // The first field takes the focus whenever a meeting is opened (design.md).
    this.meeting();
    this.titleInput()?.nativeElement.focus();
  });

  protected patch(change: Partial<FormState>): void {
    this.state.update((state) => ({ ...state, ...change }));
  }

  protected touch(field: MeetingField): void {
    this.touched.update((touched) => new Set([...touched, field]));
  }

  protected onText(field: 'title', event: Event): void {
    this.patch({ [field]: (event.target as HTMLInputElement).value });
  }

  /** While typing, the time is kept as it is: rewriting the field mid-entry fights the typing. */
  protected onTime(field: 'start' | 'end', event: Event): void {
    this.patch({ [field]: (event.target as HTMLInputElement).value });
  }

  /** On leaving a time field it moves to the nearest quarter hour (D14). */
  protected onTimeBlur(field: 'start' | 'end', event: Event): void {
    const input = event.target as HTMLInputElement;
    const time = toQuarterHour(input.value);
    input.value = time;
    this.patch({ [field]: time });
    this.touch('end');
  }

  protected onStartsOn(event: Event): void {
    const input = event.target as HTMLInputElement;
    // A start date is always needed: clearing the field keeps the last one.
    if (parseDateKey(input.value) === null) {
      input.value = this.state().startsOn;
      return;
    }
    this.patch({ startsOn: input.value, ...defaultsFor(input.value, this.state().follows) });
  }

  protected onEndsOn(event: Event): void {
    this.patch({ endsOn: (event.target as HTMLInputElement).value });
  }

  protected onRepeat(event: Event): void {
    this.patch({ choice: (event.target as HTMLSelectElement).value as RepeatChoice });
  }

  protected onDays(value: string | string[]): void {
    const days = (Array.isArray(value) ? value : [value]).map(Number).sort((a, b) => a - b);
    this.patch({ days, follows: { ...this.state().follows, days: false } });
    this.touch('days');
  }

  protected onMonthly(mode: 'nth' | 'date'): void {
    this.patch({ monthly: mode });
  }

  protected onNth(event: Event): void {
    const nth = Number((event.target as HTMLSelectElement).value) as FormState['nth'];
    this.patch({ nth, monthly: 'nth', follows: { ...this.state().follows, nth: false } });
  }

  protected onWeekday(event: Event): void {
    this.patch({
      weekday: Number((event.target as HTMLSelectElement).value),
      monthly: 'nth',
      follows: { ...this.state().follows, nth: false },
    });
  }

  protected onDay(event: Event): void {
    this.patch({
      day: Number((event.target as HTMLSelectElement).value),
      monthly: 'date',
      follows: { ...this.state().follows, day: false },
    });
  }

  protected submit(event?: Event): void {
    event?.preventDefault();
    this.tried.set(true);
    if (!this.valid()) return;
    this.saved.emit(this.value());
  }

  protected requestDelete(): void {
    const meeting = this.meeting();
    if (meeting !== null) this.deleteRequested.emit(meeting.id);
  }
}
