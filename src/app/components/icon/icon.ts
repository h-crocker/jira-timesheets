import { Component, input } from '@angular/core';

@Component({
  selector: 'app-icon',
  template: `<svg class="icon" aria-hidden="true"><use [attr.href]="'#i-' + name()"></use></svg>`,
})
export class Icon {
  readonly name = input.required<string>();
}
