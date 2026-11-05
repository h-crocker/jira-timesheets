# Phase 02: Check tooling

**Goal.** One command, `npm run check`, that catches formatting, raw colours, test failures, build
errors, layout overflow and accessibility problems, so later phases can't drift from the design
unnoticed.

**Read first.** `package.json`, `angular.json`, `.prettierrc`, `mock-servers.ts`,
`src/app/services/settings.service.ts` (for the `localStorage` keys), `docs/timesheets-v2/design.md`
("Checks the end-to-end tests make").

**Dependencies allowed (dev only).** `@playwright/test`, `@axe-core/playwright`, `stylelint`,
`postcss-scss`. Run `npx playwright install chromium` once.

## Tasks

### 02.1 Style lint that forbids raw colours

Add `.stylelintrc.json`:

```json
{
  "customSyntax": "postcss-scss",
  "rules": {
    "color-no-hex": true,
    "color-named": "never",
    "function-disallowed-list": ["rgb", "rgba", "hsl", "hsla"],
    "declaration-property-value-allowed-list": { "font-family": ["/^var\\(/", "inherit"] }
  },
  "overrides": [
    {
      "files": ["src/styles/_tokens.scss"],
      "rules": {
        "color-no-hex": null,
        "function-disallowed-list": null,
        "declaration-property-value-allowed-list": null
      }
    }
  ],
  "ignoreFiles": []
}
```

Put every `.scss` file that exists today and fails these rules into `ignoreFiles` (list them by
path, no globs). Later phases remove a file from the list when they rewrite it; phase 18 checks the
list is empty. Add the script `"lint:styles": "stylelint \"src/**/*.scss\""`.

### 02.2 Playwright with the mocks

Add `playwright.config.ts`:

- `testDir: 'e2e'`, Chromium only, `fullyParallel: false`, `retries: 0`, `reporter: 'list'`.
- `webServer`: two entries. `npm run mock-server` (wait for `http://localhost:3000`) and
  `npx ng serve --port 4300` (wait for `http://localhost:4300`). `reuseExistingServer: true`.
- `use.baseURL: 'http://localhost:4300'`.
- Six projects: `desktop-light`, `desktop-dark`, `laptop-light`, `laptop-dark`, `phone-light`,
  `phone-dark` with viewports 1440×900, 1024×768, 390×844 and `colorScheme` light/dark.

Add `e2e/support/setup.ts` exporting `useMocks(page)`, which uses `page.addInitScript` to write the
settings and credentials the app reads from `localStorage` so it talks to the mocks (Jira
`http://localhost:3000`, GitHub `http://localhost:3001`; any token; email `dev@example.com`).

Add `/test-results/`, `/playwright-report/` and `/blob-report/` to `.gitignore`.

### 02.3 Layout and accessibility helpers

`e2e/support/checks.ts` exports:

- `expectNoSidewaysScroll(page)`: `document.documentElement.scrollWidth <= document.documentElement.clientWidth`.
- `expectControlsInView(page)`: every visible `button, input, select, textarea, a[href]` has a
  bounding box with `left >= 0` and `right <= innerWidth`, except elements inside `.cal-scroll`.
  The failure message lists the offending elements (tag, text or `aria-label`, box).
- `expectNoSeriousA11yIssues(page)`: runs axe with tags `wcag2a`, `wcag2aa`; fails on `serious` or
  `critical` violations and prints them.
- `checkScreen(page)`: runs all three.

### 02.4 A smoke test of today's app

`e2e/smoke.spec.ts`: three tests, each with `useMocks`, opening `/` and waiting for the calendar:
`no sideways scroll` (`expectNoSidewaysScroll`), `controls in view` (`expectControlsInView`) and
`no serious accessibility issues` (`expectNoSeriousA11yIssues`).

Today's app is expected to fail some of them (the Lunch field spills out of the sidebar; dark mode
has unreadable text). Run them, note exactly which test fails in which project, and at the top of
each failing test add
`test.fail(<condition on testInfo.project.name matching exactly the failing projects>, 'Fixed by the redesign (phase 06).')`.
A `test.fail` whose test then passes is reported as a failure, so the condition must match what you
observed. List the pairs in your report. This phase is the only one allowed to add `test.fail`;
phase 06 removes them all.

### 02.5 `npm run check`

Add scripts:

```json
"e2e": "playwright test",
"format:check": "prettier --check src e2e *.ts",
"check": "npm run format:check && npm run lint:styles && npm run test:tz && npm run build && npm run e2e"
```

If existing files fail `format:check`, format them with `npx prettier --write` in this phase (a
formatting-only change) and list them in the report. Don't add a `.prettierignore`.

## Done when

- [ ] `npm run check` passes.
- [ ] Putting `color: #fff;` in a non-ignored `.scss` file makes `npm run lint:styles` fail (try it,
      then undo).
- [ ] The e2e run starts the mocks and the dev server by itself and stops them afterwards.
- [ ] No runtime dependencies added.
