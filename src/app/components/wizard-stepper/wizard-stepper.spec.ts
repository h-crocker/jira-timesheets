import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { TestBed } from '@angular/core/testing';
import { WizardStepper } from './wizard-stepper';

describe('WizardStepper', () => {
  function render(current: number, done: number[]) {
    const fixture = TestBed.createComponent(WizardStepper);
    fixture.componentRef.setInput('current', current);
    fixture.componentRef.setInput('done', done);
    fixture.detectChanges();
    return fixture;
  }

  it('marks the current step and ticks the ones done', () => {
    const fixture = render(3, [1, 2]);
    const buttons: HTMLButtonElement[] = Array.from(
      fixture.nativeElement.querySelectorAll('button.step'),
    );
    expect(buttons.map((b) => b.textContent?.trim())).toEqual([
      '✓Time off',
      '✓Meetings',
      '3General work',
      '4Ticket work',
      '5Review & save',
    ]);
    expect(buttons[2].getAttribute('aria-current')).toBe('step');
    expect(buttons[0].classList).toContain('is-done');
    expect(buttons[3].getAttribute('aria-current')).toBeNull();
  });

  it('emits the step clicked', () => {
    const fixture = render(1, []);
    const go = vi.fn();
    fixture.componentInstance.go.subscribe(go);
    fixture.nativeElement.querySelectorAll('button.step')[3].click();
    expect(go).toHaveBeenCalledWith(4);
  });

  it('has no dependency injection', () => {
    const source = readFileSync(join(__dirname, 'wizard-stepper.ts'), 'utf8');
    expect(source).not.toMatch(/\binject\s*\(|constructor\s*\(|@Inject|services\//);
  });
});
