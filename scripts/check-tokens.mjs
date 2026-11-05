// Checks the design tokens (`npm run lint:tokens`, part of `npm run check`):
//   1. src/styles/_tokens.scss has exactly the tokens in docs/timesheets-v2/mockup.html
//      (between TOKENS START and TOKENS END), value for value, light and dark.
//   2. Every text colour meets WCAG AA contrast on the backgrounds design.md allows it on, in
//      both themes.
// Fix a failure by changing the mockup first (it is the source of truth), then the tokens file.
import { readFileSync } from 'node:fs';

const MOCKUP = 'docs/timesheets-v2/mockup.html';
const TOKENS = 'src/styles/_tokens.scss';
const errors = [];

/** Reads every `--name: value;` declaration in a block of CSS. */
function declarations(css) {
  const map = new Map();
  for (const [, name, value] of css.matchAll(/--([\w-]+):\s*([^;]+);/g)) {
    map.set(name, value.replace(/\s+/g, ' ').trim());
  }
  return map;
}

/** The text of the `{ … }` block that starts at the first `{` after `from`. */
function block(text, from) {
  const open = text.indexOf('{', from);
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === '{') depth++;
    if (text[i] === '}' && --depth === 0) return text.slice(open + 1, i);
  }
  throw new Error(`Unclosed block at ${from}`);
}

function at(text, needle, file) {
  const index = text.indexOf(needle);
  if (index < 0) throw new Error(`${file}: can't find ${needle}`);
  return index;
}

// ---- 1. Tokens match the mockup ----

const mockup = readFileSync(MOCKUP, 'utf8');
const tokenBlock = mockup.slice(
  at(mockup, '= TOKENS START =', MOCKUP),
  at(mockup, '= TOKENS END =', MOCKUP),
);
const mockLight = declarations(block(tokenBlock, at(tokenBlock, ':root {', MOCKUP)));
const mockDarkMedia = declarations(
  block(tokenBlock, at(tokenBlock, ":root:not([data-theme='light'])", MOCKUP)),
);
const mockDark = declarations(
  block(tokenBlock, at(tokenBlock, ":root[data-theme='dark']", MOCKUP)),
);

const scss = readFileSync(TOKENS, 'utf8');
const scssLight = declarations(block(scss, at(scss, ':root {', TOKENS)));
const scssDark = declarations(block(scss, at(scss, '@mixin dark-theme', TOKENS)));

function compare(expected, actual, label) {
  for (const [name, value] of expected) {
    if (!actual.has(name)) errors.push(`${label}: --${name} is missing (mockup: ${value})`);
    else if (actual.get(name) !== value)
      errors.push(`${label}: --${name} is ${actual.get(name)}, mockup has ${value}`);
  }
  for (const name of actual.keys()) {
    if (!expected.has(name)) errors.push(`${label}: --${name} is not in the mockup`);
  }
}

compare(mockDark, mockDarkMedia, `${MOCKUP} dark (prefers-color-scheme) vs dark (data-theme)`);
compare(mockLight, scssLight, `${TOKENS} light`);
compare(mockDark, scssDark, `${TOKENS} dark`);

// ---- 2. Contrast ----

/** [r, g, b, alpha] from `#rrggbb` or `rgb(r g b / a%)`. */
function parseColour(value) {
  let m = /^#([0-9a-f]{6})$/i.exec(value);
  if (m) return [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)).concat(1);
  m = /^rgb\((\d+) (\d+) (\d+) \/ (\d+)%\)$/.exec(value);
  if (m) return [+m[1], +m[2], +m[3], +m[4] / 100];
  throw new Error(`Can't read colour ${value}`);
}

function luminance([r, g, b]) {
  const [R, G, B] = [r, g, b].map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * R + 0.7152 * G + 0.0722 * B;
}

function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** A background: a token, or a translucent token over another (`lunch-stripe/surface-2`). */
function background(theme, spec) {
  const [top, under] = spec.split('/');
  const colour = parseColour(theme.get(top));
  if (!under) return colour;
  const base = background(theme, under);
  const a = colour[3];
  return [0, 1, 2].map((i) => colour[i] * a + base[i] * (1 - a)).concat(1);
}

const SURFACES = ['bg', 'surface', 'surface-2', 'surface-3'];
const KINDS = ['logged', 'meeting', 'general', 'ticket', 'review', 'leave', 'none'];

// [foreground, backgrounds, minimum ratio]. Keep in step with "Colour and contrast" in design.md.
const RULES = [
  ['text', [...SURFACES, 'accent-soft'], 4.5],
  ['text-muted', [...SURFACES, 'accent-soft', 'lunch-stripe/surface-2'], 4.5],
  ['text-faint', ['bg', 'surface', 'surface-2'], 4.5],
  ['accent', [...SURFACES, 'accent-soft'], 4.5],
  ['accent-contrast', ['accent', 'accent-hover'], 4.5],
  ['success', [...SURFACES, 'success-soft'], 4.5],
  ['warning', [...SURFACES, 'warning-soft'], 4.5],
  ['danger', [...SURFACES, 'danger-soft'], 4.5],
  ...KINDS.map((k) => [`ev-${k}-text`, [`ev-${k}-bg`], 4.5]),
  ['ev-none-text', ['ev-none-stripe/ev-none-bg'], 4.5],
  // Focus ring and selected states (non-text, WCAG 1.4.11).
  ['accent', SURFACES, 3],
];

for (const [label, theme] of [
  ['light', mockLight],
  ['dark', new Map([...mockLight, ...mockDark])],
]) {
  for (const [fg, bgs, min] of RULES) {
    const colour = parseColour(theme.get(fg));
    for (const bg of bgs) {
      const ratio = contrast(colour, background(theme, bg));
      if (ratio < min) {
        errors.push(`${label}: --${fg} on ${bg} is ${ratio.toFixed(2)}:1, needs ${min}:1`);
      }
    }
  }
}

if (errors.length) {
  console.error(`Token check failed:\n${errors.map((e) => `  - ${e}`).join('\n')}`);
  process.exit(1);
}
console.log(
  `Tokens match the mockup (${mockLight.size} light, ${mockDark.size} dark); contrast OK in both themes.`,
);
