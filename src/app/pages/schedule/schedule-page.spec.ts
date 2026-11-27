import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import type { ScheduledMeeting } from '../../models/domain';
import { SettingsService } from '../../services/settings.service';
import { SchedulePage } from './schedule-page';

// jsdom has no <dialog> methods.
if (typeof HTMLDialogElement.prototype.showModal !== 'function') {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
}
if (typeof HTMLDialogElement.prototype.close !== 'function') {
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
    this.dispatchEvent(new Event('close'));
  };
}

@Component({ template: '' })
class Home {}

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
    startsOn: '2026-01-05',
    endsOn: '',
    ...extra,
  };
}

const MEETINGS = [
  meeting(
    'planning',
    'Sprint planning',
    '14:00',
    '15:00',
    { kind: 'weekly', every: 2, days: [3] },
    {
      startsOn: '2026-10-21',
    },
  ),
  meeting('standup', 'Daily stand-up', '09:30', '09:45', { kind: 'daily' }),
  meeting(
    'onboarding',
    'Onboarding check-in',
    '10:00',
    '10:30',
    {
      kind: 'weekly',
      every: 1,
      days: [1],
    },
    { endsOn: '2026-10-26' },
  ),
  meeting(
    'forum',
    'Architecture forum',
    '10:00',
    '11:00',
    { kind: 'monthly-nth', nth: 2, weekday: 2 },
    {
      issueKey: 'OPS-20',
    },
  ),
];

const text = (el: Element | null) => el?.textContent?.replace(/\s+/g, ' ').trim();

describe('SchedulePage', () => {
  beforeEach(() => {
    localStorage.clear();
    // Thursday 5 Nov 2026.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 10, 5, 10));
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: '', component: Home },
          { path: 'schedule', component: SchedulePage },
        ]),
      ],
    });
  });
  afterEach(() => vi.useRealTimers());

  async function open(url = '/schedule?week=2026-11-02', meetings = MEETINGS) {
    TestBed.inject(SettingsService).updateSettings({ meetings });
    const harness = await RouterTestingHarness.create(url);
    const el = harness.routeNativeElement as HTMLElement;
    const doc = el.ownerDocument;
    const click = async (button: Element | null) => {
      (button as HTMLElement).click();
      await harness.fixture.whenStable();
    };
    return { harness, el, doc, click };
  }

  it('lists the meetings by From then title, with summaries and when they next happen', async () => {
    const { el } = await open();
    const rows = [...el.querySelectorAll('.schedule-row')];
    expect(
      rows.map((row) => [
        text(row.querySelector('.schedule-time')),
        text(row.querySelector('.row-title')),
        text(row.querySelector('.key')),
        text(row.querySelector('.row-meta > span:last-child')),
        text(row.querySelector('.schedule-next')),
      ]),
    ).toEqual([
      ['09:30–09:45', 'Daily stand-up', 'OPS-12', 'Every working day', 'Next: Today'],
      ['10:00–11:00', 'Architecture forum', 'OPS-20', '2nd Tuesday monthly', 'Next: Tue 10 Nov'],
      [
        '10:00–10:30',
        'Onboarding check-in',
        'OPS-12',
        'Weekly on Monday until 26 Oct 2026',
        'Ended 26 Oct',
      ],
      [
        '14:00–15:00',
        'Sprint planning',
        'OPS-12',
        'Every 2 weeks on Wednesday',
        'Next: Wed 18 Nov',
      ],
    ]);
    expect(rows[2].classList.contains('is-ended')).toBe(true);
    expect(rows[2].querySelector('.schedule-next .badge')).not.toBeNull();
    expect(rows[0].querySelector('[aria-label="Edit Daily stand-up"]')).not.toBeNull();
    expect(rows[0].querySelector('[aria-label="Delete Daily stand-up"]')).not.toBeNull();
  });

  it('shows the empty state with no meetings', async () => {
    const { el } = await open('/schedule', []);
    expect(text(el.querySelector('.empty-state h2'))).toBe('No recurring meetings yet');
    expect(el.querySelector('.schedule-list')).toBeNull();
  });

  it('adds a meeting with the form, saving it at once', async () => {
    const { el, doc, click, harness } = await open('/schedule', []);
    await click(el.querySelector('.empty-state .btn'));
    const dialog = doc.querySelector('dialog[open]') as HTMLDialogElement;
    expect(text(dialog.querySelector('h2'))).toBe('Add meeting');
    const field = (label: string) => {
      const id = [...dialog.querySelectorAll('label')]
        .find((l) => l.textContent?.trim() === label)
        ?.getAttribute('for');
      return dialog.querySelector(`#${id}`) as HTMLInputElement;
    };
    field('Title').value = 'Team retro';
    field('Title').dispatchEvent(new Event('input'));
    field('Ticket').value = 'ops-12';
    field('Ticket').dispatchEvent(new Event('input'));
    await harness.fixture.whenStable();
    await click(dialog.querySelector('.dialog-footer .btn-primary'));

    const [saved] = TestBed.inject(SettingsService).settings().meetings;
    expect(saved).toMatchObject({
      title: 'Team retro',
      issueKey: 'OPS-12',
      start: '09:00',
      end: '09:30',
      repeat: { kind: 'weekly', every: 1, days: [4] },
      startsOn: '2026-11-05',
    });
    expect(saved.id).not.toBe('');
    expect(doc.querySelector('dialog[open]')).toBeNull();
    expect(text(el.querySelector('.schedule-row .row-title'))).toBe('Team retro');
    expect(JSON.parse(localStorage.getItem('jira-timesheets:settings')!).meetings).toHaveLength(1);
  });

  it('deletes a meeting after asking', async () => {
    const { el, doc, click } = await open();
    await click(el.querySelector('[aria-label="Delete Sprint planning"]'));
    const dialog = doc.querySelector('dialog[open]') as HTMLDialogElement;
    expect(text(dialog.querySelector('h2'))).toBe('Delete Sprint planning?');
    expect(text(dialog.querySelector('.dialog-body'))).toBe(
      'It won’t be added to any week again, including weeks you haven’t saved. Worklogs ' +
        'already in Jira don’t change. To stop it from a date instead, set Ends on.',
    );
    await click(dialog.querySelector('.dialog-footer .btn:not(.btn-danger)'));
    expect(TestBed.inject(SettingsService).settings().meetings).toHaveLength(4);

    await click(el.querySelector('[aria-label="Edit Sprint planning"]'));
    const form = doc.querySelector('dialog[open]') as HTMLDialogElement;
    expect(text(form.querySelector('h2'))).toBe('Edit meeting');
    await click(form.querySelector('.dialog-footer-start'));
    const confirm = doc.querySelector('dialog[open]') as HTMLDialogElement;
    await click(confirm.querySelector('.btn-danger'));
    expect(
      TestBed.inject(SettingsService)
        .settings()
        .meetings.map((m) => m.id),
    ).toEqual(['standup', 'onboarding', 'forum']);
  });

  it('goes back to the week it came from', async () => {
    const { el, click } = await open();
    await click(el.querySelector('.app-header .btn'));
    expect(TestBed.inject(Router).url).toBe('/?week=2026-11-02');
  });

  it('goes back to home without a week', async () => {
    const { el, click } = await open('/schedule');
    await click(el.querySelector('.app-header .btn'));
    expect(TestBed.inject(Router).url).toBe('/');
  });
});
