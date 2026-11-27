import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { ScheduledMeeting } from '../../models/domain';
import type { MeetingPlace } from '../../services/meeting-schedule';
import { MeetingForm, toQuarterHour } from './meeting-form';

const PLANNING: ScheduledMeeting = {
  id: 'planning',
  title: 'Sprint planning',
  issueKey: 'OPS-12',
  start: '14:00',
  end: '15:00',
  repeat: { kind: 'weekly', every: 2, days: [3] },
  startsOn: '2026-10-21',
  endsOn: '',
};

@Component({
  imports: [MeetingForm],
  template: `
    <app-meeting-form
      [meeting]="meeting()"
      [place]="place()"
      [weekStart]="weekStart()"
      [today]="today"
      [tickets]="tickets"
      (saved)="saved.push($event)"
      (deleteRequested)="deleted.push($event)"
      (cancelled)="cancelled = cancelled + 1"
    />
  `,
})
class Host {
  readonly meeting = signal<ScheduledMeeting | null>(null);
  readonly place = signal<MeetingPlace>('schedule');
  readonly weekStart = signal<Date | null>(null);
  // Thursday 5 Nov 2026.
  today = new Date(2026, 10, 5, 10);
  tickets = [{ key: 'OPS-12', summary: 'Team ceremonies' }];
  saved: ScheduledMeeting[] = [];
  deleted: string[] = [];
  cancelled = 0;
}

function create(setup: (host: Host) => void = () => undefined) {
  const fixture = TestBed.createComponent(Host);
  setup(fixture.componentInstance);
  fixture.detectChanges();
  const root = fixture.nativeElement as HTMLElement;
  const host = fixture.componentInstance;
  const byLabel = <T extends HTMLElement>(text: string): T => {
    const label = [...root.querySelectorAll('label')].find((l) => l.textContent?.trim() === text);
    if (label === undefined) throw new Error(`No field ${text}`);
    return root.querySelector(`#${label.htmlFor}`) as T;
  };
  const set = (text: string, value: string, event = 'input') => {
    const field = byLabel<HTMLInputElement | HTMLSelectElement>(text);
    field.value = value;
    field.dispatchEvent(new Event(event));
    fixture.detectChanges();
  };
  const labels = () =>
    [...root.querySelectorAll('.meeting-form label, .meeting-form .field-label')].map((l) =>
      l.textContent?.trim().replace(/\s+/g, ' '),
    );
  const primary = () => root.querySelector('.dialog-footer .btn-primary') as HTMLButtonElement;
  const summary = () => root.querySelector('.form-summary')?.textContent?.trim();
  return { fixture, root, host, byLabel, set, labels, primary, summary };
}

describe('MeetingForm', () => {
  it('starts a new meeting on the Schedule page as weekly, without "Doesn\'t repeat"', () => {
    const { root, byLabel, primary, labels } = create();
    expect(byLabel<HTMLInputElement>('From').value).toBe('09:00');
    expect(byLabel<HTMLInputElement>('To').value).toBe('09:30');
    expect(byLabel<HTMLInputElement>('Starts on').value).toBe('2026-11-05');
    const repeat = byLabel<HTMLSelectElement>('Repeats');
    expect(repeat.value).toBe('weekly');
    expect([...repeat.options].map((o) => o.textContent?.trim())).toEqual([
      'Every working day',
      'Weekly',
      'Every 2 weeks',
      'Every 4 weeks',
      'Monthly',
    ]);
    expect(labels()).toEqual([
      'Title',
      'Ticket',
      'From',
      'To',
      'Repeats',
      'On',
      'Starts on',
      'Ends on',
    ]);
    const pressed = [...root.querySelectorAll('.segmented button[aria-pressed="true"]')];
    expect(pressed.map((b) => b.textContent?.trim())).toEqual(['Thu']);
    expect(primary().textContent?.trim()).toBe('Add meeting');
    expect(root.querySelector('.btn-danger')).toBeNull();
    expect(root.querySelector('.meeting-form > .field-hint')).toBeNull();
  });

  it('shows only the fields each Repeats choice needs', () => {
    const { set, labels, root } = create((host) => {
      host.place.set('step');
      host.weekStart.set(new Date(2026, 10, 2));
    });
    expect(labels()).toEqual(['Title', 'Ticket', 'From', 'To', 'Repeats', 'Date']);
    expect(root.querySelector<HTMLInputElement>('input[type="date"]')?.min).toBe('2026-11-02');
    expect(root.querySelector<HTMLInputElement>('input[type="date"]')?.max).toBe('2026-11-08');
    set('Repeats', 'daily', 'change');
    expect(labels()).toEqual(['Title', 'Ticket', 'From', 'To', 'Repeats', 'Starts on', 'Ends on']);
    set('Repeats', 'every2', 'change');
    expect(labels()).toContain('On');
    set('Repeats', 'monthly', 'change');
    expect(root.querySelector('fieldset.monthly-choice legend')?.textContent).toBe('On');
    expect(root.querySelector('.segmented')).toBeNull();
    const choices = [...root.querySelectorAll('.monthly-choice select')].map((s) =>
      (s as HTMLSelectElement).selectedOptions[0].textContent?.trim(),
    );
    // Thursday 5 Nov: the 1st Thursday, day 5.
    expect(choices).toEqual(['1st', 'Thursday', '5']);
  });

  it('keeps hidden values when switching Repeats back', () => {
    const { fixture, root, set, summary } = create();
    const tuesday = [...root.querySelectorAll<HTMLButtonElement>('.segmented button')][1];
    tuesday.click();
    fixture.detectChanges();
    set('Repeats', 'monthly', 'change');
    const day = root.querySelector<HTMLSelectElement>('[aria-label="Day of the month"]')!;
    day.value = '15';
    day.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(summary()).toBe('15th monthly · next on Mon 16 Nov');

    set('Repeats', 'weekly', 'change');
    const pressed = [...root.querySelectorAll('.segmented button[aria-pressed="true"]')];
    expect(pressed.map((b) => b.textContent?.trim())).toEqual(['Tue', 'Thu']);
    set('Repeats', 'monthly', 'change');
    expect(root.querySelector<HTMLSelectElement>('[aria-label="Day of the month"]')!.value).toBe(
      '15',
    );
    expect(root.querySelector<HTMLInputElement>('input[type="radio"][value="date"]')!.checked).toBe(
      true,
    );
  });

  it('keeps Save disabled, with an error, until the meeting is valid', () => {
    const { fixture, root, host, byLabel, set, primary } = create();
    expect(primary().disabled).toBe(true);
    // No errors before a field is touched.
    expect(root.querySelector('.field-error')).toBeNull();

    byLabel('Title').dispatchEvent(new Event('blur'));
    fixture.detectChanges();
    expect(root.querySelector('.field-error')?.textContent).toBe('Give the meeting a title.');
    set('Title', '  Sprint planning ');
    expect(root.querySelector('.field-error')).toBeNull();
    expect(primary().disabled).toBe(true);

    set('Ticket', 'ops-12');
    expect(primary().disabled).toBe(false);
    set('To', '08:50', 'change');
    expect(byLabel<HTMLInputElement>('To').value).toBe('08:50');
    byLabel('To').dispatchEvent(new Event('blur'));
    fixture.detectChanges();
    expect(byLabel<HTMLInputElement>('To').value).toBe('08:45');
    expect(primary().disabled).toBe(true);
    expect(root.querySelector('.field-error')?.textContent).toBe('To must be after From.');
    set('To', '10:00', 'change');

    set('Ends on', '2026-11-01', 'change');
    byLabel('Ends on').dispatchEvent(new Event('blur'));
    fixture.detectChanges();
    expect(root.querySelector('.field-error')?.textContent).toBe(
      "Ends on can't be before Starts on.",
    );
    set('Ends on', '', 'change');

    const thursday = [...root.querySelectorAll<HTMLButtonElement>('.segmented button')][3];
    thursday.click();
    fixture.detectChanges();
    expect(root.querySelector('.field-error')?.textContent).toBe('Choose at least one day.');
    thursday.click();
    fixture.detectChanges();

    expect(primary().disabled).toBe(false);
    primary().click();
    fixture.detectChanges();
    expect(host.saved).toEqual([
      {
        id: '',
        title: 'Sprint planning',
        issueKey: 'OPS-12',
        start: '09:00',
        end: '10:00',
        repeat: { kind: 'weekly', every: 1, days: [4] },
        startsOn: '2026-11-05',
        endsOn: '',
      },
    ]);
  });

  it('saves with Enter in the title', () => {
    const { fixture, host, byLabel, set } = create((h) => h.meeting.set(PLANNING));
    set('Title', 'Planning');
    byLabel('Title').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    fixture.detectChanges();
    expect(host.saved).toEqual([{ ...PLANNING, title: 'Planning' }]);
  });

  it('edits a meeting: its values, the summary, Save and Delete', () => {
    const { root, host, primary, summary, byLabel } = create((h) => h.meeting.set(PLANNING));
    expect(byLabel<HTMLInputElement>('Title').value).toBe('Sprint planning');
    expect(byLabel<HTMLSelectElement>('Repeats').value).toBe('every2');
    expect(summary()).toBe('Every 2 weeks on Wednesday · next on Wed 18 Nov');
    expect(root.querySelector('.field-hint')?.textContent).toBe('Team ceremonies');
    expect(primary().textContent?.trim()).toBe('Save');
    (root.querySelector('.btn-danger.dialog-footer-start') as HTMLButtonElement).click();
    expect(host.deleted).toEqual(['planning']);
    (
      root.querySelector('.dialog-footer .btn:not(.btn-primary):not(.btn-danger)') as HTMLElement
    ).click();
    expect(host.cancelled).toBe(1);
  });

  it('in step 2 notes that changes to a recurring meeting apply to every week', () => {
    const { root } = create((h) => {
      h.place.set('step');
      h.weekStart.set(new Date(2026, 10, 2));
      h.meeting.set(PLANNING);
    });
    expect(root.querySelector('.meeting-form > .field-hint')?.textContent?.trim()).toBe(
      'Changes apply to every week. To skip it this week, untick it instead.',
    );
  });

  it("in step 2 a one-off's date must be in the week", () => {
    const { fixture, root, set, summary, primary, byLabel } = create((h) => {
      h.place.set('step');
      h.weekStart.set(new Date(2026, 10, 2));
    });
    set('Title', 'Design review');
    set('Ticket', 'WEB-151');
    expect(summary()).toBe('This week only · Thu 5 Nov');
    set('Date', '2026-11-10', 'change');
    byLabel('Date').dispatchEvent(new Event('blur'));
    fixture.detectChanges();
    expect(root.querySelector('.field-error')?.textContent).toBe('Choose a day in this week.');
    expect(primary().disabled).toBe(true);
  });

  it('offers no "Doesn\'t repeat" when editing a recurring meeting in step 2 (D29)', () => {
    const { byLabel } = create((h) => {
      h.place.set('step');
      h.weekStart.set(new Date(2026, 10, 2));
      h.meeting.set(PLANNING);
    });
    expect([...byLabel<HTMLSelectElement>('Repeats').options].map((o) => o.value)).toEqual([
      'daily',
      'weekly',
      'every2',
      'every4',
      'monthly',
    ]);
  });

  it('still offers every choice when editing a one-off in step 2', () => {
    const { byLabel } = create((h) => {
      h.place.set('step');
      h.weekStart.set(new Date(2026, 10, 2));
      h.meeting.set({ ...PLANNING, repeat: { kind: 'none' }, startsOn: '2026-11-04' });
    });
    const repeat = byLabel<HTMLSelectElement>('Repeats');
    expect(repeat.value).toBe('none');
    expect([...repeat.options].map((o) => o.value)).toEqual([
      'none',
      'daily',
      'weekly',
      'every2',
      'every4',
      'monthly',
    ]);
  });

  it('rounds From and To to the quarter hour when leaving the field, not while typing', () => {
    const { fixture, host, byLabel, set, primary } = create((h) => h.meeting.set(PLANNING));
    set('From', '13:52', 'change');
    expect(byLabel<HTMLInputElement>('From').value).toBe('13:52');
    byLabel('From').dispatchEvent(new Event('blur'));
    fixture.detectChanges();
    expect(byLabel<HTMLInputElement>('From').value).toBe('13:45');

    // Saved without leaving the field, it is still on a quarter hour (D14).
    set('To', '15:08', 'change');
    expect(byLabel<HTMLInputElement>('To').value).toBe('15:08');
    primary().click();
    fixture.detectChanges();
    expect(host.saved).toEqual([{ ...PLANNING, start: '13:45', end: '15:15' }]);
  });

  it('keeps On and the monthly choices on the weekday of Starts on until you change them', () => {
    const { fixture, root, set } = create();
    const pressed = () =>
      [...root.querySelectorAll('.segmented button[aria-pressed="true"]')].map((b) =>
        b.textContent?.trim(),
      );
    const choices = () =>
      [...root.querySelectorAll('.monthly-choice select')].map((s) =>
        (s as HTMLSelectElement).selectedOptions[0].textContent?.trim(),
      );
    const pick = (label: string, value: string) => {
      const select = root.querySelector<HTMLSelectElement>(`[aria-label="${label}"]`)!;
      select.value = value;
      select.dispatchEvent(new Event('change'));
      fixture.detectChanges();
    };

    // Tuesday 10 Nov: the 2nd Tuesday, day 10.
    set('Starts on', '2026-11-10', 'change');
    expect(pressed()).toEqual(['Tue']);
    set('Repeats', 'monthly', 'change');
    expect(choices()).toEqual(['2nd', 'Tuesday', '10']);

    pick('Day of the month', '15');
    set('Starts on', '2026-11-18', 'change');
    expect(choices()).toEqual(['3rd', 'Wednesday', '15']);
    pick('Which one in the month', '1');
    set('Starts on', '2026-11-27', 'change');
    expect(choices()).toEqual(['1st', 'Wednesday', '15']);

    set('Repeats', 'weekly', 'change');
    expect(pressed()).toEqual(['Fri']);
    const monday = [...root.querySelectorAll<HTMLButtonElement>('.segmented button')][0];
    monday.click();
    fixture.detectChanges();
    set('Starts on', '2026-11-19', 'change');
    expect(pressed()).toEqual(['Mon', 'Fri']);
  });

  it("in step 2 a new meeting's defaults follow its Date", () => {
    const { root, set } = create((h) => {
      h.place.set('step');
      h.weekStart.set(new Date(2026, 10, 2));
    });
    set('Date', '2026-11-03', 'change');
    set('Repeats', 'weekly', 'change');
    const pressed = [...root.querySelectorAll('.segmented button[aria-pressed="true"]')];
    expect(pressed.map((b) => b.textContent?.trim())).toEqual(['Tue']);
  });

  it("keeps an existing meeting's days when its Starts on changes, but not the defaults", () => {
    const { root, set } = create((h) => h.meeting.set(PLANNING));
    set('Starts on', '2026-11-05', 'change');
    const pressed = [...root.querySelectorAll('.segmented button[aria-pressed="true"]')];
    expect(pressed.map((b) => b.textContent?.trim())).toEqual(['Wed']);
    set('Repeats', 'monthly', 'change');
    const choices = [...root.querySelectorAll('.monthly-choice select')].map((s) =>
      (s as HTMLSelectElement).selectedOptions[0].textContent?.trim(),
    );
    expect(choices).toEqual(['1st', 'Thursday', '5']);
  });

  it('says when a meeting has no occurrence in the next year', () => {
    const { summary } = create((h) =>
      h.meeting.set({ ...PLANNING, startsOn: '2028-01-05', endsOn: '' }),
    );
    expect(summary()).toBe('Not in the next year');
  });
});

describe('toQuarterHour', () => {
  it('rounds to the nearest quarter hour', () => {
    expect(toQuarterHour('09:07')).toBe('09:00');
    expect(toQuarterHour('09:08')).toBe('09:15');
    expect(toQuarterHour('23:59')).toBe('23:45');
    expect(toQuarterHour('')).toBe('');
  });
});
