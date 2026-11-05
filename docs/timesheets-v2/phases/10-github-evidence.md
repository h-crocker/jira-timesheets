# Phase 10: GitHub evidence

**Goal.** Everything you did on GitHub around a week, across every repository, as `Evidence`:
commits, pushes (including rebases and merges), pull requests opened and merged, timed reviews and
comments.

**Read first.** `docs/timesheets-v2/estimation.md` ("The function", "Step 1", "Step 2"),
`docs/timesheets-v2/decisions.md` (D10, D11), `src/app/services/github-integration.service.ts`
(+ spec), `src/app/services/activity-mapping.ts` (+ spec), `mock-github-server.ts` (+ spec).

**Dependencies allowed.** None.

## Tasks

### 10.1 Fetch more

In `GithubIntegrationService.fetchMyPullRequestActivity(from, to)` (from/to = the estimation
timeline):

- Search `updated:>=<from − 1 day>` as now, across all repositories, with an `org:` qualifier per
  configured organisation (GitHub ORs them).
- Keep pull requests you only commented on (drop the "worked" filter).
- Actions: `commit` (author date, author is you), `pr-opened` (you opened it), `pr-merged` (only
  when `merged_by` is you), `review` (every review you submitted, any state, with `startedAt` = the
  earliest of your review comments whose `pull_request_review_id` is that review's id),
  `pr-comment` (your issue comments, and your review comments whose review isn't one of your
  submitted reviews), `push` (below).
- **Pushes:** `GET /users/{login}/events?per_page=100`, pages 1–3 (stop early when a page is
  older than `from`). For each `PushEvent` by you in `[from, to)`: match to a pull request whose
  `head.repo.full_name` equals the event's `repo.name` and whose `head.ref` equals the branch in
  `payload.ref` (`refs/heads/<branch>`). Unmatched pushes are ignored. If the events call fails,
  carry on without pushes.
- Keep the per-PR cache.
- Types: add `'push'` to `ActivityKind` in `src/app/models/domain.ts` and give it the same entry as
  `commit` in `EVIDENCE_WEIGHTS` (`activity-allocations.ts`) so the old planner still compiles until
  phase 18. Keep the GitHub action kind `comment` (it maps to `pr-comment` evidence). Add optional
  `startedAt?: Date` (reviews), `message?: string` (commits), `branch?: string` and `eventId?: string`
  (pushes) to `PullRequestAction`. Reviews of every state now have kind `review`.
- Two existing tests describe the old behaviour and must be rewritten to the new one (this is the
  only place where changing existing tests is expected): `leaves out pull requests you only
commented on` becomes "keeps pull requests you only commented on, as comments", and `counts a
review with no verdict as commenting` becomes "counts a review with no verdict as a review".
  Change nothing else in those tests' setup.

### 10.2 Mapping to evidence

`src/app/estimation/evidence-from-github.ts`, pure:

```ts
export function evidenceFromGithub(
  pulls: PullRequestActivity[],
  isValidKey: (key: string) => boolean,
): { evidence: Evidence[]; unlinked: PullRequestActivity[] };
```

Each action becomes evidence on the pull request's first issue key (`findIssueKeys`), with labels
like "Commit · <first line of message>" (add the message to the commit action), "Pushed to
<branch>", "Opened <repo>#<n>", "Merged <repo>#<n>", "Approved <repo>#<n>" / "Reviewed
<repo>#<n>", "Commented on <repo>#<n>", and the PR's `url`. Pull requests with no valid key go to
`unlinked` (their evidence is produced later, when the user links them or they fall back to the
general ticket; export a helper `evidenceForPull(pull, issueKey)` for that). Ids:
`gh:<repo>#<n>:commit:<sha>`, `gh:<repo>#<n>:push:<eventId>`, `gh:<repo>#<n>:review:<reviewId>`,
`gh:<repo>#<n>:pr-comment:<commentId>`, `gh:<repo>#<n>:pr-opened`, `gh:<repo>#<n>:pr-merged`.

### 10.3 Mock

Add `GET /users/{login}/events` with Link-header pagination and push events for seeded branches
(one on a branch with no PR); `head.repo.full_name` and `merged_by` on pulls; commit messages;
`pull_request_review_id` on review comments; a second organisation and repository whose PR names a
ticket from a different Jira project. All invented.

## Tests

A push on a PR's branch becomes `push` evidence; a push to another branch doesn't; a review with
inline comments gets `startedAt` from the earliest; an approval with none has no `startedAt`; a
comment-only PR yields `pr-comment` evidence; `pr-merged` only when you merged; two organisations
produce two `org:` qualifiers; PRs in two repositories map to tickets in two projects; a PR without
a key ends up in `unlinked`; the events call failing still returns the rest.

## Done when

- [ ] Tests pass; `npm run check` passes.
- [ ] No UI changes.
