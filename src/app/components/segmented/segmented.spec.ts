import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Segmented, type SegmentedOption } from './segmented';

const OPTIONS: SegmentedOption[] = [
  { value: '1', label: 'Mon' },
  { value: '2', label: 'Tue' },
  { value: '3', label: 'Wed' },
];

describe('Segmented', () => {
  @Component({
    template: `
      <app-segmented
        [options]="options"
        [value]="value"
        [multiple]="multiple"
        [compact]="compact"
        [label]="label"
        (valueChange)="onChange($event)"
      />
    `,
    imports: [Segmented],
  })
  class Host {
    options: SegmentedOption[] = OPTIONS;
    value: string | string[] = '1';
    multiple = false;
    compact = false;
    label = 'Working days';
    changed: string | string[] | null = null;

    onChange(value: string | string[]) {
      this.changed = value;
    }
  }

  function createHost() {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    return fixture;
  }

  it('renders a button per option with aria-pressed and the group label', () => {
    const fixture = createHost();
    const group = fixture.nativeElement.querySelector('.segmented') as HTMLElement;
    expect(group.getAttribute('role')).toBe('group');
    expect(group.getAttribute('aria-label')).toBe('Working days');

    const buttons = Array.from(group.querySelectorAll('button'));
    expect(buttons.map((b) => b.textContent?.trim())).toEqual(['Mon', 'Tue', 'Wed']);
    expect(buttons.map((b) => b.getAttribute('aria-pressed'))).toEqual(['true', 'false', 'false']);
  });

  it('updates aria-pressed when the value changes', () => {
    @Component({
      template: `<app-segmented [options]="options" [value]="value()" label="Working days" />`,
      imports: [Segmented],
    })
    class SignalHost {
      options = OPTIONS;
      value = signal('1');
    }
    const fixture = TestBed.createComponent(SignalHost);
    fixture.detectChanges();
    fixture.componentInstance.value.set('3');
    fixture.detectChanges();
    const buttons = Array.from(fixture.nativeElement.querySelectorAll('button')) as HTMLElement[];
    expect(buttons.map((b) => b.getAttribute('aria-pressed'))).toEqual(['false', 'false', 'true']);
  });

  it('emits the clicked value in single mode', () => {
    const fixture = createHost();
    const host = fixture.componentInstance;
    const buttons = Array.from(
      fixture.nativeElement.querySelectorAll('button'),
    ) as HTMLButtonElement[];
    buttons[2].click();
    expect(host.changed).toBe('3');
  });

  it('toggles options in and out in multiple mode', () => {
    // Test removing a selected option.
    {
      const fixture = TestBed.createComponent(Host);
      fixture.componentInstance.value = ['1', '2'];
      fixture.componentInstance.multiple = true;
      fixture.detectChanges();
      const group = fixture.nativeElement.querySelector('.segmented') as HTMLElement;
      const buttons = Array.from(group.querySelectorAll('button')) as HTMLButtonElement[];
      buttons[0].click();
      fixture.detectChanges();
      expect(fixture.componentInstance.changed).toEqual(['2']);
    }
    // Test adding an unselected option.
    {
      const fixture = TestBed.createComponent(Host);
      fixture.componentInstance.value = ['2'];
      fixture.componentInstance.multiple = true;
      fixture.detectChanges();
      const group = fixture.nativeElement.querySelector('.segmented') as HTMLElement;
      const buttons = Array.from(group.querySelectorAll('button')) as HTMLButtonElement[];
      buttons[2].click();
      fixture.detectChanges();
      expect(fixture.componentInstance.changed).toEqual(['2', '3']);
    }
  });

  it('is compact only when asked', () => {
    const group = (fixture: { nativeElement: HTMLElement }) =>
      fixture.nativeElement.querySelector('.segmented') as HTMLElement;
    expect(group(createHost()).classList.contains('segmented-compact')).toBe(false);
    const compact = TestBed.createComponent(Host);
    compact.componentInstance.compact = true;
    compact.detectChanges();
    expect(group(compact).classList.contains('segmented-compact')).toBe(true);
  });
});
