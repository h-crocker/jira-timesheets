import { TestBed } from '@angular/core/testing';
import { SaveDialog } from './save-dialog';

if (typeof HTMLDialogElement.prototype.showModal !== 'function') {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
}
if (typeof HTMLDialogElement.prototype.close !== 'function') {
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
}

const FAILURE = { id: 'a', issueKey: 'OPS-7', when: 'Thu 11:00–11:30', message: 'Locked' };

function render(inputs: Record<string, unknown>) {
  const fixture = TestBed.createComponent(SaveDialog);
  fixture.componentRef.setInput('open', true);
  for (const [name, value] of Object.entries(inputs)) fixture.componentRef.setInput(name, value);
  fixture.detectChanges();
  const element = fixture.nativeElement as HTMLElement;
  const button = (name: string) =>
    [...element.querySelectorAll('button')].find((b) => b.textContent?.trim() === name)!;
  return { fixture, element, button };
}

describe('SaveDialog', () => {
  it('shows progress while saving', () => {
    const { element, button } = render({ progress: { total: 23, saved: 16, left: 7 } });
    expect(element.textContent).toContain('16 of 23 saved');
    expect(element.textContent).toContain('7 left · 4 at a time');
    const bar = element.querySelector('[role="progressbar"]')!;
    expect(bar.getAttribute('aria-valuenow')).toBe('16');
    expect(bar.getAttribute('aria-valuemax')).toBe('23');
    expect(button('Back to week').disabled).toBe(true);
    expect(button('Cancel remaining').disabled).toBe(false);
  });

  it('cancel asks to stop', () => {
    const { fixture, button } = render({ progress: { total: 2, saved: 0, left: 2 } });
    let cancelled = 0;
    fixture.componentInstance.cancelRemaining.subscribe(() => cancelled++);
    button('Cancel remaining').click();
    expect(cancelled).toBe(1);
  });

  it('lists failures with Retry for that change, once finished', () => {
    const { fixture, element, button } = render({
      progress: { total: 2, saved: 1, left: 0 },
      failures: [FAILURE],
      finished: true,
    });
    const retried: string[] = [];
    fixture.componentInstance.retry.subscribe((id) => retried.push(id));
    expect(element.textContent).toContain('Not saved (1)');
    expect(element.textContent).toContain('Saved 1 of 2');
    button('Retry').click();
    expect(retried).toEqual(['a']);
  });

  it('says when everything is saved and offers the way back', () => {
    const { fixture, element, button } = render({
      progress: { total: 3, saved: 3, left: 0 },
      finished: true,
    });
    let done = 0;
    fixture.componentInstance.done.subscribe(() => done++);
    expect(element.textContent).toContain('All 3 changes saved');
    button('Back to week').click();
    expect(done).toBe(1);
  });

  it('cannot be dismissed while saving', () => {
    const { element } = render({ progress: { total: 2, saved: 0, left: 2 } });
    expect(element.querySelector('dialog')?.getAttribute('closedby')).toBe('none');
    expect(element.querySelector('[aria-label="Close"]')).toBeNull();
  });
});
