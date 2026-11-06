import { TestBed } from '@angular/core/testing';
import type { CalendarEventInfo, MeetingMapping } from '../../models/domain';
import { buildMeetingRows, meetingStep, ticketState } from '../../wizard/meetings';
import { MeetingsStep } from './meetings-step';

const WEEK = new Date(2026, 10, 2);
const SETTINGS = {
  startTime: '09:00',
  hoursPerDay: 7.5,
  lunchMinutes: 60,
  workDays: [1, 2, 3, 4, 5],
};
const at = (day: number, h: number, m = 0) => new Date(2026, 10, day, h, m);

function event(
  id: string,
  subject: string,
  start: Date,
  end: Date,
  extra: Partial<CalendarEventInfo> = {},
): CalendarEventInfo {
  return {
    id,
    subject,
    start,
    end,
    isAllDay: false,
    isCancelled: false,
    showAs: 'busy',
    response: 'accepted',
    organizerName: 'Sam Example',
    ...extra,
  };
}

const EVENTS = [
  event('planning', 'Sprint planning', at(4, 14), at(4, 15), { seriesId: 's-planning' }),
  event('lunch', 'Lunch and learn', at(4, 12, 45), at(4, 13, 45), {
    response: 'tentativelyAccepted',
  }),
  event('review', 'Design review', at(5, 11), at(5, 11, 30), { response: 'organizer' }),
  event('one', '1:1 with Sam', at(5, 16), at(5, 16, 30)),
  event('town', 'Town hall', at(5, 15), at(5, 16), { response: 'declined' }),
];

const MAPPINGS: MeetingMapping[] = [
  {
    id: 'series:s-planning',
    seriesId: 's-planning',
    subject: 'Sprint planning',
    issueKey: 'OPS-12',
    updatedAt: '',
  },
];

function view(draft = {}, alreadyLogged = new Set<string>()) {
  const known = new Map<string, string | null>([
    ['OPS-12', 'Team ceremonies'],
    ['WEB-151', 'Saved cards list'],
  ]);
  const rows = buildMeetingRows(EVENTS, draft, MAPPINGS, SETTINGS, WEEK);
  return meetingStep(rows, alreadyLogged, (key) => ticketState(key, known, true));
}

function render(v = view(), loaded = true) {
  const fixture = TestBed.createComponent(MeetingsStep);
  fixture.componentRef.setInput('view', v);
  fixture.componentRef.setInput('loaded', loaded);
  fixture.componentRef.setInput('options', [{ key: 'OPS-12', summary: 'Team ceremonies' }]);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  return { fixture, el };
}

const text = (el: Element | null) => el?.textContent?.replace(/\s+/g, ' ').trim();

describe('MeetingsStep', () => {
  it('shows the meetings by day, as in the mockup', () => {
    const { el } = render(
      view({ review: { attended: true, issueKey: 'WEB-151', remember: true } }),
    );
    expect(text(el.querySelector('h2'))).toBe('Which meetings did you go to?');
    const titles = Array.from(el.querySelectorAll('.group-title'));
    expect(
      titles.map((t) => [text(t.firstChild as Element), text(t.querySelector('span'))]),
    ).toEqual([
      ['Wednesday 4', '2 meetings'],
      ['Thursday 5', '2 meetings'],
    ]);

    const rows = Array.from(el.querySelectorAll('.group-title + .stack > .row'));
    expect(rows.map((row) => text(row.querySelector('.row-title')))).toEqual([
      'Lunch and learn',
      'Sprint planning',
      'Design review',
      '1:1 with Sam',
    ]);
    const [lunch, planning, review, one] = rows;

    expect(lunch.classList).toContain('is-off');
    expect(text(lunch.querySelector('.row-meta'))).toBe('12:45–13:45 Tentative · during lunch');
    expect(lunch.querySelector('.row-controls')).toBeNull();

    const box = planning.querySelector('input[type=checkbox]') as HTMLInputElement;
    expect(box.getAttribute('aria-label')).toBe('Attended Sprint planning');
    expect(box.checked).toBe(true);
    expect(planning.querySelector('.row-meta .icon')).not.toBeNull();
    expect(text(planning.querySelector('.row-time'))).toBe('14:00–15:00');
    expect(text(planning.querySelector('.badge-success'))).toBe('Remembered');
    expect((planning.querySelector('.row-controls input') as HTMLInputElement).value).toBe(
      'OPS-12',
    );

    expect(text(review.querySelector('.row-meta'))).toBe('11:00–11:30 Organiser');
    expect(review.querySelector('.badge')).toBeNull();
    const remember = review.querySelector('label.check.remember input') as HTMLInputElement;
    expect(remember.checked).toBe(true);
    expect(review.querySelector('.field-error')).toBeNull();

    expect(text(one.querySelector('.field-error'))).toBe('Choose a ticket, or untick the meeting.');
    expect(one.querySelector('.input')?.classList).toContain('is-invalid');
  });

  it('folds declined and cancelled meetings away', () => {
    const { el } = render();
    const details = el.querySelector('details.collapsible') as HTMLDetailsElement;
    expect(details.open).toBe(false);
    expect(text(details.querySelector('summary'))).toBe('Declined (1) and cancelled (0)');
    expect(text(details.querySelector('.row-title'))).toBe('Town hall');
    expect(text(details.querySelector('.row-meta'))).toBe('Thu 15:00–16:00Declined');
  });

  it('unticks and disables a meeting already logged', () => {
    const { el } = render(view({}, new Set(['planning'])));
    const row = Array.from(el.querySelectorAll('.row')).find(
      (r) => text(r.querySelector('.row-title')) === 'Sprint planning',
    )!;
    const box = row.querySelector('input[type=checkbox]') as HTMLInputElement;
    expect(box.checked).toBe(false);
    expect(box.disabled).toBe(true);
    expect(row.classList).toContain('is-off');
    expect(text(row.querySelector('.row-meta'))).toContain('Already logged');
  });

  it('emits your answers', () => {
    const { fixture, el } = render();
    const attended: unknown[] = [];
    const tickets: unknown[] = [];
    const remembers: unknown[] = [];
    fixture.componentInstance.attendedChange.subscribe((c) => attended.push(c));
    fixture.componentInstance.ticketChange.subscribe((c) => tickets.push(c));
    fixture.componentInstance.rememberChange.subscribe((c) => remembers.push(c));

    const lunch = el.querySelector(
      'input[aria-label="Attended Lunch and learn"]',
    ) as HTMLInputElement;
    lunch.click();
    expect(attended).toEqual([{ id: 'lunch', attended: true }]);

    // The ticked rows' ticket inputs: Sprint planning, Design review, 1:1 with Sam.
    const ticket = el.querySelectorAll<HTMLInputElement>('.row-controls input.input')[2];
    ticket.value = 'web-151 ';
    ticket.dispatchEvent(new Event('input'));
    expect(tickets).toEqual([{ id: 'one', issueKey: 'WEB-151' }]);

    const remember = el.querySelector(
      'input[aria-label="Remember the ticket for Design review"]',
    ) as HTMLInputElement;
    remember.click();
    expect(remembers).toEqual([{ id: 'review', remember: false }]);
  });

  it('says when there are no meetings, once Outlook has been read', () => {
    const empty = { days: [], declined: [], declinedCount: 0, cancelledCount: 0, missing: 0 };
    expect(render(empty, false).el.textContent).not.toContain('No meetings found this week.');
    expect(render(empty, true).el.textContent).toContain('No meetings found this week.');
  });
});
