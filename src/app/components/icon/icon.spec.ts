import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Icon } from './icon';

describe('Icon', () => {
  it('renders an svg with the correct href for the given name', () => {
    @Component({
      template: `<app-icon name="clock" />`,
      imports: [Icon],
    })
    class TestHost {}

    const fixture = TestBed.createComponent(TestHost);
    fixture.detectChanges();

    const svg = fixture.nativeElement.querySelector('svg.icon');
    expect(svg).toBeTruthy();
    expect(svg.getAttribute('aria-hidden')).toBe('true');

    const use = svg.querySelector('use');
    expect(use).toBeTruthy();
    expect(use.getAttribute('href')).toBe('#i-clock');
  });

  it('renders the correct href for a different icon name', () => {
    @Component({
      template: `<app-icon name="settings" />`,
      imports: [Icon],
    })
    class TestHost {}

    const fixture = TestBed.createComponent(TestHost);
    fixture.detectChanges();

    const use = fixture.nativeElement.querySelector('svg.icon use');
    expect(use.getAttribute('href')).toBe('#i-settings');
  });
});
