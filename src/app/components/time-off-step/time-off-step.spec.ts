import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { TestBed } from '@angular/core/testing';
import { TimeOffStep, type TimeOffDay } from './time-off-step';

const DAYS: TimeOffDay[] = [
  { date: '2026-11-02', label: 'Mon 2', name: 'Monday', choice: 'working', outOfOffice: null },
  {
    date: '2026-11-06',
    label: 'Fri 6',
    name: 'Friday',
    choice: 'afternoon',
    outOfOffice: 'Out of office in Outlook from 13:00',
  },
];

describe('TimeOffStep', () => {
  function render(leaveIssueKey = 'LEAVE-1', days = DAYS) {
    const fixture = TestBed.createComponent(TimeOffStep);
    fixture.componentRef.setInput('days', days);
    fixture.componentRef.setInput('leaveIssueKey', leaveIssueKey);
    fixture.componentRef.setInput('leaveComment', 'Sick leave');
    fixture.detectChanges();
    return fixture;
  }

  it('shows a row per day with the choice pressed and the out-of-office badge', () => {
    const el: HTMLElement = render().nativeElement;
    expect(el.querySelector('h2')?.textContent).toBe('Any time off this week?');
    expect(el.querySelector('.wizard-panel-head .key')?.textContent).toBe('LEAVE-1');
    const friday = el.querySelector('[aria-label="Friday"]')!;
    expect(friday.querySelector('[aria-pressed="true"]')?.textContent?.trim()).toBe(
      'Afternoon off',
    );
    expect(el.querySelectorAll('.badge')).toHaveLength(1);
    expect(el.querySelector('.badge')?.textContent).toContain(
      'Out of office in Outlook from 13:00',
    );
    expect((el.querySelector('#leave-kind') as HTMLSelectElement).value).toBe('Sick leave');
  });

  it('emits the day and choice, and the leave comment', () => {
    const fixture = render();
    const choice = vi.fn();
    const comment = vi.fn();
    fixture.componentInstance.choiceChange.subscribe(choice);
    fixture.componentInstance.leaveCommentChange.subscribe(comment);
    const el: HTMLElement = fixture.nativeElement;

    const monday = el.querySelector('[aria-label="Monday"]')!;
    (Array.from(monday.querySelectorAll('button')).at(-1) as HTMLButtonElement).click();
    expect(choice).toHaveBeenCalledWith({ date: '2026-11-02', choice: 'day' });

    const select = el.querySelector('#leave-kind') as HTMLSelectElement;
    select.value = 'Other leave';
    select.dispatchEvent(new Event('change'));
    expect(comment).toHaveBeenCalledWith('Other leave');
  });

  describe('with no leave ticket (D20)', () => {
    const working = DAYS.map((day): TimeOffDay => ({ ...day, choice: 'working' }));

    it('warns when any day is not Working, and asks to open settings', () => {
      const fixture = render('');
      const open = vi.fn();
      fixture.componentInstance.openSettings.subscribe(open);
      const el: HTMLElement = fixture.nativeElement;
      const banner = el.querySelector('.banner.banner-warning')!;
      expect(banner.textContent).toContain('Set a leave ticket in settings to save leave');
      const button = banner.querySelector('button') as HTMLButtonElement;
      expect(button.textContent?.trim()).toBe('Open settings');
      button.click();
      expect(open).toHaveBeenCalledOnce();
    });

    it('keeps the neutral text and no warning when every day is Working', () => {
      const el: HTMLElement = render('', working).nativeElement;
      expect(el.querySelector('.banner')).toBeNull();
      expect(el.querySelector('.wizard-panel-head p')?.textContent).toContain(
        'Leave goes to the leave ticket',
      );
    });

    it('does not warn when there is a ticket', () => {
      expect(render('LEAVE-1').nativeElement.querySelector('.banner')).toBeNull();
    });
  });

  it('has no dependency injection', () => {
    const source = readFileSync(join(__dirname, 'time-off-step.ts'), 'utf8');
    expect(source).not.toMatch(/\binject\s*\(|constructor\s*\(|@Inject|services\//);
  });
});
