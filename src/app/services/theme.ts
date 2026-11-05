/**
 * Applies the chosen theme to the document root.
 * - 'light' sets `data-theme="light"`
 * - 'dark' sets `data-theme="dark"`
 * - 'system' removes the attribute so the CSS `prefers-color-scheme` media query decides.
 */
export function applyTheme(theme: 'system' | 'light' | 'dark', root: HTMLElement): void {
  if (theme === 'system') {
    root.removeAttribute('data-theme');
  } else {
    root.setAttribute('data-theme', theme);
  }
}
