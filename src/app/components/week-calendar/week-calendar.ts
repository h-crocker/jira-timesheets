import {
  Component,
  ElementRef,
  OnDestroy,
  afterRenderEffect,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import type { UserSettings } from '../../models/domain';
import { isoWeekday, lunchBreak, timeOnDay } from '../../services/schedule-time';
import {
  clickedRange,
  dayTotals,
  drawnRange,
  formatDuration,
  formatTimeOfDay,
  layoutLanes,
  minutesOf,
  minutesOnDay,
  minutesToPx,
  moveItem,
  pxToMinutes,
  resizeItem,
  sameDay,
  targetMinutes,
  visibleDays,
  visibleHours,
  weekdayName,
} from './calendar-geometry';
import type { DayTotalState } from './calendar-geometry';
import type { CalendarItem } from './calendar-types';

/** What `itemChanged` emits: the item's new times. */
export interface CalendarItemChange {
  id: string;
  start: Date;
  end: Date;
}

/** What `rangeSelected` emits: a time range drawn on empty space. */
export interface CalendarRange {
  start: Date;
  end: Date;
}

/** An item placed in its column: its geometry and display text, ready for the template. */
export interface PlacedItem {
  id: string;
  item: CalendarItem;
  classes: string;
  label: string;
  key: string;
  title: string;
  time: string;
  top: number;
  height: number;
  left: string;
  width: string;
  lane: number;
  lanes: number;
  editable: boolean;
  /** Whether it can be moved, resized and deleted: an editable item in an editable calendar. */
  draggable: boolean;
}

/** One day column: its header, shading and placed items. */
export interface DayColumn {
  index: number;
  day: Date;
  dow: string;
  date: number;
  isToday: boolean;
  isOff: boolean;
  totalText: string;
  totalState: DayTotalState;
  meterWidth: number;
  height: number;
  outsideTop: number;
  outsideBottom: number;
  lunch: { top: number; height: number } | null;
  nowTop: number | null;
  items: PlacedItem[];
}

/** The in-progress pointer drag, until it is released, cancelled or turned into a click. */
interface DragState {
  pointerId: number;
  kind: 'move' | 'top' | 'bottom' | 'draw';
  item: CalendarItem | null;
  dayIndex: number;
  /** The element holding the pointer capture. */
  captureEl: HTMLElement;
  /** The day column the press started in; pointer minutes are measured from its top. */
  colEl: HTMLElement;
  lane: number;
  lanes: number;
  /** The pointer's minutes at the press, in the column's frame. */
  pressMinutes: number;
  startX: number;
  startY: number;
  dragging: boolean;
  /** The moved/resized item, once the 4px threshold is passed. */
  result: CalendarItem | null;
  /** The drawn range, in minutes, once the 4px threshold is passed. */
  drawn: { start: number; end: number } | null;
}

/** The draft block shown while dragging. */
interface Draft {
  dayIndex: number;
  start: number;
  end: number;
  lane: number;
  lanes: number;
}

@Component({
  selector: 'app-week-calendar',
  templateUrl: './week-calendar.html',
  styleUrl: './week-calendar.scss',
})
export class WeekCalendarComponent implements OnDestroy {
  readonly weekStart = input.required<Date>();
  readonly items = input.required<CalendarItem[]>();
  readonly settings = input.required<UserSettings>();
  readonly today = input<Date | null>(null);
  readonly compact = input<boolean>(false);
  readonly editable = input<boolean>(false);
  readonly creatable = input<boolean>(false);

  readonly itemClicked = output<string>();
  readonly itemChanged = output<CalendarItemChange>();
  readonly itemDeleteRequested = output<string>();
  readonly rangeSelected = output<CalendarRange>();

  /** What the aria-live region announces after a keyboard change. */
  readonly announcement = signal('');

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  /**
   * The item last changed with the keyboard, to keep the focus on it once the parent has
   * applied the change: the item may move to another column, or come back with a new id (an
   * estimate block becomes a pinned one), so it is found by ticket and times, else by id. Its
   * old id can't come first: the estimate may refill the time left behind under that same id.
   */
  private readonly keyboardChanged = signal<CalendarItem | null>(null);

  protected readonly keepFocus = afterRenderEffect(() => {
    const changed = this.keyboardChanged();
    const items = this.items();
    if (changed === null) return;
    const same = (item: CalendarItem) =>
      item.issueKey === changed.issueKey &&
      item.start.getTime() === changed.start.getTime() &&
      item.end.getTime() === changed.end.getTime();
    // Once only: later changes (typing elsewhere) mustn't pull the focus back.
    this.keyboardChanged.set(null);
    const target = items.find(same) ?? items.find((item) => item.id === changed.id);
    if (target === undefined) return;
    const el = this.host.nativeElement.querySelector<HTMLElement>(
      `[data-item-id="${CSS.escape(target.id)}"]`,
    );
    if (el !== null && el !== document.activeElement) el.focus();
  });
  readonly dayColumns = computed<DayColumn[]>(() => this.buildColumns());
  readonly hourLabels = computed(() => {
    const { from, to } = this.hours();
    const hourPx = this.hourPx();
    const labels: { px: number; label: string }[] = [];
    for (let hour = from + 60; hour < to; hour += 60) {
      labels.push({ px: minutesToPx(hour, from, hourPx), label: formatTimeOfDay(hour) });
    }
    return labels;
  });
  readonly bodyHeight = computed(() =>
    minutesToPx(this.hours().to, this.hours().from, this.hourPx()),
  );
  readonly targetText = computed(() => formatDuration(targetMinutes(this.settings())));
  readonly draftGeometry = computed(() => {
    const draft = this.draft();
    if (draft === null) {
      return null;
    }
    const hours = this.hours();
    const hourPx = this.hourPx();
    const width = 100 / draft.lanes;
    const top = minutesToPx(draft.start, hours.from, hourPx) + 1;
    return {
      top,
      height: minutesToPx(draft.end, hours.from, hourPx) - top - 1,
      left: `calc(${draft.lane * width}% + 2px)`,
      width: `calc(${width}% - 4px)`,
      time: `${formatTimeOfDay(draft.start)}–${formatTimeOfDay(draft.end)}`,
    };
  });

  private readonly days = computed(() =>
    visibleDays(this.items(), this.settings(), this.weekStart()),
  );
  private readonly hours = computed(() =>
    visibleHours(this.items(), this.settings(), this.weekStart()),
  );
  private readonly hourPx = computed(() => (this.compact() ? 48 : 64));
  /** The current time, refreshed every minute so the now line stays in place. */
  private readonly now = signal(new Date());
  private readonly draft = signal<Draft | null>(null);
  private drag: DragState | null = null;
  private suppressClick = false;
  private readonly nowTimer = setInterval(() => this.now.set(new Date()), 60_000);

  ngOnDestroy(): void {
    clearInterval(this.nowTimer);
    this.finishDrag();
  }

  protected onEventPointerDown(event: PointerEvent, column: DayColumn, placed: PlacedItem): void {
    this.suppressClick = false;
    if (!placed.draggable || this.drag !== null) {
      return;
    }
    const element = event.currentTarget as HTMLElement;
    const rect = element.getBoundingClientRect();
    const y = event.clientY - rect.top;
    const kind: 'move' | 'top' | 'bottom' =
      y <= 6 ? 'top' : y >= rect.height - 6 ? 'bottom' : 'move';
    element.setPointerCapture(event.pointerId);
    event.stopPropagation();
    const colEl = element.parentElement as HTMLElement;
    this.drag = {
      pointerId: event.pointerId,
      kind,
      item: placed.item,
      dayIndex: column.index,
      captureEl: element,
      colEl,
      lane: placed.lane,
      lanes: placed.lanes,
      pressMinutes: this.pointerMinutes(event, colEl),
      startX: event.clientX,
      startY: event.clientY,
      dragging: false,
      result: null,
      drawn: null,
    };
    this.listenForEscape();
  }

  protected onColumnPointerDown(event: PointerEvent, column: DayColumn): void {
    this.suppressClick = false;
    if (!this.creatable() || this.drag !== null) {
      return;
    }
    // Presses on items are handled by the item; only empty space draws.
    if ((event.target as HTMLElement).closest('.cal-event') !== null) {
      return;
    }
    const element = event.currentTarget as HTMLElement;
    element.setPointerCapture(event.pointerId);
    this.drag = {
      pointerId: event.pointerId,
      kind: 'draw',
      item: null,
      dayIndex: column.index,
      captureEl: element,
      colEl: element,
      lane: 0,
      lanes: 1,
      pressMinutes: this.pointerMinutes(event, element),
      startX: event.clientX,
      startY: event.clientY,
      dragging: false,
      result: null,
      drawn: null,
    };
    this.listenForEscape();
  }

  /** Moves of a captured item bubble up to its column, so one handler serves items and draws. */
  protected onPointerMove(event: PointerEvent): void {
    const drag = this.drag;
    if (drag === null || event.pointerId !== drag.pointerId) {
      return;
    }
    if (!drag.dragging && this.belowThreshold(drag, event)) {
      return;
    }
    drag.dragging = true;
    const bounds = this.hours();
    const delta = this.pointerMinutes(event, drag.colEl) - drag.pressMinutes;
    if (drag.kind === 'draw') {
      drag.drawn = drawnRange(drag.pressMinutes, drag.pressMinutes + delta, bounds);
      this.draft.set({ dayIndex: drag.dayIndex, ...drag.drawn, lane: 0, lanes: 1 });
      return;
    }
    const item = drag.item!;
    let dayIndex = drag.dayIndex;
    if (drag.kind === 'move') {
      dayIndex = this.columnIndexAt(event.clientX, drag.colEl);
      drag.result = moveItem(item, delta, this.dayDelta(drag.dayIndex, dayIndex), bounds);
    } else {
      drag.result = resizeItem(item, drag.kind, delta, bounds);
    }
    this.draft.set({
      dayIndex,
      start: minutesOf(drag.result.start),
      end: minutesOf(drag.result.end),
      lane: drag.lane,
      lanes: drag.lanes,
    });
  }

  protected onPointerUp(event: PointerEvent): void {
    const drag = this.drag;
    if (drag === null || event.pointerId !== drag.pointerId) {
      return;
    }
    this.finishDrag();
    if (drag.kind === 'draw') {
      this.emitDrawn(drag);
      return;
    }
    if (drag.result !== null) {
      // The following click belongs to the drag, not to a fresh press.
      this.suppressClick = true;
      this.itemChanged.emit({ id: drag.item!.id, start: drag.result.start, end: drag.result.end });
    }
  }

  protected onPointerCancel(event: PointerEvent): void {
    if (this.drag !== null && event.pointerId === this.drag.pointerId) {
      this.finishDrag();
    }
  }

  protected onEventClick(placed: PlacedItem): void {
    if (this.suppressClick) {
      this.suppressClick = false;
      return;
    }
    this.itemClicked.emit(placed.id);
  }

  protected onEventKeydown(event: KeyboardEvent, column: DayColumn, placed: PlacedItem): void {
    const item = placed.item;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      this.itemClicked.emit(placed.id);
      return;
    }
    if (!placed.draggable) {
      return;
    }
    const bounds = this.hours();
    switch (event.key) {
      case 'ArrowUp':
      case 'ArrowDown': {
        const delta = event.key === 'ArrowUp' ? -15 : 15;
        if (event.shiftKey) {
          // Shift+↑ shortens and Shift+↓ lengthens, both at the end.
          this.changeItem(resizeItem(item, 'bottom', delta, bounds), 'resized to');
        } else {
          this.changeItem(moveItem(item, delta, 0, bounds), 'moved to');
        }
        event.preventDefault();
        break;
      }
      case 'ArrowLeft':
      case 'ArrowRight': {
        const target = this.clampColumn(column.index + (event.key === 'ArrowLeft' ? -1 : 1));
        this.changeItem(moveItem(item, 0, this.dayDelta(column.index, target), bounds), 'moved to');
        event.preventDefault();
        break;
      }
      case 'Delete':
      case 'Backspace': {
        event.preventDefault();
        this.itemDeleteRequested.emit(placed.id);
        this.announcement.set(`${item.issueKey} deleted`);
        break;
      }
    }
  }

  private changeItem(changed: CalendarItem, verb: 'moved to' | 'resized to'): void {
    this.keyboardChanged.set(changed);
    const when = `${formatTimeOfDay(minutesOf(changed.start))}–${formatTimeOfDay(minutesOf(changed.end))}`;
    this.itemChanged.emit({ id: changed.id, start: changed.start, end: changed.end });
    this.announcement.set(`${changed.issueKey} ${verb} ${weekdayName(changed.start)} ${when}`);
  }

  private belowThreshold(drag: DragState, event: PointerEvent): boolean {
    return Math.abs(event.clientX - drag.startX) < 4 && Math.abs(event.clientY - drag.startY) < 4;
  }

  /** The pointer's position as minutes from midnight, measured from the column's top. */
  private pointerMinutes(event: PointerEvent, colEl: HTMLElement): number {
    const top = colEl.getBoundingClientRect().top;
    return pxToMinutes(event.clientY - top, this.hours().from, this.hourPx());
  }

  /** The visible column under `clientX`, clamped to the first or last column. */
  private columnIndexAt(clientX: number, colEl: HTMLElement): number {
    const columns = Array.from(colEl.parentElement?.children ?? []).filter(
      (el): el is HTMLElement => el instanceof HTMLElement && el.classList.contains('cal-col'),
    );
    const rects = columns.map((column) => column.getBoundingClientRect());
    const index = rects.findIndex((rect) => clientX >= rect.left && clientX < rect.right);
    if (index !== -1) {
      return index;
    }
    return rects.length > 0 && clientX < rects[0].left ? 0 : Math.max(0, columns.length - 1);
  }

  private clampColumn(index: number): number {
    return Math.min(Math.max(index, 0), this.days().length - 1);
  }

  /** Calendar days between two visible columns (columns can skip days that aren't shown). */
  private dayDelta(fromIndex: number, toIndex: number): number {
    const days = this.days();
    return weekdayIndex(days[toIndex]) - weekdayIndex(days[fromIndex]);
  }

  private emitDrawn(drag: DragState): void {
    const day = this.days()[drag.dayIndex];
    // A press without a drag selects 30 minutes from the slot pressed.
    const range = drag.drawn ?? clickedRange(drag.pressMinutes, this.hours());
    this.rangeSelected.emit({
      start: minutesOnDay(day, range.start),
      end: minutesOnDay(day, range.end),
    });
  }

  private listenForEscape(): void {
    document.addEventListener('keydown', this.escapeHandler, true);
  }

  private readonly escapeHandler = (event: KeyboardEvent): void => {
    if (event.key === 'Escape' && this.drag !== null) {
      event.preventDefault();
      // The release that follows (and its click) belongs to the cancelled drag.
      this.suppressClick = true;
      this.finishDrag();
    }
  };

  /** Ends the drag: releases the pointer capture, removes the draft and the Escape listener. */
  private finishDrag(): void {
    const drag = this.drag;
    if (drag !== null) {
      try {
        drag.captureEl.releasePointerCapture(drag.pointerId);
      } catch {
        // The capture is already gone (for example after a cancel).
      }
    }
    this.drag = null;
    this.draft.set(null);
    document.removeEventListener('keydown', this.escapeHandler, true);
  }

  private buildColumns(): DayColumn[] {
    const items = this.items();
    const settings = this.settings();
    const days = this.days();
    const hours = this.hours();
    const hourPx = this.hourPx();
    const target = targetMinutes(settings);
    const totals = dayTotals(items, days, target);
    const today = this.today();
    const nowMinutes = minutesOf(this.now());
    return days.map((day, index) => {
      const assignments = new Map(
        layoutLanes(items.filter((item) => sameDay(item.start, day))).map((assignment) => [
          assignment.id,
          assignment,
        ]),
      );
      const placed: PlacedItem[] = items
        .filter((item) => sameDay(item.start, day))
        .sort((a, b) => minutesOf(a.start) - minutesOf(b.start))
        .map((item) => {
          const assignment = assignments.get(item.id)!;
          const duration = minutesOf(item.end) - minutesOf(item.start);
          const width = 100 / assignment.lanes;
          const top = minutesToPx(minutesOf(item.start), hours.from, hourPx) + 1;
          return {
            id: item.id,
            item,
            classes: [
              'cal-event',
              `ev-${item.kind}`,
              duration < 45 ? 'is-short' : '',
              duration <= 15 ? 'is-tiny' : '',
              item.estimated ? 'is-estimated' : '',
              item.state === 'new' && this.editable() ? 'is-new' : '',
              item.state === 'edited' ? 'is-edited' : '',
              item.state === 'deleted' ? 'is-deleted' : '',
            ]
              .filter(Boolean)
              .join(' '),
            label: `${item.issueKey} ${item.title}, ${weekdayName(day)} ${formatTimeOfDay(minutesOf(item.start))} to ${formatTimeOfDay(minutesOf(item.end))}`,
            key: item.issueKey,
            title: item.title,
            time: `${formatTimeOfDay(minutesOf(item.start))}–${formatTimeOfDay(minutesOf(item.end))}`,
            top,
            height: minutesToPx(minutesOf(item.end), hours.from, hourPx) - top - 1,
            left: `calc(${assignment.lane * width}% + 2px)`,
            width: `calc(${width}% - 4px)`,
            lane: assignment.lane,
            lanes: assignment.lanes,
            editable: item.editable === true,
            draggable: this.editable() && item.editable === true,
          };
        });
      const isOff = !settings.workDays.includes(isoWeekday(day));
      const height = minutesToPx(hours.to, hours.from, hourPx);
      const workStart = minutesOf(timeOnDay(day, settings.startTime));
      const workEnd = workStart + settings.hoursPerDay * 60 + settings.lunchMinutes;
      const lunch = isOff ? null : lunchBreak(this.weekStart(), isoWeekday(day), settings);
      const isToday = today !== null && sameDay(day, today);
      return {
        index,
        day,
        dow: weekdayName(day),
        date: day.getDate(),
        isToday,
        isOff,
        totalText: totals[index].minutes > 0 ? formatDuration(totals[index].minutes) : '–',
        totalState: totals[index].state,
        meterWidth: Math.min(100, (totals[index].minutes / target) * 100),
        height,
        outsideTop: isOff ? 0 : minutesToPx(workStart, hours.from, hourPx),
        outsideBottom: isOff ? height : height - minutesToPx(workEnd, hours.from, hourPx),
        lunch:
          lunch === null
            ? null
            : {
                top: minutesToPx(minutesOf(lunch.start), hours.from, hourPx),
                height:
                  minutesToPx(minutesOf(lunch.end), hours.from, hourPx) -
                  minutesToPx(minutesOf(lunch.start), hours.from, hourPx),
              },
        nowTop:
          isToday && nowMinutes >= hours.from && nowMinutes < hours.to
            ? minutesToPx(nowMinutes, hours.from, hourPx)
            : null,
        items: placed,
      };
    });
  }
}

/** Monday 0 to Sunday 6. */
function weekdayIndex(day: Date): number {
  return (day.getDay() + 6) % 7;
}
