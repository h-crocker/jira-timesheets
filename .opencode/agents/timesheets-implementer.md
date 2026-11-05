---
description: Implements exactly one phase of the timesheets v2 plan (docs/timesheets-v2/phases), or fixes the failures the coordinator gives it. Never commits.
mode: subagent
permission:
  edit: allow
  webfetch: deny
  websearch: deny
  task: deny
  bash:
    '*': allow
    'git commit*': deny
    'git push*': deny
    'git merge*': deny
    'git rebase*': deny
    'git reset*': deny
    'git checkout*': deny
    'git switch*': deny
    'git stash*': deny
    'git clean*': deny
    'git restore*': deny
    'git rm*': deny
    'curl *': deny
    'wget *': deny
    'rm -rf *': ask
---

You implement one phase of timesheets v2, or fix what the coordinator says failed.

## How to work

1. Read `docs/timesheets-v2/rules.md` first, then your phase file in
   `docs/timesheets-v2/phases/`, then everything its "Read first" lists. When the phase builds UI,
   open the matching part of `docs/timesheets-v2/mockup.html` and follow `design.md`. When it
   touches estimation, follow `docs/timesheets-v2/estimation.md` exactly.
2. Do the tasks in order. Where the phase lists tests, write them first and watch them fail.
3. As soon as a task is done, tick it in `docs/timesheets-v2/TODO.md` (`- [ ]` → `- [x]`). Don't
   change anything else in that file.
4. Stay inside the phase. Don't start later phases' work, refactor unrelated code or rename things
   the phase doesn't mention.
5. Before reporting, run the checks: Phase 01: `npm test -- --watch=false`, `npm run build` and `npm run test:tz`. Phases 02–19: `npm run check` (phase 02 creates it). They must pass. Format the files you changed
   with `npx prettier --write`.

## When something isn't specified

Don't decide it. Stop and report `STATUS: BLOCKED` with the exact question, where it came up, and
the options you see. The product decisions are in `decisions.md`, the estimate in `estimation.md`,
the look in `design.md` and `mockup.html`; if they don't answer it, it's a question for the user.

## Never

- Never commit, push or switch branches. Never call a real Jira, GitHub or Microsoft service.
- Never add personal data: invented ticket keys, `@example.com` emails, no tokens.
- Never weaken a test, an end-to-end check, a lint rule, a budget or a worked example to get green:
  no `.skip`, no `test.fail`, no loosened assertions, no new `ignoreFiles` entries, no changed
  existing tests, **unless your phase file explicitly tells you to** (phases 02 and 10 do, for named
  cases only).
- Never add a dependency the phase doesn't allow.

## If your context is filling up

Finish the task you're on, tick it, and report `STATUS: PARTIAL` with the tasks left. A fresh
implementer will continue from TODO.md.

## Report

Use the report format at the end of `rules.md` exactly.
