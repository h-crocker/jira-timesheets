import { TestBed } from '@angular/core/testing';
import { DevCalendarPage } from './dev-calendar-page';

describe('DevCalendarPage', () => {
  it('renders both calendars with the step 4 week', () => {
    const fixture = TestBed.createComponent(DevCalendarPage);
    fixture.detectChanges();
    const calendars = fixture.nativeElement.querySelectorAll('app-week-calendar');
    expect(calendars).toHaveLength(2);
    expect(fixture.nativeElement.querySelectorAll('[data-testid="day-head"]')).toHaveLength(10);
    expect(fixture.nativeElement.querySelectorAll('[data-testid="cal-event"]')).toHaveLength(62);
  });

  it('applies an itemChanged to its items and shows it in the <pre>', () => {
    const fixture = TestBed.createComponent(DevCalendarPage);
    fixture.detectChanges();
    const editable = fixture.nativeElement.querySelectorAll('app-week-calendar')[1];
    const first = editable.querySelector('[data-item-id="cal-1"]') as HTMLElement;
    first.focus();
    first.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }),
    );
    fixture.detectChanges();

    expect(
      fixture.componentInstance.items()[0].start.getHours() * 60 +
        fixture.componentInstance.items()[0].start.getMinutes(),
    ).toBe(9 * 60 + 15);
    const pre = fixture.nativeElement.querySelector('[data-testid="last-change"]') as HTMLElement;
    expect(pre.textContent).toBe('itemChanged: WEB-142 09:15–09:45');
  });

  it('marks an item deleted on itemDeleteRequested', () => {
    const fixture = TestBed.createComponent(DevCalendarPage);
    fixture.detectChanges();
    const editable = fixture.nativeElement.querySelectorAll('app-week-calendar')[1];
    const first = editable.querySelector('[data-item-id="cal-1"]') as HTMLElement;
    first.focus();
    first.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Delete', bubbles: true, cancelable: true }),
    );
    fixture.detectChanges();

    expect(fixture.componentInstance.items()[0].state).toBe('deleted');
    const pre = fixture.nativeElement.querySelector('[data-testid="last-change"]') as HTMLElement;
    expect(pre.textContent).toBe('itemDeleteRequested: WEB-142');
  });
});
