import { TestBed } from '@angular/core/testing';
import type { SentMessage } from '../../models/domain';
import { buildBursts, burstRows, burstStepRows } from '../../wizard/bursts';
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
const msg = (id: string, time: Date, chatId = 'c1'): SentMessage => ({
  id,
  chatId,
  at: time,
  issueKeys: [],
});

function bursts(answers = {}) {
  const all = buildBursts(
    [msg('m1', at(5, 14, 2), 'c1'), msg('m2', at(5, 14, 11), 'c2'), msg('m3', at(3, 10, 10))],
    () => false,
    [{ start: at(3, 9, 45), end: at(3, 10, 30) }],
    SETTINGS,
    WEEK,
  );
  return burstStepRows(burstRows(all, answers, 'GEN-1'), (key) => (key === '' ? 'empty' : 'valid'));
}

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

function render(
  options: { rows?: ReturnType<typeof bursts>; loaded?: boolean; form?: WorkFormValue | null } = {},
) {
  const fixture = TestBed.createComponent(GeneralWorkStep);
  fixture.componentRef.setInput('bursts', options.rows ?? bursts());
  fixture.componentRef.setInput('entries', ENTRIES);
  fixture.componentRef.setInput('loaded', options.loaded ?? true);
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
  it('shows the Teams bursts and other work, as in the mockup', () => {
    const { el } = render({ rows: bursts({ 'b-m1': { include: true, issueKey: 'GEN-1' } }) });
    expect(text(el.querySelector('h2'))).toBe('What else did you do?');
    const titles = Array.from(el.querySelectorAll('.group-title')).map((t) => text(t));
    expect(titles).toEqual(['From your Teams messages', 'Other workAdd work']);

    const rows = Array.from(el.querySelectorAll('.group-title + .stack > .row'));
    expect(rows.map((row) => text(row.querySelector('.row-title')))).toEqual([
      'Tue 10:00–10:15',
      'Thu 13:45–14:30',
    ]);
    const [taken, thursday] = rows;
    const takenBox = taken.querySelector('input[type=checkbox]') as HTMLInputElement;
    expect(taken.classList).toContain('is-off');
    expect(takenBox.disabled).toBe(true);
    expect(takenBox.checked).toBe(false);
    expect(text(taken.querySelector('.row-meta'))).toBe(
      '1 message in 1 chat · overlaps logged work',
    );
    expect(taken.querySelector('.row-controls')).toBeNull();

    const box = thursday.querySelector('input[type=checkbox]') as HTMLInputElement;
    expect(box.getAttribute('aria-label')).toBe('Log Thursday chat, 13:45–14:30');
    expect(box.checked).toBe(true);
    expect(text(thursday.querySelector('.row-meta'))).toBe(
      '2 messages in 2 chats, no ticket mentioned',
    );
    expect((thursday.querySelector('.row-controls input') as HTMLInputElement).value).toBe('GEN-1');

    const entry = el.querySelector(':scope > .stack > .row')!;
    expect(text(entry.querySelector('.row-title'))).toBe('Security training');
    expect(text(entry.querySelector('.row-time'))).toBe('Wed 15:00–16:00');
    expect(text(entry.querySelector('.key'))).toBe('TRAIN-3');
    expect(button(el, 'Remove Security training')).toBeDefined();
    expect(el.querySelector('app-work-form')).toBeNull();
  });

  it('says when no Teams messages are without a ticket, once Teams has been read', () => {
    expect(render({ rows: [], loaded: false }).el.textContent).not.toContain(
      'No Teams messages without a ticket this week.',
    );
    expect(render({ rows: [], loaded: true }).el.textContent).toContain(
      'No Teams messages without a ticket this week.',
    );
  });

  it('shows the ticket error of a ticked burst', () => {
    const { el } = render({ rows: bursts({ 'b-m1': { include: true, issueKey: '' } }) });
    expect(text(el.querySelector('.field-error'))).toBe('Choose a ticket, or untick the chat.');
  });

  it('emits your answers and what you do with other work', () => {
    const { fixture, el } = render();
    const events: unknown[] = [];
    const step = fixture.componentInstance;
    step.includeChange.subscribe((c) => events.push(['include', c]));
    step.addWork.subscribe(() => events.push(['add']));
    step.editWork.subscribe((id) => events.push(['edit', id]));
    step.removeWork.subscribe((id) => events.push(['remove', id]));

    (el.querySelector('input[aria-label="Log Thursday chat, 13:45–14:30"]') as HTMLElement).click();
    button(el, 'Add work').click();
    button(el, 'Edit Security training, Wed 15:00–16:00').click();
    button(el, 'Remove Security training').click();
    expect(events).toEqual([
      ['include', { id: 'b-m1', include: true }],
      ['add'],
      ['edit', 'w1'],
      ['remove', 'w1'],
    ]);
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
