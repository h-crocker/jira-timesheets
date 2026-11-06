import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { WeekNavComponent } from './week-nav';

function localDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

@Component({
  template: ` <app-week-nav [weekStart]="weekStart" (weekChange)="onWeekChange($event)" /> `,
  imports: [WeekNavComponent],
})
class TestHost {
  readonly weekStart = new Date(2026, 8, 28); // Mon 28 Sep 2026
  received: Date | null = null;

  protected onWeekChange(week: Date): void {
    this.received = week;
  }
}

describe('WeekNavComponent', () => {
  let host: TestHost;
  let fixture: { componentInstance: TestHost; detectChanges(): void; nativeElement: unknown };

  beforeEach(() => {
    fixture = TestBed.createComponent(TestHost) as unknown as typeof fixture;
    host = fixture.componentInstance;
    fixture.detectChanges();
  });

  const root = () => fixture.nativeElement as HTMLElement;

  it('renders the week label', () => {
    const label = root().querySelector('.week-label');
    expect(label).toBeTruthy();
    // The working days, day first, with the year (design.md Principles).
    expect(label!.textContent!.trim()).toBe('28 Sep – 2 Oct 2026');
  });

  it('emits the previous week when ‹ is clicked', () => {
    const prev = root().querySelector('button[aria-label="Previous week"]') as HTMLButtonElement;
    expect(prev).toBeTruthy();
    prev.click();
    expect(host.received).not.toBeNull();
    // One week before Mon 28 Sep 2026 is Mon 21 Sep 2026.
    expect(localDate(host.received!)).toBe('2026-09-21');
  });

  it('emits the next week when › is clicked', () => {
    const next = root().querySelector('button[aria-label="Next week"]') as HTMLButtonElement;
    expect(next).toBeTruthy();
    next.click();
    expect(host.received).not.toBeNull();
    // One week after Mon 28 Sep 2026 is Mon 5 Oct 2026.
    expect(localDate(host.received!)).toBe('2026-10-05');
  });

  it('emits this week when "This week" is clicked', () => {
    // The "This week" button has visible text, not an aria-label.
    const buttons = Array.from(root().querySelectorAll('button'));
    const thisWeek = buttons.find((b) => b.textContent?.trim() === 'This week') as
      HTMLButtonElement | undefined;
    expect(thisWeek).toBeTruthy();
    thisWeek!.click();
    expect(host.received).not.toBeNull();
    // This week's Monday.
    const expected = new Date();
    const offset = (expected.getDay() + 6) % 7;
    const monday = new Date(expected.getFullYear(), expected.getMonth(), expected.getDate());
    monday.setDate(monday.getDate() - offset);
    expect(localDate(host.received!)).toBe(localDate(monday));
  });
});
