import { TestBed } from '@angular/core/testing';
import type { ScheduledMeeting } from '../../models/domain';
import { buildMeetingDays, type MeetingDay } from '../../wizard/meetings';
import { freshDraft } from '../../wizard/wizard-draft';
import { MeetingsStep } from './meetings-step';

const WEEK = new Date(2026, 10, 2);
const SETTINGS = {
  startTime: '09:00',
  hoursPerDay: 7.5,
  lunchMinutes: 60,
  workDays: [1, 2, 3, 4, 5],
};
const at = (day: number, h: number, m = 0) => new Date(2026, 10, day, h, m);

function meeting(
  id: string,
  title: string,
  start: string,
  end: string,
  repeat: ScheduledMeeting['repeat'],
  extra: Partial<ScheduledMeeting> = {},
): ScheduledMeeting {
  return {
    id,
    title,
    issueKey: 'OPS-12',
    start,
    end,
    repeat,
    startsOn: '2026-10-21',
    endsOn: '',
    ...extra,
  };
}

const MEETINGS = [
  meeting('planning', 'Sprint planning', '14:00', '15:00', { kind: 'weekly', every: 2, days: [3] }),
  meeting(
    'learn',
    'Lunch & learn',
    '12:45',
    '13:45',
    { kind: 'monthly-nth', nth: 1, weekday: 3 },
    {
      issueKey: 'TRAIN-3',
    },
  ),
  meeting(
    'sam',
    '1:1 with Sam',
    '16:00',
    '16:30',
    { kind: 'weekly', every: 1, days: [4] },
    {
      issueKey: 'GEN-1',
    },
  ),
];
const REVIEW = meeting(
  'review',
  'Design review: checkout',
  '11:00',
  '11:30',
  { kind: 'none' },
  {
    startsOn: '2026-11-05',
    issueKey: 'NOPE-9',
  },
);

function days(draft = {}, taken: { start: Date; end: Date }[] = []): MeetingDay[] {
  return buildMeetingDays(
    MEETINGS,
    { ...freshDraft('2026-11-02'), oneOffMeetings: [REVIEW], ...draft },
    SETTINGS,
    WEEK,
    taken,
  );
}

function render(d: MeetingDay[] = days(), errors: Record<string, string> = {}) {
  const fixture = TestBed.createComponent(MeetingsStep);
  fixture.componentRef.setInput('days', d);
  fixture.componentRef.setInput('ticketErrors', errors);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  return { fixture, el, component: fixture.componentInstance };
}

const text = (el: Element | null) => el?.textContent?.replace(/\s+/g, ' ').trim();

describe('MeetingsStep', () => {
  it('lists the meetings by day, with counts, times, keys and summaries', () => {
    const { el } = render();
    const titles = [...el.querySelectorAll('.group-title')];
    expect(titles.map((t) => text(t.firstChild as Element))).toEqual(['Wednesday 4', 'Thursday 5']);
    expect(titles.map((t) => text(t.querySelector('span')))).toEqual(['2 meetings', '2 meetings']);
    const rows = [...el.querySelectorAll('.meeting-item')];
    expect(rows.map((row) => text(row.querySelector('.row-title')))).toEqual([
      'Lunch & learn',
      'Sprint planning',
      'Design review: checkout',
      '1:1 with Sam',
    ]);
    const meta = (row: Element) =>
      [...row.querySelectorAll('.row-meta > span')].map((span) => text(span));
    expect(meta(rows[0])).toEqual([
      '12:45–13:45',
      'TRAIN-3',
      '1st Wednesday monthly',
      'during lunch',
    ]);
    expect(meta(rows[2])).toEqual(['11:00–11:30', 'NOPE-9', 'This week only']);
    const box = rows[1].querySelector('input') as HTMLInputElement;
    expect(box.checked).toBe(true);
    expect(box.getAttribute('aria-label')).toBe('Went to Sprint planning, Wed 14:00–15:00');
    expect(rows[1].querySelector('button')?.getAttribute('aria-label')).toBe(
      'Edit Sprint planning',
    );
  });

  it('shows unticked meetings off, and ones already logged off and disabled', () => {
    const { el } = render(
      days({ untickedMeetings: ['learn:2026-11-04'] }, [{ start: at(5, 16), end: at(5, 17) }]),
    );
    const rows = [...el.querySelectorAll('.meeting-item')];
    const learn = rows[0];
    expect(learn.classList.contains('is-off')).toBe(true);
    expect((learn.querySelector('input') as HTMLInputElement).checked).toBe(false);
    expect((learn.querySelector('input') as HTMLInputElement).disabled).toBe(false);
    const sam = rows[3];
    expect(sam.classList.contains('is-off')).toBe(true);
    expect((sam.querySelector('input') as HTMLInputElement).checked).toBe(false);
    expect((sam.querySelector('input') as HTMLInputElement).disabled).toBe(true);
    expect(text(sam.querySelector('.row-title .badge'))).toBe('Already logged');
  });

  it('shows a ticket error under ticked meetings only', () => {
    const { el } = render(days({ untickedMeetings: [] }), { 'NOPE-9': 'No such ticket in Jira' });
    expect([...el.querySelectorAll('.field-error')].map(text)).toEqual(['No such ticket in Jira']);
    const { el: off } = render(days({ untickedMeetings: ['review:2026-11-05'] }), {
      'NOPE-9': 'No such ticket in Jira',
    });
    expect(off.querySelector('.field-error')).toBeNull();
  });

  it('says when there are no meetings, still offering Add meeting and the Schedule', () => {
    const { el } = render([]);
    expect(text(el.querySelector('p.muted'))).toBe('No meetings in your schedule this week.');
    expect(text(el.querySelector('.meeting-foot'))).toBe(
      'Add meeting Recurring meetings are kept in your Schedule.',
    );
  });

  it('emits ticks, Edit, Add meeting and the Schedule link', () => {
    const { el, component } = render();
    const ticks: unknown[] = [];
    const edits: string[] = [];
    let added = 0;
    let scheduled = 0;
    component.attendedChange.subscribe((change) => ticks.push(change));
    component.edit.subscribe((id) => edits.push(id));
    component.add.subscribe(() => added++);
    component.openSchedule.subscribe(() => scheduled++);

    const box = el.querySelectorAll<HTMLInputElement>('.meeting-item input')[1];
    box.checked = false;
    box.dispatchEvent(new Event('change'));
    el.querySelectorAll<HTMLButtonElement>('.meeting-actions button')[2].click();
    el.querySelector<HTMLButtonElement>('.meeting-foot button')!.click();
    const link = el.querySelector<HTMLAnchorElement>('.meeting-foot a')!;
    const click = new MouseEvent('click', { cancelable: true });
    link.dispatchEvent(click);

    expect(ticks).toEqual([{ occurrenceId: 'planning:2026-11-04', attended: false }]);
    expect(edits).toEqual(['review']);
    expect(added).toBe(1);
    expect(scheduled).toBe(1);
    expect(click.defaultPrevented).toBe(true);
  });
});
