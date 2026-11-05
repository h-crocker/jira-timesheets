# Phase 01: Test baseline

**Goal.** A green unit test suite that passes in any time zone.

**Read first.** `src/app/services/github-integration.service.spec.ts`, `package.json`.

**Dependencies allowed.** None.

## Tasks

### 01.1 Fix the time-zone-dependent GitHub test

The test `keeps your own pull request even when you only commented on it that week` builds its
window with local times (`new Date(2026, 8, 30, 13, 15)`) while the mock data is in UTC, so it
fails outside UTC. Build the window in UTC to match the mock:
`new Date(Date.UTC(2026, 8, 30, 13, 15))` to `new Date(Date.UTC(2026, 8, 30, 14))`. Don't change
the service.

### 01.2 Add `npm run test:tz`

Add to `package.json` scripts:

```json
"test:tz": "TZ=UTC ng test --watch=false && TZ=Europe/London ng test --watch=false && TZ=America/New_York ng test --watch=false"
```

### 01.3 Make every test pass in all three zones

Run `npm run test:tz`. Fix any other test that only passes in some zones the same way: in the
test, not the code. If the code itself is wrong, stop and report it.

## Done when

- [ ] `npm run test:tz` passes in all three zones.
- [ ] `npm run build` passes.
- [ ] Only spec files, `package.json` and `docs/timesheets-v2/TODO.md` changed.
