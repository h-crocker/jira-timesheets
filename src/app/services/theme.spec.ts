import { applyTheme } from './theme';

describe('applyTheme', () => {
  let root: HTMLElement;

  beforeEach(() => {
    root = document.createElement('div');
  });

  it('sets data-theme="light" for the light theme', () => {
    applyTheme('light', root);
    expect(root.getAttribute('data-theme')).toBe('light');
  });

  it('sets data-theme="dark" for the dark theme', () => {
    applyTheme('dark', root);
    expect(root.getAttribute('data-theme')).toBe('dark');
  });

  it('removes the data-theme attribute for the system theme', () => {
    root.setAttribute('data-theme', 'dark');
    applyTheme('system', root);
    expect(root.hasAttribute('data-theme')).toBe(false);
  });

  it('removes the attribute when switching from light to system', () => {
    applyTheme('light', root);
    applyTheme('system', root);
    expect(root.hasAttribute('data-theme')).toBe(false);
  });

  it('overwrites a previous theme when switching to a different one', () => {
    applyTheme('light', root);
    applyTheme('dark', root);
    expect(root.getAttribute('data-theme')).toBe('dark');
  });
});
