import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Dialog } from './dialog';

// Define the dialog methods on the prototype in jsdom (module level, before any test).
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

describe('Dialog', () => {
  let showModalSpy: ReturnType<typeof vi.spyOn>;
  let closeSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    showModalSpy = vi.spyOn(HTMLDialogElement.prototype, 'showModal');
    closeSpy = vi.spyOn(HTMLDialogElement.prototype, 'close');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  @Component({
    template: `
      <app-dialog [open]="open()" heading="Test Dialog" (closed)="onClosed()">
        <div dialog-body>Body content</div>
        <div dialog-footer>Footer content</div>
      </app-dialog>
    `,
    imports: [Dialog],
  })
  class TestHost {
    open = signal(false);
    closedEmitted = 0;
    onClosed() {
      this.closedEmitted++;
    }
  }

  async function settle(fixture: { detectChanges: () => void; whenStable: () => Promise<void> }) {
    await fixture.whenStable();
    fixture.detectChanges();
  }

  it('calls showModal when open becomes true', async () => {
    const fixture = TestBed.createComponent(TestHost);
    fixture.componentInstance.open.set(true);
    fixture.detectChanges();
    await settle(fixture);

    expect(showModalSpy).toHaveBeenCalledTimes(1);
  });

  it('calls close when open becomes false', async () => {
    const fixture = TestBed.createComponent(TestHost);
    fixture.componentInstance.open.set(true);
    fixture.detectChanges();
    await settle(fixture);

    // Reset call counts
    showModalSpy.mockClear();
    closeSpy.mockClear();

    fixture.componentInstance.open.set(false);
    fixture.detectChanges();
    await settle(fixture);

    expect(closeSpy).toHaveBeenCalledTimes(1);
  });

  it('emits closed when the dialog fires a close event', async () => {
    const fixture = TestBed.createComponent(TestHost);
    fixture.componentInstance.open.set(true);
    fixture.detectChanges();
    await settle(fixture);

    const dialog = fixture.nativeElement.querySelector('dialog');
    dialog.dispatchEvent(new Event('close'));

    expect(fixture.componentInstance.closedEmitted).toBe(1);
  });

  it('prevents the cancel event when not dismissable', async () => {
    @Component({
      template: `
        <app-dialog [open]="true" heading="Test" [dismissable]="false">
          <div dialog-body>Body</div>
        </app-dialog>
      `,
      imports: [Dialog],
    })
    class NotDismissableHost {}

    const fixture = TestBed.createComponent(NotDismissableHost);
    fixture.detectChanges();
    await settle(fixture);

    const dialog = fixture.nativeElement.querySelector('dialog');
    const event = new Event('cancel', { cancelable: true });
    dialog.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(true);
  });

  it('blocks the Escape key and sets closedby="none" when not dismissable', async () => {
    @Component({
      template: `
        <app-dialog [open]="true" heading="Test" [dismissable]="false">
          <button dialog-body>Inside</button>
        </app-dialog>
      `,
      imports: [Dialog],
    })
    class NotDismissableHost {}

    const fixture = TestBed.createComponent(NotDismissableHost);
    fixture.detectChanges();
    await settle(fixture);

    const dialog: HTMLDialogElement = fixture.nativeElement.querySelector('dialog');
    const inside: HTMLButtonElement = fixture.nativeElement.querySelector('button[dialog-body]');
    const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    inside.dispatchEvent(escape);
    const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    inside.dispatchEvent(enter);

    expect(escape.defaultPrevented).toBe(true);
    expect(enter.defaultPrevented).toBe(false);
    expect(dialog.getAttribute('closedby')).toBe('none');
  });

  it('lets the Escape key through when dismissable', async () => {
    const fixture = TestBed.createComponent(TestHost);
    fixture.componentInstance.open.set(true);
    fixture.detectChanges();
    await settle(fixture);

    const dialog: HTMLDialogElement = fixture.nativeElement.querySelector('dialog');
    const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    dialog.dispatchEvent(escape);

    expect(escape.defaultPrevented).toBe(false);
    expect(dialog.hasAttribute('closedby')).toBe(false);
  });

  it('does not prevent the cancel event when dismissable', async () => {
    const fixture = TestBed.createComponent(TestHost);
    fixture.componentInstance.open.set(true);
    fixture.detectChanges();
    await settle(fixture);

    const dialog = fixture.nativeElement.querySelector('dialog');
    const event = new Event('cancel', { cancelable: true });
    dialog.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(false);
  });

  it('renders the dialog-sm class when size is sm', async () => {
    @Component({
      template: `
        <app-dialog [open]="true" heading="Test" size="sm">
          <div dialog-body>Body</div>
        </app-dialog>
      `,
      imports: [Dialog],
    })
    class SmallHost {}

    const fixture = TestBed.createComponent(SmallHost);
    fixture.detectChanges();
    await settle(fixture);

    const dialog = fixture.nativeElement.querySelector('dialog');
    expect(dialog.classList.contains('dialog-sm')).toBe(true);
  });

  it('does not render the close button when not dismissable', async () => {
    @Component({
      template: `
        <app-dialog [open]="true" heading="Test" [dismissable]="false">
          <div dialog-body>Body</div>
        </app-dialog>
      `,
      imports: [Dialog],
    })
    class NoCloseHost {}

    const fixture = TestBed.createComponent(NoCloseHost);
    fixture.detectChanges();
    await settle(fixture);

    const closeBtn = fixture.nativeElement.querySelector('button[aria-label="Close"]');
    expect(closeBtn).toBeNull();
  });

  it('renders the close button when dismissable', async () => {
    const fixture = TestBed.createComponent(TestHost);
    fixture.componentInstance.open.set(true);
    fixture.detectChanges();
    await settle(fixture);

    const closeBtn = fixture.nativeElement.querySelector('button[aria-label="Close"]');
    expect(closeBtn).toBeTruthy();
  });

  it('labels the dialog with the heading via aria-labelledby', async () => {
    const fixture = TestBed.createComponent(TestHost);
    fixture.componentInstance.open.set(true);
    fixture.detectChanges();
    await settle(fixture);

    const dialog = fixture.nativeElement.querySelector('dialog');
    const heading = fixture.nativeElement.querySelector('h2');
    expect(dialog.getAttribute('aria-labelledby')).toBe(heading.id);
  });
});
