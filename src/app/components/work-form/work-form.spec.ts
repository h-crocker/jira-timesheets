import { TestBed } from '@angular/core/testing';
import type { WorkFormValue } from '../../wizard/other-work';
import { WorkForm } from './work-form';

const DAYS = [
  { date: '2026-11-04', label: 'Wed 4' },
  { date: '2026-11-05', label: 'Thu 5' },
];

const INITIAL: WorkFormValue = {
  id: null,
  kind: 'Training',
  date: '2026-11-05',
  from: '16:30',
  to: '17:00',
  issueKey: 'GEN-1',
  description: '',
};

function render(initial = INITIAL) {
  const fixture = TestBed.createComponent(WorkForm);
  fixture.componentRef.setInput('days', DAYS);
  fixture.componentRef.setInput('initial', initial);
  fixture.componentRef.setInput('tickets', [{ key: 'GEN-1', summary: 'General project work' }]);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  const submitted: WorkFormValue[] = [];
  fixture.componentInstance.submitted.subscribe((v) => submitted.push(v));
  const field = <T extends HTMLElement>(label: string) => {
    const id = Array.from(el.querySelectorAll('label')).find(
      (l) => l.textContent?.trim() === label,
    )!.htmlFor;
    return el.querySelector(`#${id}`) as T;
  };
  const type = (label: string, value: string) => {
    const input = field<HTMLInputElement | HTMLSelectElement>(label);
    input.value = value;
    input.dispatchEvent(new Event(input instanceof HTMLSelectElement ? 'change' : 'input'));
    fixture.detectChanges();
  };
  const add = () => {
    (el.querySelector('button[type=submit]') as HTMLButtonElement).click();
    fixture.detectChanges();
  };
  const errors = () =>
    Array.from(el.querySelectorAll('.field-error')).map((e) => e.textContent?.trim());
  return { fixture, el, submitted, field, type, add, errors };
}

describe('WorkForm', () => {
  it('has the mockup fields, prefilled', async () => {
    const { el, field, fixture } = render();
    await fixture.whenStable();
    expect(field<HTMLSelectElement>('Kind').value).toBe('Training');
    expect(
      Array.from(field<HTMLSelectElement>('Kind').options).map((o) => o.textContent?.trim()),
    ).toEqual(['Training', 'Support', 'Admin', 'Other']);
    expect(
      Array.from(field<HTMLSelectElement>('Day').options).map((o) => o.textContent?.trim()),
    ).toEqual(['Wed 4', 'Thu 5']);
    expect(field<HTMLSelectElement>('Day').value).toBe('2026-11-05');
    const from = field<HTMLInputElement>('From');
    expect([from.type, from.step, from.value]).toEqual(['time', '900', '16:30']);
    expect(field<HTMLInputElement>('To').value).toBe('17:00');
    expect(field<HTMLInputElement>('Ticket').value).toBe('GEN-1');
    expect(field<HTMLInputElement>('Description').placeholder).toBe('What was it?');
    expect(el.querySelector('button[type=submit]')?.textContent?.trim()).toBe('Add');
    // It takes the focus, for the keyboard.
    expect(document.activeElement).toBe(field('Kind'));
  });

  it('submits what you entered', () => {
    const { submitted, type, add } = render();
    type('Kind', 'Support');
    type('Day', '2026-11-04');
    type('From', '15:00');
    type('To', '16:00');
    type('Ticket', 'ops-12');
    type('Description', 'On call');
    add();
    expect(submitted).toEqual([
      {
        id: null,
        kind: 'Support',
        date: '2026-11-04',
        from: '15:00',
        to: '16:00',
        issueKey: 'OPS-12',
        description: 'On call',
      },
    ]);
  });

  it('wants To after From and a ticket, and says so once you try', () => {
    const { submitted, type, add, errors } = render();
    type('To', '16:00');
    type('Ticket', '');
    expect(errors()).toEqual([]);
    add();
    expect(submitted).toEqual([]);
    expect(errors()).toEqual(['To must be after From.', 'Choose a ticket.']);
  });

  it('shows why it was not added until you change something', () => {
    const { fixture, add, type, errors, el } = render();
    add();
    fixture.componentRef.setInput('error', 'Overlaps Daily stand-up at 09:30–09:45');
    fixture.detectChanges();
    expect(errors()).toEqual(['Overlaps Daily stand-up at 09:30–09:45']);
    expect(el.querySelector('[role=alert]')).not.toBeNull();
    type('From', '16:45');
    expect(errors()).toEqual([]);
    add();
    expect(errors()).toEqual(['Overlaps Daily stand-up at 09:30–09:45']);
  });

  it('says Save when editing, and emits Cancel', () => {
    const { el, fixture } = render({ ...INITIAL, id: 'w1' });
    expect(el.querySelector('button[type=submit]')?.textContent?.trim()).toBe('Save');
    let cancelled = false;
    fixture.componentInstance.cancelled.subscribe(() => (cancelled = true));
    (
      Array.from(el.querySelectorAll('button')).find(
        (b) => b.textContent?.trim() === 'Cancel',
      ) as HTMLButtonElement
    ).click();
    expect(cancelled).toBe(true);
  });
});
