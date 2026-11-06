import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TicketInput, type TicketOption } from './ticket-input';

const OPTIONS: TicketOption[] = [
  { key: 'WEB-142', summary: 'Checkout address validation' },
  { key: 'API-87', summary: 'Rate limiting' },
];

describe('TicketInput', () => {
  @Component({
    template: `
      <app-ticket-input
        [value]="value"
        [label]="label"
        [options]="options"
        [error]="error"
        [size]="size"
        (valueChange)="onChange($event)"
      />
    `,
    imports: [TicketInput],
  })
  class Host {
    value = '';
    label = 'Leave ticket';
    options: TicketOption[] = OPTIONS;
    error: string | null = null;
    size: 'md' | 'sm' = 'md';
    changed: string | null = null;

    onChange(value: string) {
      this.changed = value;
      // As a parent that keeps the value would.
      this.value = value;
    }
  }

  function createHost() {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    return fixture;
  }

  function type(input: HTMLInputElement, value: string) {
    input.value = value;
    input.dispatchEvent(new Event('input'));
  }

  it('renders the input with a datalist of the options', () => {
    const fixture = createHost();
    const input = fixture.nativeElement.querySelector('input') as HTMLInputElement;
    const datalist = fixture.nativeElement.querySelector('datalist') as HTMLDataListElement;
    expect(input.getAttribute('list')).toBe(datalist.id);

    const options = Array.from(datalist.querySelectorAll('option'));
    expect(options).toHaveLength(2);
    expect(options[0].value).toBe('WEB-142');
    expect(options[0].textContent).toBe('Checkout address validation');
  });

  it('labels the input', () => {
    const fixture = createHost();
    const label = fixture.nativeElement.querySelector('label') as HTMLLabelElement;
    expect(label.textContent?.trim()).toBe('Leave ticket');
    expect(label.htmlFor).toBe(
      (fixture.nativeElement.querySelector('input') as HTMLInputElement).id,
    );
  });

  it('emits the upper-cased, trimmed value', () => {
    const fixture = createHost();
    const host = fixture.componentInstance;
    const input = fixture.nativeElement.querySelector('input') as HTMLInputElement;
    type(input, ' web-142 ');
    expect(host.changed).toBe('WEB-142');
  });

  it("doesn't rewrite what you type while you type", () => {
    const fixture = createHost();
    const input = fixture.nativeElement.querySelector('input') as HTMLInputElement;
    type(input, 'web-1');
    fixture.detectChanges();
    expect(fixture.componentInstance.value).toBe('WEB-1');
    expect(input.value).toBe('web-1');
  });

  it('shows the normalised value when you leave the field', () => {
    const fixture = createHost();
    const input = fixture.nativeElement.querySelector('input') as HTMLInputElement;
    type(input, ' web-1 ');
    fixture.detectChanges();
    input.dispatchEvent(new Event('blur'));
    fixture.detectChanges();
    expect(input.value).toBe('WEB-1');
  });

  it('shows a value the parent changes', () => {
    @Component({
      template: `<app-ticket-input [value]="value()" label="Leave ticket" />`,
      imports: [TicketInput],
    })
    class SignalHost {
      value = signal('');
    }
    const fixture = TestBed.createComponent(SignalHost);
    fixture.detectChanges();
    const input = fixture.nativeElement.querySelector('input') as HTMLInputElement;
    type(input, 'web-1');
    fixture.detectChanges();
    fixture.componentInstance.value.set('API-87');
    fixture.detectChanges();
    expect(input.value).toBe('API-87');
  });

  it('shows the field-error and is-invalid when an error is set', () => {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.error = 'Leave blank or enter a key like ABC-123';
    fixture.detectChanges();

    const input = fixture.nativeElement.querySelector('input') as HTMLInputElement;
    expect(input.classList.contains('is-invalid')).toBe(true);
    const error = fixture.nativeElement.querySelector('.field-error');
    expect(error?.textContent).toBe('Leave blank or enter a key like ABC-123');
  });

  it('renders input-sm when size is sm', () => {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.size = 'sm';
    fixture.detectChanges();
    const input = fixture.nativeElement.querySelector('input') as HTMLInputElement;
    expect(input.classList.contains('input-sm')).toBe(true);
  });

  it('keeps the label for screen readers only when labelHidden is set', () => {
    const fixture = TestBed.createComponent(TicketInput);
    fixture.componentRef.setInput('label', 'Ticket for Daily stand-up');
    fixture.detectChanges();
    const label = fixture.nativeElement.querySelector('label') as HTMLLabelElement;
    expect(label.classList.contains('visually-hidden')).toBe(false);

    fixture.componentRef.setInput('labelHidden', true);
    fixture.detectChanges();
    expect(label.classList.contains('visually-hidden')).toBe(true);
    expect(label.textContent?.trim()).toBe('Ticket for Daily stand-up');
  });
});
