# jira-timesheets

A zoneless Angular 22 app for filling in a week of Jira worklogs. It is being rebuilt as
**timesheets v2**; everything about that work is in `docs/timesheets-v2/`.

- The plan and how to run it: `docs/timesheets-v2/README.md`.
- Rules every agent follows: `docs/timesheets-v2/rules.md`. Read it before changing anything.
- Progress: `docs/timesheets-v2/TODO.md`.
- Behaviour is decided in `decisions.md` and `estimation.md`; the look in `design.md` and
  `mockup.html`. Don't make product or design decisions: if those files don't answer a question,
  stop and ask.

The most important rules, in short:

- The repository is public: no tokens, real names, real email addresses, real ticket keys or real
  timesheet data anywhere. `/corrections/` and `/.timesheets/` never go into git.
- Never call a real Jira, GitHub or Microsoft service; use the mock servers (`npm run mock-server`).
- Only the `timesheets-coordinator` agent commits, on branch `timesheet-improvements`. Nobody
  pushes or merges.
- Never weaken a test, a check, a lint rule, a budget or a worked example to make something pass.
- Node 22.22.3 or later. `npm run check` must pass at the end of every phase (from phase 02).

Agents: `timesheets-coordinator` (primary, runs the plan), `timesheets-implementer` and
`timesheets-reviewer` (subagents). Start or resume with `/timesheets`.
