import { TestBed } from '@angular/core/testing';
import { workDays } from '../../wizard/other-work';
import type { TicketWorkView } from '../../wizard/ticket-work';
import { TicketWorkStep } from './ticket-work-step';

const WEEK = new Date(2026, 10, 2);

const VIEW: TicketWorkView = {
  summary: {
    total: '15h 30m',
    text: 'on 4 tickets, filling the rest of your week.',
    noEvidence: '1h',
  },
  cards: [
    {
      key: 'WEB-151',
      summary: 'Saved cards list',
      role: 'Developer',
      minutes: 795,
      total: '13h 15m',
      days: [
        { day: 'Wed', time: '1h 45m' },
        { day: 'Thu', time: '5h' },
      ],
      loggedBefore: '3h 45m',
      evidence: [
        { id: 'a', icon: 'move', time: 'Wed 09:05', label: 'Moved To Do → In Progress' },
        { id: 'b', icon: 'commit', time: 'Thu 10:40', label: 'Commit · card list skeleton' },
      ],
      moreEvidence: [{ id: 'c', icon: 'pr', time: 'Fri 11:30', label: 'Opened acme/web#212' }],
      why: 'Based on: Commit · card list skeleton Thu 10:40. Free time goes to the ticket whose evidence is nearest; striped blocks had no evidence.',
      included: true,
    },
    {
      key: 'API-90',
      summary: '',
      role: 'Reviewer',
      minutes: 0,
      total: '–',
      days: [],
      loggedBefore: null,
      evidence: [],
      moreEvidence: [],
      why: null,
      included: false,
    },
  ],
  pulls: [{ name: 'acme/infra#40', title: 'acme/infra#40 Bump node image', link: '', error: null }],
  idle: [{ key: 'WEB-160', meta: 'Address autocomplete · In Progress since 21 Oct' }],
  generalIssueKey: 'GEN-1',
};

function render(view: TicketWorkView = VIEW, loaded = true) {
  const fixture = TestBed.createComponent(TicketWorkStep);
  fixture.componentRef.setInput('view', view);
  fixture.componentRef.setInput('loaded', loaded);
  fixture.componentRef.setInput('days', workDays(WEEK, [1, 2, 3, 4, 5]));
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  return { fixture, el, step: fixture.componentInstance };
}

const text = (el: Element | null) => el?.textContent?.replace(/\s+/g, ' ').trim() ?? '';

describe('TicketWorkStep', () => {
  it('shows the summary and a card per ticket as in the mockup', () => {
    const { el } = render();
    expect(text(el.querySelector('.summary-card'))).toBe(
      '15h 30m on 4 tickets, filling the rest of your week. 1h with no evidence went to GEN-1 (striped).',
    );
    const [card] = Array.from(el.querySelectorAll('.ticket-card'));
    expect(text(card.querySelector('.ticket-card-head span'))).toBe('WEB-151 Developer');
    expect(text(card.querySelector('.row-title'))).toBe('Saved cards list');
    expect(text(card.querySelector('.ticket-hours'))).toBe('13h 15m');
    expect(Array.from(card.querySelectorAll('.day-chip')).map(text)).toEqual([
      'Wed 1h 45m',
      'Thu 5h',
      '+ 3h 45m logged before',
    ]);
    expect(card.querySelectorAll('.evidence:not(.evidence-more) li')).toHaveLength(2);
    expect(
      text(
        card.querySelector('.evidence-more')?.closest('details')?.querySelector('summary') ?? null,
      ),
    ).toBe('Show all');
    expect(text(card.querySelector('details:last-of-type summary'))).toBe('Why this estimate?');
  });

  it('emits include changes from the checkbox', () => {
    const { el, step } = render();
    const changes: unknown[] = [];
    step.includeChange.subscribe((change) => changes.push(change));
    const boxes = el.querySelectorAll<HTMLInputElement>('.ticket-card input[type="checkbox"]');
    expect(boxes[1].checked).toBe(false);
    boxes[0].click();
    expect(changes).toEqual([{ issueKey: 'WEB-151', include: false }]);
  });

  it('links a pull request with no ticket', () => {
    const { el, step } = render();
    const links: unknown[] = [];
    step.linkChange.subscribe((change) => links.push(change));
    const pullCard = el.querySelectorAll('.ticket-card')[2];
    expect(text(pullCard.querySelector('.badge-warning'))).toBe('No ticket');
    expect(text(pullCard.querySelector('.pull-hint'))).toBe('Until linked, its time goes to GEN-1');
    const input = pullCard.querySelector<HTMLInputElement>('input')!;
    expect(input.getAttribute('list')).toBeTruthy();
    expect(input.placeholder).toBe('Link to a ticket');
    input.value = 'ops-3';
    input.dispatchEvent(new Event('input'));
    expect(links).toEqual([{ name: 'acme/infra#40', issueKey: 'OPS-3' }]);
  });

  it('offers Add time for tickets in progress with no activity', () => {
    const { el, step } = render();
    const added: string[] = [];
    step.addTime.subscribe((key) => added.push(key));
    expect(text(el.querySelector(':scope > .stack > details.collapsible > summary'))).toBe(
      'In progress with no activity this week (1)',
    );
    el.querySelector<HTMLButtonElement>('[aria-label="Add time to WEB-160"]')!.click();
    expect(added).toEqual(['WEB-160']);
  });

  it('says when there is no ticket activity', () => {
    const empty: TicketWorkView = {
      summary: {
        total: '0m',
        text: 'on 0 tickets, filling the rest of your week.',
        noEvidence: null,
      },
      cards: [],
      pulls: [],
      idle: [],
      generalIssueKey: 'GEN-1',
    };
    expect(text(render(empty).el)).toContain('No ticket activity found this week.');
    expect(render(empty).el.querySelector('.summary-card')).toBeNull();
    expect(text(render(empty, false).el)).not.toContain('No ticket activity');
  });

  it('shows the work form while it is open', () => {
    const { fixture, el } = render();
    expect(el.querySelector('app-work-form')).toBeNull();
    fixture.componentRef.setInput('form', {
      id: null,
      kind: 'Training',
      date: '2026-11-03',
      from: '09:00',
      to: '09:30',
      issueKey: 'WEB-160',
      description: '',
    });
    fixture.detectChanges();
    expect(el.querySelector('app-work-form')).not.toBeNull();
  });
});
