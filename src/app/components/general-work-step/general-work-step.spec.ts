import { TestBed } from '@angular/core/testing';
import { type WorkFormValue, otherWorkRows, workDays } from '../../wizard/other-work';
import { GeneralWorkStep } from './general-work-step';

const WEEK = new Date(2026, 10, 2);
const SETTINGS = {
  startTime: '09:00',
  hoursPerDay: 7.5,
  lunchMinutes: 60,
  workDays: [1, 2, 3, 4, 5],
};
const at = (day: number, h: number, m = 0) => new Date(2026, 10, day, h, m);

const ENTRIES = otherWorkRows([
  {
    id: 'w1',
    kind: 'Training',
    issueKey: 'TRAIN-3',
    start: at(4, 15).toISOString(),
    end: at(4, 16).toISOString(),
    description: 'Security training',
  },
]);

const FORM: WorkFormValue = {
  id: null,
  kind: 'Training',
  date: '2026-11-05',
  from: '16:30',
  to: '17:00',
  issueKey: 'GEN-1',
  description: '',
};

function render(options: { form?: WorkFormValue | null } = {}) {
  const fixture = TestBed.createComponent(GeneralWorkStep);
  fixture.componentRef.setInput('entries', ENTRIES);
  fixture.componentRef.setInput('days', workDays(WEEK, SETTINGS.workDays));
  fixture.componentRef.setInput('form', options.form ?? null);
  fixture.componentRef.setInput('options', [{ key: 'GEN-1', summary: 'General project work' }]);
  fixture.detectChanges();
  return { fixture, el: fixture.nativeElement as HTMLElement };
}

const text = (el: Element | null) => el?.textContent?.replace(/\s+/g, ' ').trim();
const button = (el: HTMLElement, name: string) =>
  Array.from(el.querySelectorAll('button')).find(
    (b) => (b.getAttribute('aria-label') ?? text(b)) === name,
  ) as HTMLButtonElement;

describe('GeneralWorkStep', () => {
  it('shows the other work, as in the mockup', () => {
    const { el } = render();
    expect(text(el.querySelector('h2'))).toBe('What else did you do?');
    expect(text(el.querySelector('.wizard-panel-head p'))).toBe(
      'Training, support, admin or anything else. Drag on the calendar to add a block.',
    );
    const titles = Array.from(el.querySelectorAll('.group-title')).map((t) => text(t));
    expect(titles).toEqual(['Other workAdd work']);
    expect(el.querySelectorAll('input[type=checkbox]')).toHaveLength(0);

    const entry = el.querySelector(':scope > .stack > .row')!;
    expect(text(entry.querySelector('.row-title'))).toBe('Security training');
    expect(text(entry.querySelector('.row-time'))).toBe('Wed 15:00–16:00');
    expect(text(entry.querySelector('.key'))).toBe('TRAIN-3');
    expect(button(el, 'Remove Security training')).toBeDefined();
    expect(el.querySelector('app-work-form')).toBeNull();
  });

  it('emits what you do with other work', () => {
    const { fixture, el } = render();
    const events: unknown[] = [];
    const step = fixture.componentInstance;
    step.addWork.subscribe(() => events.push(['add']));
    step.editWork.subscribe((id) => events.push(['edit', id]));
    step.removeWork.subscribe((id) => events.push(['remove', id]));

    button(el, 'Add work').click();
    button(el, 'Edit Security training, Wed 15:00–16:00').click();
    button(el, 'Remove Security training').click();
    expect(events).toEqual([['add'], ['edit', 'w1'], ['remove', 'w1']]);
  });

  it('shows the work form while it is open, passing its result on', () => {
    const { fixture, el } = render({ form: FORM });
    const submitted: WorkFormValue[] = [];
    fixture.componentInstance.workSubmitted.subscribe((v) => submitted.push(v));
    expect(el.querySelector('app-work-form form.row')).not.toBeNull();
    button(el, 'Add').click();
    expect(submitted).toEqual([FORM]);
  });
});
