import { expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

/** Fails if the page scrolls sideways. */
export async function expectNoSidewaysScroll(page: Page): Promise<void> {
  const result = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(
    result.scrollWidth,
    `Page scrolls sideways: scrollWidth ${result.scrollWidth} > clientWidth ${result.clientWidth}`,
  ).toBeLessThanOrEqual(result.clientWidth);
}

/** Fails if any visible control lies outside the viewport horizontally. */
export async function expectControlsInView(page: Page): Promise<void> {
  const offenders = await page.evaluate(() => {
    const innerWidth = window.innerWidth;
    const selector = 'button, input, select, textarea, a[href]';
    const elements = Array.from(document.querySelectorAll(selector));
    const bad: string[] = [];
    for (const el of elements) {
      // Skip elements inside .cal-scroll
      if (el.closest('.cal-scroll')) continue;
      // Skip invisible elements
      const style = getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0')
        continue;
      const rect = el.getBoundingClientRect();
      if (rect.left < 0 || rect.right > innerWidth) {
        const tag = el.tagName.toLowerCase();
        const label =
          el.getAttribute('aria-label') ??
          (el instanceof HTMLInputElement
            ? el.value
            : (el.textContent ?? '').trim().slice(0, 40)) ??
          '';
        bad.push(
          `<${tag}> "${label}" box=[${rect.left.toFixed(0)},${rect.top.toFixed(0)},${rect.right.toFixed(0)},${rect.bottom.toFixed(0)}]`,
        );
      }
    }
    return bad;
  });
  expect(offenders, `Controls outside viewport:\n${offenders.join('\n')}`).toHaveLength(0);
}

/** Fails on serious or critical axe violations. */
export async function expectNoSeriousA11yIssues(page: Page): Promise<void> {
  const scan = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
  const serious = scan.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  expect(
    serious.map((v) => `${v.id}: ${v.description} (${v.nodes.length})`),
    `A11y violations:\n${serious
      .map(
        (v) =>
          `- ${v.id} (${v.impact}): ${v.description}\n    ${v.nodes.map((n) => n.target.join(' ')).join('\n    ')}`,
      )
      .join('\n')}`,
  ).toHaveLength(0);
}

/** Runs all three checks. */
export async function checkScreen(page: Page): Promise<void> {
  await expectNoSidewaysScroll(page);
  await expectControlsInView(page);
  await expectNoSeriousA11yIssues(page);
}
