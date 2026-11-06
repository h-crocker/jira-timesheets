import { TestBed } from '@angular/core/testing';
import { WeekSummaryComponent } from './week-summary';
import type { DayTotal } from '../../components/week-calendar/calendar-geometry';

const TARGET = 450; // 7.5 hours in minutes

function day(minutes: number, dayOffset = 0): DayTotal {
  const state =
    minutes > TARGET ? 'is-over' : minutes === TARGET ? 'is-full' : minutes > 0 ? 'is-under' : '';
  return { day: new Date(2026, 8, 28 + dayOffset), minutes, state };
}

describe('WeekSummaryComponent', () => {
  function create(days: DayTotal[]) {
    const fixture = TestBed.createComponent(WeekSummaryComponent);
    fixture.componentRef.setInput('days', days);
    fixture.componentRef.setInput('targetMinutes', TARGET);
    fixture.detectChanges();
    return fixture;
  }

  it('shows the total minutes', () => {
    const fixture = create([day(300), day(150, 1)]);
    expect(fixture.nativeElement.querySelector('strong').textContent).toBe('7h 30m');
  });

  it('shows the target minutes', () => {
    const fixture = create([day(300)]);
    expect(fixture.nativeElement.textContent).toContain('7h 30m logged');
  });

  it('shows the progress percentage', () => {
    const fixture = create([day(450)]);
    const progress = fixture.nativeElement.querySelector('.progress i');
    expect(progress.style.width).toBe('100%');
  });

  it('shows badges for days over', () => {
    const fixture = create([day(500), day(0, 1)]);
    const badges = fixture.nativeElement.querySelectorAll('.week-summary-status span');
    expect(badges.length).toBe(2);
    expect(badges[0].textContent).toContain('over by');
    expect(badges[0].className).toContain('badge-danger');
  });

  it('shows badges for days under', () => {
    const fixture = create([day(300), day(0, 1)]);
    const badges = fixture.nativeElement.querySelectorAll('.week-summary-status span');
    expect(badges.length).toBe(2);
    expect(badges[0].textContent).toContain('to go');
    expect(badges[0].className).toContain('badge-warning');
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
  });

  it('shows no badge for a full day', () => {
    const fixture = create([day(450)]);
    const badges = fixture.nativeElement.querySelectorAll('.week-summary-status span');
    expect(badges.length).toBe(0);
  });
});
