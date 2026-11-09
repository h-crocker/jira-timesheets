import { TestBed } from '@angular/core/testing';
import type { ReviewRow, ReviewView } from '../../wizard/review';
import { ReviewStep } from './review-step';

function row(n: number, ticked = true): ReviewRow {
  return {
    id: `r${n}`,
    issueKey: 'WEB-1',
    when: `Mon 09:0${n}–10:00`,
    meta: 'x',
    time: '1h',
    ticked,
  };
}

const VIEW: ReviewView = {
  days: [{ label: 'Mon 2', status: 'Over', total: '8h' }],
  checks: [
    { day: new Date(2026, 10, 2), level: 'warning', message: 'Mon is 30m over 7h 30m' },
    { day: new Date(2026, 10, 2), level: 'info', message: 'Fri has 1h with no evidence, on GEN-1' },
  ],
  leaveTicketMissing: false,
  added: [0, 1, 2, 3, 4, 5, 6, 7].map((n) => row(n)),
  changed: [row(8)],
  deleted: [row(9)],
  allAddedTicked: true,
  ticked: 10,
};

function render(view: ReviewView) {
  const fixture = TestBed.createComponent(ReviewStep);
  fixture.componentRef.setInput('view', view);
  fixture.detectChanges();
  return { fixture, element: fixture.nativeElement as HTMLElement };
}

describe('ReviewStep', () => {
  it('shows totals with a badge, and checks by level', () => {
    const { element } = render(VIEW);
    expect(element.querySelector('.totals .badge-danger')?.textContent).toBe('Over');
    expect(element.textContent).toContain('Checks (2)');
    expect(element.querySelectorAll('.check-item.is-warning').length).toBe(1);
  });

  it('hides the checks when there are none', () => {
    const { element } = render({ ...VIEW, checks: [] });
    expect(element.textContent).not.toContain('Checks');
  });

  it('shows six new rows, then the rest under Show n more', () => {
    const { element } = render(VIEW);
    expect(element.querySelector('summary')?.textContent).toContain('Show 2 more');
    expect(element.querySelectorAll('details .change-row').length).toBe(2);
    expect(element.textContent).toContain('New worklogs (8)');
    expect(element.textContent).toContain('Changed (1)');
    expect(element.textContent).toContain('Deleted (1)');
  });

  it('emits a tick for one row and for All', () => {
    const { fixture, element } = render(VIEW);
    const ticks: unknown[] = [];
    fixture.componentInstance.tickChange.subscribe((tick) => ticks.push(tick));
    const row = element.querySelector<HTMLInputElement>('.change-row input')!;
    row.click();
    element.querySelector<HTMLInputElement>('.all-check input')!.click();
    expect(ticks[0]).toEqual({ ids: ['r0'], ticked: false });
    expect(ticks[1]).toEqual({ ids: VIEW.added.map((r) => r.id), ticked: false });
  });

  it('warns about a missing leave ticket and opens settings', () => {
    const { fixture, element } = render({ ...VIEW, checks: [], leaveTicketMissing: true });
    let opened = 0;
    fixture.componentInstance.openSettings.subscribe(() => opened++);
    expect(element.textContent).toContain('Set a leave ticket in settings to save leave');
    expect(element.textContent).toContain('Checks (1)');
    element.querySelector<HTMLButtonElement>('.check-item button')!.click();
    expect(opened).toBe(1);
  });
});
