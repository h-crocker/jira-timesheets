import { TestBed } from '@angular/core/testing';
import type { UserSettings } from '../../models/domain';
import { WeekCalendarComponent, type CalendarItemChange } from './week-calendar';
import type { CalendarItem } from './calendar-types';

/** Monday 2 November 2026. */
const WEEK_START = new Date(2026, 10, 2);

const SETTINGS: UserSettings = {
  startTime: '09:00',
  hoursPerDay: 7.5,
  lunchMinutes: 60,
  workDays: [1, 2, 3, 4, 5],
  allocations: [],
  schedules: [],
  spreadPrefixes: [],
  weekAllocations: {},
  leaveIssueKey: 'LEAVE-1',
  placeholderIssueKey: 'GEN-0',
  githubOrgs: [],
  generalIssueKey: 'GEN-1',
  testerFieldName: 'Tester',
  meetingMappings: [],
  microsoft: { tenantId: '', clientId: '', graphUrl: 'https://graph.microsoft.com/v1.0' },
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
    const fixture = create([item('a', 0, 9 * 60, 10 * 60)], true);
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
    const fixture = create([item('a', 0, 9 * 60, 10 * 60)], true);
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
});
