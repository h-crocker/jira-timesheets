# Rules for every agent

Read this before doing anything. The coordinator, implementers and reviewers all follow it.

## Setup and checks

- Node 22.22.3 or later (`nvm use 22.22.3`; the Angular CLI refuses 22.20). Install with `npm ci`.
- Unit tests: `npm test -- --watch=false`; `npm run test:tz` runs them in three time zones (added
  in phase 01).
- Build: `npm run build` (budgets must pass without new warnings).
- `npm run check` (added in phase 02) runs everything: formatting, style lint, the token check
  (`npm run lint:tokens`: tokens match the mockup and meet contrast), tests in three zones, build,
  end-to-end.
- Checks that must pass before a phase is finished: Phase 01: `npm test -- --watch=false`, `npm run build` and `npm run test:tz`. Phases 02–19: `npm run check` (phase 02 creates it).
- Format the files you changed with `npx prettier --write <files>`.

## Never

- **Never call a real Jira, GitHub or Microsoft service.** Tests and end-to-end runs use the mocks:
  `mock-jira-server.ts`, `mock-github-server.ts` and (from phase 11) `mock-graph-server.ts`, started
  by `npm run mock-server`. When you need an endpoint, add it to the mock with the real API's shape
  and test it in the mock's spec.
- **Never add personal data.** The repository is public. No tokens, real names, real email addresses
  (use `@example.com`), real ticket keys or real timesheet data in code, tests, fixtures, docs or
  commit messages. Use invented keys like `WEB-142`, `API-87`, `GEN-1`, `LEAVE-1`.
- **Never add `/corrections/` or `/.timesheets/` to git.** They hold personal data.
- **Never commit, push, merge, rebase, reset or switch branches** unless you are the coordinator.
  Never merge into `main`.
- **Never make a product decision.** `decisions.md` and `estimation.md` decide behaviour,
  `design.md` and `mockup.html` decide the look. If they don't cover your situation, stop and report
  `BLOCKED: <question>`.
- **Never change a worked example in `estimation.md` or a test that encodes one** to make code pass.
- **Never add a runtime dependency** unless your phase says so. Dev dependencies only when your phase
  lists them.

## Architecture

- Angular 22, zoneless, standalone components, signals (`signal`, `computed`, `linkedSignal`,
  `input()`, `output()`, `model()`), built-in control flow (`@if`, `@for`, `@switch`, `@defer`).
  No `NgModule`, no zone.js, no `*ngIf`.
- `src/app/pages/*`: page components (routed). They may inject services and hold state.
- `src/app/components/*`: display components. Inputs and outputs only: **no dependency injection**
  (except `ElementRef`/`viewChild` for DOM work). No service calls.
- `src/app/services/*`: services that talk to Jira, GitHub, Microsoft or `localStorage`, and pure
  helpers next to them.
- `src/app/estimation/*`: pure functions only (no Angular imports). Evidence mapping and the
  estimate live here.
- `src/app/wizard/*`: the wizard's state store and pure helpers for building the preview.
- Every `.ts` file with logic has a `.spec.ts` next to it.
- Templates don't call methods to compute values; use `computed` signals.
- Styles: global tokens, base and primitives in `src/styles/` (`_tokens.scss`, `_base.scss`,
  `_components.scss`); component `.scss` only for that component's layout. Colours, fonts, radii,
  shadows and spacing come from tokens (`var(--…)`): no hex, `rgb()` or named colours outside
  `_tokens.scss` (stylelint enforces this from phase 02).
- User-facing text is British English, sentence case, short. Use the wording in the mockup where it
  exists.
- Accessibility: every control has a visible label or an `aria-label`; dialogs are `<dialog>` opened
  with `showModal()`; everything you can do with a mouse you can do with a keyboard.

## Scope

- Do only your phase's tasks. Don't refactor, rename or reformat unrelated code.
- Read the files your phase lists first; search for others only when needed.
- Keep functions small, names plain, and comments about _why_.

## Finishing a task

- Tick the task's checkbox in `docs/timesheets-v2/TODO.md` when it's done (implementers only).
- Report back in this shape:

```text
PHASE: NN
STATUS: DONE | BLOCKED | PARTIAL
TASKS: NN.1 done, NN.2 done, …
FILES: <changed files>
TESTS: <tests added or changed>
CHECKS: <commands run and their result>
NOTES: <anything unsure, skipped or worth the reviewer's attention>
```
