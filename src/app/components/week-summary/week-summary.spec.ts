import { TestBed } from '@angular/core/testing';
import { WeekSummaryComponent } from './week-summary';
import type { DayTotal } from '../../components/week-calendar/calendar-geometry';

const TARGET = 450; // A day's hours: 7.5 hours in minutes.
const WEEK_TARGET = 5 * TARGET; // Five working days: 37h 30m.

function day(minutes: number, dayOffset = 0): DayTotal {
  const state =
    minutes > TARGET ? 'is-over' : minutes === TARGET ? 'is-full' : minutes > 0 ? 'is-under' : '';
  return { day: new Date(2026, 8, 28 + dayOffset), minutes, state };
}

describe('WeekSummaryComponent', () => {
  function create(days: DayTotal[]) {
    const fixture = TestBed.createComponent(WeekSummaryComponent);
    fixture.componentRef.setInput('days', days);
    fixture.componentRef.setInput('targetMinutes', WEEK_TARGET);
    fixture.componentRef.setInput('dayTargetMinutes', TARGET);
    fixture.detectChanges();
    return fixture;
  }

  it('shows the total minutes', () => {
    const fixture = create([day(300), day(150, 1)]);
    expect(fixture.nativeElement.querySelector('strong').textContent).toBe('7h 30m');
  });

  it("shows the total against the week's hours", () => {
    const fixture = create([day(300)]);
    expect(fixture.nativeElement.textContent).toContain('of 37h 30m logged');
  });

  it("fills the progress bar against the week's hours", () => {
    const fixture = create([day(450), day(450, 1)]);
    const progress = fixture.nativeElement.querySelector('.progress i');
    expect(progress.style.width).toBe('40%');
  });

  it('fills the progress bar when the week is full', () => {
    const fixture = create([0, 1, 2, 3, 4].map((offset) => day(450, offset)));
    const progress = fixture.nativeElement.querySelector('.progress i');
    expect(progress.style.width).toBe('100%');
  });

  it('shows badges for days over', () => {
    const fixture = create([day(500), day(0, 1)]);
    const badges = fixture.nativeElement.querySelectorAll('.week-summary-status span');
    expect(badges.length).toBe(2);
    expect(badges[0].textContent).toBe('Mon over by 50m');
    expect(badges[0].classList).toContain('badge');
    expect(badges[0].classList).toContain('badge-danger');
  });

  it('shows badges for days under', () => {
    const fixture = create([day(300), day(0, 1)]);
    const badges = fixture.nativeElement.querySelectorAll('.week-summary-status span');
    expect(badges.length).toBe(2);
    expect(badges[0].textContent).toBe('Mon 2h 30m to go');
    expect(badges[0].classList).toContain('badge');
    expect(badges[0].classList).toContain('badge-warning');
  });

  it('groups consecutive not-started days', () => {
    const days: DayTotal[] = [
      { day: new Date(2026, 8, 28), minutes: 0, state: '' }, // Mon 28 Sep
      { day: new Date(2026, 8, 29), minutes: 450, state: 'is-full' }, // Tue 29 Sep
      { day: new Date(2026, 8, 30), minutes: 0, state: '' }, // Wed 30 Sep
      { day: new Date(2026, 9, 1), minutes: 0, state: '' }, // Thu 1 Oct
      { day: new Date(2026, 9, 2), minutes: 0, state: '' }, // Fri 2 Oct
    ];
    const fixture = create(days);
    const badges = fixture.nativeElement.querySelectorAll('.week-summary-status span');
    expect(badges.length).toBe(2);
    expect(badges[0].textContent).toBe('Mon not started');
    expect(badges[1].textContent).toBe('Wed, Thu, Fri not started');
    expect(badges[1].className).toBe('badge');
  });

  it('shows no badge for a full day', () => {
    const fixture = create([day(450)]);
    const badges = fixture.nativeElement.querySelectorAll('.week-summary-status span');
    expect(badges.length).toBe(0);
  });
});
