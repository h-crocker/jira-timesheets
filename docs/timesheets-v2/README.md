# Timesheets v2

A rebuild of the timesheet app around one idea: open the app, see your week as it is in Jira, press
**Do my timesheet**, answer five short steps with a live preview, and save.

1. **Time off**: leave, by the day or half day.
2. **Meetings**: from the schedule of recurring meetings you keep in the app (daily, weekly, every 2
   or 4 weeks, monthly), all ticked; untick any you missed, add one-offs.
3. **General work**: training, support, admin or anything else you add.
4. **Ticket work**: an estimate built from commits, pushes, pull requests, reviews, Jira comments
   and status changes (including tickets you test), filling the rest of the week.
5. **Review and save**: drag and resize anything, untick what you don't want, save four at a time
   with a progress bar.

## Documents

| File                           | What it is                                                                  | Who reads it                         |
| ------------------------------ | --------------------------------------------------------------------------- | ------------------------------------ |
| [TODO.md](TODO.md)             | The to-do list: every phase and task, ticked as they're done                | everyone                             |
| [rules.md](rules.md)           | Rules for every agent: checks, architecture, never-dos, report format       | everyone                             |
| [decisions.md](decisions.md)   | Every product decision (D1–D34)                                             | implementers, reviewer               |
| [estimation.md](estimation.md) | The exact algorithm for ticket time, with worked examples as contract tests | phases 09, 10, 12, 16                |
| [design.md](design.md)         | How the mockup becomes components; behaviour, states, sizes                 | UI phases                            |
| [mockup.html](mockup.html)     | The visual design; open it in a browser                                     | UI phases                            |
| [phases/](phases/)             | One brief per phase: read first, tasks, tests, done when                    | the phase's implementer and reviewer |

## Phases

|   # | Phase                                                                   | Brief                                                       |
| --: | ----------------------------------------------------------------------- | ----------------------------------------------------------- |
|  01 | Test baseline                                                           | [01-test-baseline.md](phases/01-test-baseline.md)           |
|  02 | Check tooling (style lint, Playwright, layout and accessibility checks) | [02-check-tooling.md](phases/02-check-tooling.md)           |
|  03 | Settings model v2                                                       | [03-settings-model.md](phases/03-settings-model.md)         |
|  04 | Design foundation                                                       | [04-design-foundation.md](phases/04-design-foundation.md)   |
|  05 | Week calendar (with drag and resize)                                    | [05-week-calendar.md](phases/05-week-calendar.md)           |
|  06 | App shell and home                                                      | [06-home.md](phases/06-home.md)                             |
|  07 | Settings dialog                                                         | [07-settings-dialog.md](phases/07-settings-dialog.md)       |
|  08 | Safe, parallel Jira writes                                              | [08-save-queue.md](phases/08-save-queue.md)                 |
|  09 | Jira evidence                                                           | [09-jira-evidence.md](phases/09-jira-evidence.md)           |
|  10 | GitHub evidence                                                         | [10-github-evidence.md](phases/10-github-evidence.md)       |
|  11 | Microsoft 365 (Outlook and Teams), removed in phase 20                  | [11-microsoft-graph.md](phases/11-microsoft-graph.md)       |
|  12 | The estimate                                                            | [12-estimation.md](phases/12-estimation.md)                 |
|  13 | Wizard shell and step 1                                                 | [13-wizard-shell.md](phases/13-wizard-shell.md)             |
|  14 | Step 2, Meetings                                                        | [14-meetings-step.md](phases/14-meetings-step.md)           |
|  15 | Step 3, General work                                                    | [15-general-work-step.md](phases/15-general-work-step.md)   |
|  16 | Step 4, Ticket work                                                     | [16-ticket-work-step.md](phases/16-ticket-work-step.md)     |
|  17 | Step 5, Review and save                                                 | [17-review-and-save.md](phases/17-review-and-save.md)       |
|  18 | Remove the old app and update the docs                                  | [18-cleanup-and-docs.md](phases/18-cleanup-and-docs.md)     |
|  19 | End-to-end flow and polish                                              | [19-end-to-end.md](phases/19-end-to-end.md)                 |
|  20 | Remove Microsoft 365                                                    | [20-remove-microsoft.md](phases/20-remove-microsoft.md)     |
|  21 | Scheduled meetings                                                      | [21-scheduled-meetings.md](phases/21-scheduled-meetings.md) |

## Running it with OpenCode

The repository has everything OpenCode needs: `AGENTS.md` (project rules, loaded automatically),
`opencode.json` (adds `rules.md` to every session), three agents in `.opencode/agents/` and a
`/timesheets` command in `.opencode/commands/`.

1. Start from a clean `main` with these plan files present (committed or not), Node 22.22.3 or
   later, and your model configured in OpenCode.
2. Run `opencode` in the repository root.
3. Type `/timesheets` to start, or `/timesheets stop after phase 04` to do a batch. The coordinator
   creates `timesheet-improvements`, commits the plan, then for each phase: an implementer subagent
   does it, the coordinator runs the checks, a reviewer subagent checks it against the brief, and
   the coordinator commits `Phase NN: <title>`.
4. It stops when a phase is blocked on a question, or still fails after two fix rounds. Answer or fix,
   then run `/timesheets` again in a **new session**: progress lives in `TODO.md` and the commits,
   not in the chat.
5. Between batches, look at the app yourself: `npm run mock-server` and `npm start`, then
   http://localhost:4200.

Suggested batches: 01–04 (tooling and foundations), 05–07 (new UI shell), 08–12 (data and the
estimate), 13–17 (the wizard), 18–19 (clean-up and end-to-end), 20–21 (scheduled meetings in place
of Microsoft 365).

### What only you can do

- Answer any `BLOCKED` question. Don't let the agents guess.

## For the coordinator

- Phases run strictly in order, 01 to 21. A phase is `done` only after its gates and review pass
  and it's committed.
- Gates: Phase 01: `npm test -- --watch=false`, `npm run build` and `npm run test:tz`. Phases 02–21: `npm run check` (phase 02 creates it).
- Phase files, in order: `01-test-baseline.md`, `02-check-tooling.md`, `03-settings-model.md`,
  `04-design-foundation.md`, `05-week-calendar.md`, `06-home.md`, `07-settings-dialog.md`,
  `08-save-queue.md`, `09-jira-evidence.md`, `10-github-evidence.md`, `11-microsoft-graph.md`,
  `12-estimation.md`, `13-wizard-shell.md`, `14-meetings-step.md`, `15-general-work-step.md`,
  `16-ticket-work-step.md`, `17-review-and-save.md`, `18-cleanup-and-docs.md`, `19-end-to-end.md`,
  `20-remove-microsoft.md`, `21-scheduled-meetings.md`, all in `docs/timesheets-v2/phases/`. Phase titles are the headings in TODO.md.
- UI phases (the reviewer also reads design.md and the mockup): 05, 06, 07, 13, 14, 15, 16, 17, 19, 21.
  Estimation phases (the reviewer also reads estimation.md): 09, 10, 12, 16.
