import { Component, OnDestroy, computed, input, output, signal } from '@angular/core';
import type { UserSettings } from '../../models/domain';
import { isoWeekday, lunchBreak, timeOnDay } from '../../services/schedule-time';
import {
  dayTotals,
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
  snap,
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
  colEl: HTMLElement;
  lane: number;
  lanes: number;
  /** The item's start, in minutes; for a draw, the pointer's minutes at the press. */
  originStart: number;
  /** Minutes between the press point and the item's start, for moves. */
  grabOffset: number;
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
    if (!this.editable() || !placed.item.editable) {
      return;
    }
    const element = event.currentTarget as HTMLElement;
    const rect = element.getBoundingClientRect();
    const y = event.clientY - rect.top;
    const kind: 'move' | 'top' | 'bottom' =
      y <= 6 ? 'top' : y >= rect.height - 6 ? 'bottom' : 'move';
    element.setPointerCapture(event.pointerId);
    event.stopPropagation();
    const from = this.hours().from;
    const hourPx = this.hourPx();
    this.drag = {
      pointerId: event.pointerId,
      kind,
      item: placed.item,
      dayIndex: column.index,
      colEl: element.parentElement as HTMLElement,
      lane: placed.lane,
      lanes: placed.lanes,
      originStart: minutesOf(placed.item.start),
      grabOffset: pxToMinutes(y, from, hourPx) - minutesOf(placed.item.start),
      startX: event.clientX,
      startY: event.clientY,
      dragging: false,
      result: null,
      drawn: null,
    };
    this.listenForEscape();
  }

  protected onEventPointerMove(event: PointerEvent): void {
    const drag = this.drag;
    if (drag === null || event.pointerId !== drag.pointerId) {
      return;
    }
    if (!drag.dragging && this.belowThreshold(drag, event)) {
      return;
    }
    drag.dragging = true;
    const { from, to } = this.hours();
    const hourPx = this.hourPx();
    const column =
      drag.kind === 'draw' ? drag.dayIndex : this.columnIndexAt(event.clientX, drag.colEl);
    const pointerMinutes = pxToMinutes(
      event.clientY - drag.colEl.getBoundingClientRect().top,
      from,
      hourPx,
    );
    if (drag.kind === 'draw') {
      let start = Math.min(snap(drag.originStart), snap(pointerMinutes));
      let end = Math.max(snap(drag.originStart), snap(pointerMinutes));
      if (end - start < 15) {
        end = start + 15;
      }
      start = Math.min(Math.max(start, from), to - 15);
      end = Math.min(Math.max(end, start + 15), to);
      drag.drawn = { start, end };
      this.draft.set({ dayIndex: drag.dayIndex, start, end, lane: 0, lanes: 1 });
      return;
    }
    if (drag.kind === 'move') {
      const moved = moveItem(drag.item!, pointerMinutes - drag.grabOffset, column - drag.dayIndex, {
        from,
        to,
      });
      drag.result = moved;
      this.draft.set({
        dayIndex: column,
        start: minutesOf(moved.start),
        end: minutesOf(moved.end),
        lane: drag.lane,
        lanes: drag.lanes,
      });
      return;
    }
    const origin = drag.kind === 'top' ? drag.originStart : minutesOf(drag.item!.end);
    const resized = resizeItem(drag.item!, drag.kind, pointerMinutes - origin, { from, to });
    drag.result = resized;
    this.draft.set({
      dayIndex: drag.dayIndex,
      start: minutesOf(resized.start),
      end: minutesOf(resized.end),
      lane: drag.lane,
      lanes: drag.lanes,
    });
  }

  protected onEventPointerUp(event: PointerEvent): void {
    const drag = this.drag;
    if (drag === null || drag.kind === 'draw' || event.pointerId !== drag.pointerId) {
      return;
    }
    this.releaseCapture(event);
    const result = drag.result;
    this.finishDrag();
    if (result !== null) {
      // The following click belongs to the drag, not to a fresh press.
      this.suppressClick = true;
      this.itemChanged.emit({ id: drag.item!.id, start: result.start, end: result.end });
    }
  }

  protected onColumnPointerDown(event: PointerEvent, column: DayColumn): void {
    if (!this.creatable() || this.drag !== null) {
      return;
    }
    // Presses on items are handled by the item; only empty space draws.
    if ((event.target as HTMLElement).closest('.cal-event') !== null) {
      return;
    }
    const element = event.currentTarget as HTMLElement;
    element.setPointerCapture(event.pointerId);
    const from = this.hours().from;
    const hourPx = this.hourPx();
    this.drag = {
      pointerId: event.pointerId,
      kind: 'draw',
      item: null,
      dayIndex: column.index,
      colEl: element,
      lane: 0,
      lanes: 1,
      originStart: pxToMinutes(event.clientY - element.getBoundingClientRect().top, from, hourPx),
      grabOffset: 0,
      startX: event.clientX,
      startY: event.clientY,
      dragging: false,
      result: null,
      drawn: null,
    };
    this.listenForEscape();
  }

  protected onColumnPointerUp(event: PointerEvent): void {
    const drag = this.drag;
    if (drag === null || drag.kind !== 'draw' || event.pointerId !== drag.pointerId) {
      return;
    }
    this.releaseCapture(event);
    const day = this.days()[drag.dayIndex];
    const { from, to } = this.hours();
    this.finishDrag();
    if (drag.drawn !== null) {
      this.rangeSelected.emit({
        start: minutesOnDay(day, drag.drawn.start),
        end: minutesOnDay(day, drag.drawn.end),
      });
      return;
    }
    // A press without a drag selects 30 minutes from the slot pressed.
    const start = Math.min(Math.max(snap(drag.originStart), from), to - 30);
    this.rangeSelected.emit({
      start: minutesOnDay(day, start),
      end: minutesOnDay(day, start + 30),
    });
  }

  protected onEventPointerCancel(event: PointerEvent): void {
    if (this.drag !== null && event.pointerId === this.drag.pointerId) {
      this.releaseCapture(event);
      this.finishDrag();
    }
  }

  protected onColumnPointerCancel(event: PointerEvent): void {
    this.onEventPointerCancel(event);
  }

  protected onEventClick(placed: PlacedItem): void {
    if (this.suppressClick) {
      this.suppressClick = false;
      return;
    }
    this.itemClicked.emit(placed.id);
  }

  protected onEventKeydown(event: KeyboardEvent, placed: PlacedItem): void {
    const item = placed.item;
    if (event.key === 'Enter') {
      event.preventDefault();
      this.itemClicked.emit(placed.id);
      return;
    }
    if (!this.editable()) {
      return;
    }
    const bounds = { from: this.hours().from, to: this.hours().to };
    switch (event.key) {
      case 'ArrowUp':
      case 'ArrowDown': {
        const direction = event.key === 'ArrowUp' ? -15 : 15;
        if (event.shiftKey) {
          const edge: 'top' | 'bottom' = event.key === 'ArrowUp' ? 'top' : 'bottom';
          this.changeItem(resizeItem(item, edge, direction, bounds), 'resized to');
        } else {
          this.changeItem(moveItem(item, direction, 0, bounds), 'moved to');
        }
        event.preventDefault();
        break;
      }
      case 'ArrowLeft':
      case 'ArrowRight': {
        this.changeItem(moveItem(item, 0, event.key === 'ArrowLeft' ? -1 : 1, bounds), 'moved to');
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
    const when = `${formatTimeOfDay(minutesOf(changed.start))}–${formatTimeOfDay(minutesOf(changed.end))}`;
    this.itemChanged.emit({ id: changed.id, start: changed.start, end: changed.end });
    this.announcement.set(`${changed.issueKey} ${verb} ${weekdayName(changed.start)} ${when}`);
  }

  private belowThreshold(drag: DragState, event: PointerEvent): boolean {
    return Math.abs(event.clientX - drag.startX) < 4 && Math.abs(event.clientY - drag.startY) < 4;
  }

  /** The day column under `clientX`, or the column the drag started in when none matches. */
  private columnIndexAt(clientX: number, colEl: HTMLElement): number {
    const columns = Array.from(colEl.parentElement?.children ?? []).filter(
      (el): el is HTMLElement => el instanceof HTMLElement && el.classList.contains('cal-col'),
    );
    const index = columns.findIndex((column) => {
      const rect = column.getBoundingClientRect();
      return clientX >= rect.left && clientX < rect.right;
    });
    return index === -1 ? columns.indexOf(colEl) : index;
  }

  private releaseCapture(event: PointerEvent): void {
    const element = event.currentTarget as HTMLElement;
    try {
      element.releasePointerCapture(event.pointerId);
    } catch {
      // The capture is already gone (for example after a cancel).
    }
  }

  private listenForEscape(): void {
    document.addEventListener('keydown', this.escapeHandler, true);
  }

  private readonly escapeHandler = (event: KeyboardEvent): void => {
    if (event.key === 'Escape' && this.drag !== null) {
      event.preventDefault();
      this.finishDrag();
    }
  };

  private finishDrag(): void {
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
