import { TestBed } from '@angular/core/testing';
import type { UserSettings } from '../../models/domain';
import {
  WeekCalendarComponent,
  type CalendarItemChange,
  type CalendarRange,
} from './week-calendar';
import type { CalendarItem } from './calendar-types';

/** Monday 2 November 2026. */
const WEEK_START = new Date(2026, 10, 2);

const SETTINGS: UserSettings = {
  startTime: '09:00',
  hoursPerDay: 7.5,
  lunchMinutes: 60,
  workDays: [1, 2, 3, 4, 5],
  leaveIssueKey: 'LEAVE-1',
  githubOrgs: [],
  teamsIssueKey: '',
  generalIssueKey: 'GEN-1',
  testerFieldName: 'Tester',
  meetingMappings: [],
  microsoft: {
    tenantId: '',
    clientId: '',
    graphUrl: 'https://graph.microsoft.com/v1.0',
    accessToken: '',
    tokenUrl: '',
  },
  theme: 'system',
};

/** An item on the week's `dayOffset`-th day, at whole-minute times. */
function item(
  id: string,
  dayOffset: number,
  start: number,
  end: number,
  extra: Partial<CalendarItem> = {},
): CalendarItem {
  const day = new Date(WEEK_START);
  day.setDate(day.getDate() + dayOffset);
  return {
    id,
    issueKey: 'WEB-142',
    title: `Item ${id}`,
    start: minutesOn(day, start),
    end: minutesOn(day, end),
    kind: 'logged',
    ...extra,
  };
}

function minutesOn(day: Date, minutes: number): Date {
  const result = new Date(day);
  result.setHours(0, minutes, 0, 0);
  return result;
}

describe('WeekCalendarComponent', () => {
  function create(items: CalendarItem[], editable = false) {
    const fixture = TestBed.createComponent(WeekCalendarComponent);
    fixture.componentRef.setInput('weekStart', WEEK_START);
    fixture.componentRef.setInput('settings', SETTINGS);
    fixture.componentRef.setInput('items', items);
    fixture.componentRef.setInput('editable', editable);
    fixture.detectChanges();
    return fixture;
  }

  it('renders one column per visible day', () => {
    const fixture = create([item('a', 0, 9 * 60, 10 * 60)]);
    const heads = fixture.nativeElement.querySelectorAll('[data-testid="day-head"]');
    const columns = fixture.nativeElement.querySelectorAll('[data-testid="day-column"]');
    expect(heads).toHaveLength(5);
    expect(columns).toHaveLength(5);
  });

  it('adds a Saturday column only when an item is on Saturday', () => {
    const fixture = create([item('a', 0, 9 * 60, 10 * 60)]);
    expect(fixture.nativeElement.querySelectorAll('[data-testid="day-column"]')).toHaveLength(5);

    fixture.componentRef.setInput('items', [
      item('a', 0, 9 * 60, 10 * 60),
      item('sat', 5, 9 * 60, 10 * 60),
    ]);
    fixture.detectChanges();
    const columns = fixture.nativeElement.querySelectorAll('[data-testid="day-column"]');
    expect(columns).toHaveLength(6);
  });

  it('renders each item with its kind and state classes', () => {
    const fixture = create([
      item('a', 0, 9 * 60, 9 * 60 + 30, { state: 'new', editable: true }),
      item('b', 1, 9 * 60, 9 * 60 + 10, { kind: 'ticket', estimated: true, state: 'edited' }),
      item('c', 2, 9 * 60, 9 * 60 + 30, { state: 'deleted' }),
    ]);
    fixture.componentRef.setInput('editable', true);
    fixture.detectChanges();
    const events = fixture.nativeElement.querySelectorAll('[data-testid="cal-event"]');
    expect(events[0].className).toContain('ev-logged');
    expect(events[0].className).toContain('is-new');
    expect(events[1].className).toContain('ev-ticket');
    expect(events[1].className).toContain('is-estimated');
    expect(events[1].className).toContain('is-edited');
    expect(events[1].className).toContain('is-tiny');
    expect(events[2].className).toContain('is-deleted');
  });

  it('shows the day total and excludes deleted items from it', () => {
    const fixture = create([
      item('a', 0, 9 * 60, 10 * 60),
      item('b', 0, 10 * 60, 11 * 60, { state: 'deleted' }),
    ]);
    fixture.detectChanges();
    const total = fixture.nativeElement.querySelector(
      '[data-testid="day-head"] [data-testid="day-total"]',
    );
    expect(total?.textContent).toContain('1h');
  });

  it('emits itemClicked on Enter', () => {
    const fixture = create([item('a', 0, 9 * 60, 10 * 60)]);
    const emitted: string[] = [];
    fixture.componentInstance.itemClicked.subscribe((id) => emitted.push(id));
    const event = fixture.nativeElement.querySelector('[data-testid="cal-event"]');
    event.focus();
    event.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
    );
    expect(emitted).toEqual(['a']);
  });

  it('emits itemDeleteRequested on Delete', () => {
    const fixture = create([item('a', 0, 9 * 60, 10 * 60, { editable: true })], true);
    const emitted: string[] = [];
    fixture.componentInstance.itemDeleteRequested.subscribe((id) => emitted.push(id));
    const event = fixture.nativeElement.querySelector('[data-testid="cal-event"]');
    event.focus();
    event.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Delete', bubbles: true, cancelable: true }),
    );
    expect(emitted).toEqual(['a']);
  });

  it('emits itemChanged for arrow keys and announces the change', () => {
    const fixture = create([item('a', 0, 9 * 60, 10 * 60, { editable: true })], true);
    const emitted: CalendarItemChange[] = [];
    fixture.componentInstance.itemChanged.subscribe((change) => emitted.push(change));
    const event = fixture.nativeElement.querySelector('[data-testid="cal-event"]');
    event.focus();
    event.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }),
    );
    fixture.detectChanges();
    expect(emitted).toHaveLength(1);
    expect(emitted[0].id).toBe('a');
    expect(emitted[0].start.getHours() * 60 + emitted[0].start.getMinutes()).toBe(9 * 60 + 15);
    expect(fixture.nativeElement.textContent).toContain('WEB-142 moved to Mon 09:15');
  });

  it("doesn't emit changes when not editable", () => {
    const fixture = create([item('a', 0, 9 * 60, 10 * 60)]);
    const changes: CalendarItemChange[] = [];
    const deletions: string[] = [];
    fixture.componentInstance.itemChanged.subscribe((change) => changes.push(change));
    fixture.componentInstance.itemDeleteRequested.subscribe((id) => deletions.push(id));
    const event = fixture.nativeElement.querySelector('[data-testid="cal-event"]');
    event.focus();
    event.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }),
    );
    event.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Delete', bubbles: true, cancelable: true }),
    );
    expect(changes).toEqual([]);
    expect(deletions).toEqual([]);
  });

  describe('keyboard', () => {
    describe('keeping the focus on a changed item', () => {
      function focused(fixture: ReturnType<typeof create>, id: string): HTMLElement {
        const el = fixture.nativeElement.querySelector(`[data-item-id="${id}"]`) as HTMLElement;
        document.body.appendChild(fixture.nativeElement);
        el.focus();
        return el;
      }

      const press = (el: HTMLElement, key: string) =>
        el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));

      const active = () => document.activeElement?.getAttribute('data-item-id');

      it('follows an item the keyboard moved to another day', () => {
        const original = item('a', 0, 9 * 60, 10 * 60, { editable: true });
        const fixture = create([original], true);
        press(focused(fixture, 'a'), 'ArrowRight');
        fixture.componentRef.setInput('items', [item('a', 1, 9 * 60, 10 * 60, { editable: true })]);
        fixture.detectChanges();
        const column = fixture.nativeElement.querySelectorAll('[data-testid="day-column"]')[1];
        expect(column.contains(document.activeElement)).toBe(true);
        expect(active()).toBe('a');
      });

      it('finds an item that came back with a new id, by its ticket and times', () => {
        const fixture = create([item('est:a', 0, 9 * 60, 10 * 60, { editable: true })], true);
        press(focused(fixture, 'est:a'), 'ArrowDown');
        fixture.componentRef.setInput('items', [
          item('pin:p1', 0, 9 * 60 + 15, 10 * 60 + 15, { editable: true }),
          // The time left behind is refilled by the estimate, under the old id.
          item('est:a', 0, 9 * 60, 9 * 60 + 15, { editable: true }),
        ]);
        fixture.detectChanges();
        expect(active()).toBe('pin:p1');
      });

      it('only takes the focus back once', () => {
        const fixture = create([item('a', 0, 9 * 60, 10 * 60, { editable: true })], true);
        press(focused(fixture, 'a'), 'ArrowDown');
        const moved = item('a', 0, 9 * 60 + 15, 10 * 60 + 15, { editable: true });
        fixture.componentRef.setInput('items', [moved]);
        fixture.detectChanges();
        const other = document.createElement('input');
        document.body.appendChild(other);
        other.focus();
        fixture.componentRef.setInput('items', [{ ...moved }]);
        fixture.detectChanges();
        expect(document.activeElement).toBe(other);
        other.remove();
      });
    });

    function press(fixture: ReturnType<typeof create>, key: string, shiftKey = false, index = 0) {
      const element = fixture.nativeElement.querySelectorAll('[data-testid="cal-event"]')[index];
      element.focus();
      const event = new KeyboardEvent('keydown', {
        key,
        shiftKey,
        bubbles: true,
        cancelable: true,
      });
      element.dispatchEvent(event);
      fixture.detectChanges();
      return event;
    }

    function changesOf(fixture: ReturnType<typeof create>): CalendarItemChange[] {
      const emitted: CalendarItemChange[] = [];
      fixture.componentInstance.itemChanged.subscribe((change) => emitted.push(change));
      return emitted;
    }

    it('shortens by 15 minutes on Shift+ArrowUp and lengthens on Shift+ArrowDown', () => {
      const fixture = create([item('a', 0, 9 * 60, 10 * 60, { editable: true })], true);
      const emitted = changesOf(fixture);
      press(fixture, 'ArrowUp', true);
      press(fixture, 'ArrowDown', true);
      expect(emitted.map((change) => [minutes(change.start), minutes(change.end)])).toEqual([
        [9 * 60, 9 * 60 + 45],
        [9 * 60, 10 * 60 + 15],
      ]);
      expect(fixture.nativeElement.textContent).toContain('WEB-142 resized to Mon 09:00–10:15');
    });

    it('moves to the next and previous visible column, skipping hidden days', () => {
      const fixture = TestBed.createComponent(WeekCalendarComponent);
      fixture.componentRef.setInput('weekStart', WEEK_START);
      fixture.componentRef.setInput('settings', { ...SETTINGS, workDays: [1, 2, 4, 5] });
      fixture.componentRef.setInput('items', [item('a', 1, 9 * 60, 10 * 60, { editable: true })]);
      fixture.componentRef.setInput('editable', true);
      fixture.detectChanges();
      const emitted = changesOf(fixture);
      press(fixture, 'ArrowRight');
      press(fixture, 'ArrowLeft');
      expect(emitted.map((change) => change.start.getDate())).toEqual([5, 2]);
      expect(minutes(emitted[0].start)).toBe(9 * 60);
    });

    it('keeps day moves inside the visible columns', () => {
      const fixture = create([item('a', 4, 9 * 60, 10 * 60, { editable: true })], true);
      const emitted = changesOf(fixture);
      press(fixture, 'ArrowRight');
      expect(emitted.every((change) => change.start.getDate() === 6)).toBe(true);
    });

    it('emits itemClicked on Space', () => {
      const fixture = create([item('a', 0, 9 * 60, 10 * 60)]);
      const emitted: string[] = [];
      fixture.componentInstance.itemClicked.subscribe((id) => emitted.push(id));
      const event = press(fixture, ' ');
      expect(emitted).toEqual(['a']);
      expect(event.defaultPrevented).toBe(true);
    });

    it("doesn't move, resize or delete items that aren't editable", () => {
      const fixture = create([item('a', 0, 9 * 60, 10 * 60)], true);
      const emitted = changesOf(fixture);
      const deletions: string[] = [];
      fixture.componentInstance.itemDeleteRequested.subscribe((id) => deletions.push(id));
      for (const key of ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Delete']) {
        press(fixture, key);
        press(fixture, key, true);
      }
      expect(emitted).toEqual([]);
      expect(deletions).toEqual([]);
    });
  });

  describe('pointer', () => {
    const COLUMN_WIDTH = 100;
    const captures: { set: number; release: number } = { set: 0, release: 0 };
    let originals: {
      rect: typeof HTMLElement.prototype.getBoundingClientRect;
      set: typeof HTMLElement.prototype.setPointerCapture;
      release: typeof HTMLElement.prototype.releasePointerCapture;
    };

    /** Lays the columns out side by side at the top of the page, and items by their styles. */
    function fakeRect(this: HTMLElement): DOMRect {
      if (this.classList.contains('cal-col')) {
        const columns = Array.from(this.parentElement!.querySelectorAll(':scope > .cal-col'));
        const left = columns.indexOf(this) * COLUMN_WIDTH;
        const height = parseFloat(this.style.height);
        return new DOMRect(left, 0, COLUMN_WIDTH, height);
      }
      if (this.classList.contains('cal-event')) {
        const column = fakeRect.call(this.parentElement!);
        return new DOMRect(
          column.left,
          parseFloat(this.style.top),
          COLUMN_WIDTH,
          parseFloat(this.style.height),
        );
      }
      return new DOMRect(0, 0, 0, 0);
    }

    beforeEach(() => {
      captures.set = 0;
      captures.release = 0;
      originals = {
        rect: HTMLElement.prototype.getBoundingClientRect,
        set: HTMLElement.prototype.setPointerCapture,
        release: HTMLElement.prototype.releasePointerCapture,
      };
      HTMLElement.prototype.getBoundingClientRect = fakeRect;
      HTMLElement.prototype.setPointerCapture = () => {
        captures.set++;
      };
      HTMLElement.prototype.releasePointerCapture = () => {
        captures.release++;
      };
    });

    afterEach(() => {
      HTMLElement.prototype.getBoundingClientRect = originals.rect;
      HTMLElement.prototype.setPointerCapture = originals.set;
      HTMLElement.prototype.releasePointerCapture = originals.release;
    });

    function pointer(target: Element, type: string, clientX: number, clientY: number): void {
      target.dispatchEvent(
        new PointerEvent(type, { pointerId: 1, clientX, clientY, bubbles: true, cancelable: true }),
      );
    }

    function setup(items: CalendarItem[], options: { creatable?: boolean } = {}) {
      const fixture = create(items, true);
      fixture.componentRef.setInput('creatable', options.creatable ?? false);
      fixture.detectChanges();
      const changes: CalendarItemChange[] = [];
      const clicks: string[] = [];
      const ranges: CalendarRange[] = [];
      fixture.componentInstance.itemChanged.subscribe((change) => changes.push(change));
      fixture.componentInstance.itemClicked.subscribe((id) => clicks.push(id));
      fixture.componentInstance.rangeSelected.subscribe((range) => ranges.push(range));
      const event = (): HTMLElement =>
        fixture.nativeElement.querySelector('[data-testid="cal-event"]:not(.is-draft)');
      const columns = (): HTMLElement[] =>
        Array.from(fixture.nativeElement.querySelectorAll('[data-testid="day-column"]'));
      return { fixture, changes, clicks, ranges, event, columns };
    }

    // Hours start at 08:00 and an hour is 64px, so Mon 09:00–10:00 sits at 65px, 62px tall.
    const EDITABLE = item('a', 0, 9 * 60, 10 * 60, { editable: true });

    it('moves an item by the pointer travel, snapped, without jumping', () => {
      const { fixture, changes, event } = setup([EDITABLE]);
      const element = event();
      pointer(element, 'pointerdown', 50, 95);
      pointer(element, 'pointermove', 50, 95 + 64);
      fixture.detectChanges();
      const draft = fixture.nativeElement.querySelector('.cal-event.is-draft');
      expect(draft?.textContent).toContain('10:00–11:00');
      pointer(element, 'pointerup', 50, 95 + 64);
      expect(changes).toHaveLength(1);
      expect([minutes(changes[0].start), minutes(changes[0].end)]).toEqual([10 * 60, 11 * 60]);
      expect(changes[0].start.getDate()).toBe(2);
    });

    it('a small pointer move keeps the item where it is', () => {
      const { changes, event } = setup([EDITABLE]);
      const element = event();
      pointer(element, 'pointerdown', 50, 95);
      pointer(element, 'pointermove', 50, 95 + 5);
      pointer(element, 'pointerup', 50, 95 + 5);
      expect([minutes(changes[0].start), minutes(changes[0].end)]).toEqual([9 * 60, 10 * 60]);
    });

    it('moves an item to the visible column under the pointer', () => {
      const fixture = TestBed.createComponent(WeekCalendarComponent);
      fixture.componentRef.setInput('weekStart', WEEK_START);
      fixture.componentRef.setInput('settings', { ...SETTINGS, workDays: [1, 2, 4, 5] });
      fixture.componentRef.setInput('items', [item('a', 1, 9 * 60, 10 * 60, { editable: true })]);
      fixture.componentRef.setInput('editable', true);
      fixture.detectChanges();
      const changes: CalendarItemChange[] = [];
      fixture.componentInstance.itemChanged.subscribe((change) => changes.push(change));
      const element = fixture.nativeElement.querySelector('[data-testid="cal-event"]');
      pointer(element, 'pointerdown', 150, 95);
      pointer(element, 'pointermove', 250, 95);
      pointer(element, 'pointerup', 250, 95);
      // The third visible column is Thursday 5 November.
      expect(changes[0].start.getDate()).toBe(5);
      expect(minutes(changes[0].start)).toBe(9 * 60);
    });

    it('resizes from the bottom edge', () => {
      const { changes, event } = setup([EDITABLE]);
      const element = event();
      pointer(element, 'pointerdown', 50, 65 + 59);
      pointer(element, 'pointermove', 50, 65 + 59 + 32);
      pointer(element, 'pointerup', 50, 65 + 59 + 32);
      expect([minutes(changes[0].start), minutes(changes[0].end)]).toEqual([9 * 60, 10 * 60 + 30]);
    });

    it('resizes from the top edge', () => {
      const { changes, event } = setup([EDITABLE]);
      const element = event();
      pointer(element, 'pointerdown', 50, 65 + 3);
      pointer(element, 'pointermove', 50, 65 + 3 - 32);
      pointer(element, 'pointerup', 50, 65 + 3 - 32);
      expect([minutes(changes[0].start), minutes(changes[0].end)]).toEqual([8 * 60 + 30, 10 * 60]);
    });

    it('treats a press that moves less than 4px as a click', () => {
      const { fixture, changes, clicks, event } = setup([EDITABLE]);
      const element = event();
      pointer(element, 'pointerdown', 50, 95);
      pointer(element, 'pointermove', 52, 98);
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('.is-draft')).toBeNull();
      pointer(element, 'pointerup', 52, 98);
      element.click();
      expect(changes).toEqual([]);
      expect(clicks).toEqual(['a']);
    });

    it("doesn't treat the click that ends a drag as a click", () => {
      const { changes, clicks, event } = setup([EDITABLE]);
      const element = event();
      pointer(element, 'pointerdown', 50, 95);
      pointer(element, 'pointermove', 50, 159);
      pointer(element, 'pointerup', 50, 159);
      element.click();
      expect(changes).toHaveLength(1);
      expect(clicks).toEqual([]);
    });

    it('cancels a drag on Escape, releasing the pointer and swallowing only its click', () => {
      const { fixture, changes, clicks, event } = setup([EDITABLE]);
      const element = event();
      pointer(element, 'pointerdown', 50, 95);
      pointer(element, 'pointermove', 50, 159);
      fixture.detectChanges();
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('.is-draft')).toBeNull();
      expect(captures.release).toBe(1);
      pointer(element, 'pointerup', 50, 159);
      element.click();
      expect(changes).toEqual([]);
      expect(clicks).toEqual([]);

      // A later real click still counts.
      pointer(element, 'pointerdown', 50, 95);
      pointer(element, 'pointerup', 50, 95);
      element.click();
      expect(clicks).toEqual(['a']);
    });

    it("doesn't drag items that aren't editable", () => {
      const { fixture, changes, event } = setup([item('a', 0, 9 * 60, 10 * 60)]);
      const element = event();
      pointer(element, 'pointerdown', 50, 95);
      pointer(element, 'pointermove', 50, 159);
      fixture.detectChanges();
      pointer(element, 'pointerup', 50, 159);
      expect(fixture.nativeElement.querySelector('.is-draft')).toBeNull();
      expect(changes).toEqual([]);
      expect(captures.set).toBe(0);
    });

    it("doesn't drag when the calendar isn't editable", () => {
      const fixture = create([EDITABLE]);
      const changes: CalendarItemChange[] = [];
      fixture.componentInstance.itemChanged.subscribe((change) => changes.push(change));
      const element = fixture.nativeElement.querySelector('[data-testid="cal-event"]');
      pointer(element, 'pointerdown', 50, 95);
      pointer(element, 'pointermove', 50, 159);
      pointer(element, 'pointerup', 50, 159);
      expect(changes).toEqual([]);
    });

    it('draws a block on empty space, showing a draft, and emits the range', () => {
      const { fixture, ranges, columns } = setup([EDITABLE], { creatable: true });
      const column = columns()[1];
      pointer(column, 'pointerdown', 150, 128);
      pointer(column, 'pointermove', 150, 192);
      fixture.detectChanges();
      const draft = column.querySelector('.cal-event.is-draft');
      expect(draft?.textContent).toContain('10:00–11:00');
      pointer(column, 'pointerup', 150, 192);
      fixture.detectChanges();
      expect(column.querySelector('.is-draft')).toBeNull();
      expect(ranges).toHaveLength(1);
      expect(ranges[0].start.getDate()).toBe(3);
      expect([minutes(ranges[0].start), minutes(ranges[0].end)]).toEqual([10 * 60, 11 * 60]);
    });

    it('selects 30 minutes when empty space is clicked without dragging', () => {
      const { ranges, columns } = setup([EDITABLE], { creatable: true });
      const column = columns()[1];
      pointer(column, 'pointerdown', 150, 128);
      pointer(column, 'pointerup', 150, 128);
      expect([minutes(ranges[0].start), minutes(ranges[0].end)]).toEqual([10 * 60, 10 * 60 + 30]);
    });

    it("doesn't draw when the calendar isn't creatable", () => {
      const { ranges, columns } = setup([EDITABLE]);
      const column = columns()[1];
      pointer(column, 'pointerdown', 150, 128);
      pointer(column, 'pointermove', 150, 192);
      pointer(column, 'pointerup', 150, 192);
      expect(ranges).toEqual([]);
      expect(captures.set).toBe(0);
    });

    it('cancels a draw on Escape', () => {
      const { ranges, columns } = setup([EDITABLE], { creatable: true });
      const column = columns()[1];
      pointer(column, 'pointerdown', 150, 128);
      pointer(column, 'pointermove', 150, 192);
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
      pointer(column, 'pointerup', 150, 192);
      expect(ranges).toEqual([]);
      expect(captures.release).toBe(1);
    });

    it('turns off touch scrolling on editable items and drawable columns only', () => {
      const { fixture, columns } = setup([EDITABLE, item('b', 1, 9 * 60, 10 * 60)], {
        creatable: true,
      });
      const events = fixture.nativeElement.querySelectorAll('[data-testid="cal-event"]');
      expect(events[0].style.touchAction).toBe('none');
      expect(events[1].style.touchAction).toBe('');
      expect(columns()[0].style.touchAction).toBe('none');

      const readOnly = create([EDITABLE]);
      const readOnlyEvent = readOnly.nativeElement.querySelector('[data-testid="cal-event"]');
      expect(readOnlyEvent.style.touchAction).toBe('');
      expect(
        readOnly.nativeElement.querySelector('[data-testid="day-column"]').style.touchAction,
      ).toBe('');
    });
  });
});

function minutes(date: Date): number {
  return date.getHours() * 60 + date.getMinutes();
}
