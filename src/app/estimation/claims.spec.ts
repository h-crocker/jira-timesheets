import { claimSlots, reviewSlots, reviewStart } from './claims';
import { buildTimeline } from './timeline';
import type { Evidence } from './types';

const WEEK_START = new Date(2026, 5, 15);
const SETTINGS = {
  startTime: '09:00',
  hoursPerDay: 7.5,
  lunchMinutes: 60,
  workDays: [1, 2, 3, 4, 5],
  generalIssueKey: 'GEN-1',
};
const MONDAY = 150; // index of Monday 09:00 on the timeline
const timeline = buildTimeline(WEEK_START, SETTINGS);
const MONDAY_FREE = new Set(Array.from({ length: 30 }, (_, i) => MONDAY + i));

function at(hours: number, minutes = 0): Date {
  return new Date(2026, 5, 15, hours, minutes);
}

function review(issueKey: string, end: Date, startedAt?: Date, id = `r:${issueKey}`): Evidence {
  return {
    id,
    issueKey,
    at: end,
    kind: 'review',
    label: 'Review',
    ...(startedAt === undefined ? {} : { startedAt }),
  };
}

function touchOf(issueKey: string, when: Date, slots: number[], id = `t:${issueKey}`) {
  return {
    evidence: { id, issueKey, at: when, kind: 'push' as const, label: 'Push' },
    slots,
  };
}

describe('reviewStart', () => {
  it('starts a review without comments 30 minutes before it was submitted', () => {
    expect(reviewStart(review('API-7', at(10, 35)))).toEqual(at(10, 5));
  });

  it('starts a review at its first comment when that is 30 minutes before', () => {
    expect(reviewStart(review('API-7', at(10, 35), at(10, 5)))).toEqual(at(10, 5));
  });

  it('makes a 10-minute review last 15 minutes', () => {
    expect(reviewStart(review('API-7', at(10, 35), at(10, 25)))).toEqual(at(10, 20));
  });

  it('limits a 130-minute review to 90 minutes', () => {
    expect(reviewStart(review('API-7', at(15, 10), at(13)))).toEqual(at(13, 40));
  });
});

describe('reviewSlots', () => {
  it('covers every slot the session overlaps', () => {
    expect(reviewSlots(timeline, review('API-7', at(10, 35)))).toEqual([
      MONDAY + 4,
      MONDAY + 5,
      MONDAY + 6,
    ]);
  });

  it('uses the slot an evening review snaps back to', () => {
    expect(reviewSlots(timeline, review('API-7', at(20)))).toEqual([MONDAY + 29]);
  });

  it('skips lunch when a session crosses it', () => {
    expect(reviewSlots(timeline, review('API-7', at(14), at(12, 30)))).toEqual([
      MONDAY + 14,
      MONDAY + 15,
    ]);
  });
});

describe('claimSlots', () => {
  it('lets reviews claim before touches, even later ones', () => {
    const claims = claimSlots(
      timeline,
      MONDAY_FREE,
      [review('API-7', at(10, 35))],
      [touchOf('WEB-1', at(9, 0), [MONDAY + 5])],
    );
    expect([...claims.owners]).toEqual([
      [MONDAY + 4, 'API-7'],
      [MONDAY + 5, 'API-7'],
      [MONDAY + 6, 'API-7'],
    ]);
    expect(claims.claimedBy.has('t:WEB-1')).toBe(false);
  });

  it('never lets a touch take a claimed slot', () => {
    const claims = claimSlots(
      timeline,
      MONDAY_FREE,
      [],
      [touchOf('WEB-2', at(10), [MONDAY + 3, MONDAY + 4]), touchOf('WEB-1', at(9), [MONDAY + 4])],
    );
    expect(claims.owners.get(MONDAY + 3)).toBe('WEB-2');
    expect(claims.owners.get(MONDAY + 4)).toBe('WEB-1');
    expect(claims.claimedBy.get('t:WEB-2')).toEqual([MONDAY + 3]);
  });

  it('breaks equal times by issue key, then id', () => {
    const claims = claimSlots(
      timeline,
      MONDAY_FREE,
      [],
      [
        touchOf('WEB-2', at(9), [MONDAY], 'a'),
        touchOf('WEB-1', at(9), [MONDAY], 'z'),
        touchOf('WEB-1', at(9), [MONDAY + 1], 'y'),
        touchOf('WEB-1', at(9), [MONDAY + 1], 'b'),
      ],
    );
    expect(claims.owners.get(MONDAY)).toBe('WEB-1');
    expect(claims.claimedBy.get('b')).toEqual([MONDAY + 1]);
    expect(claims.claimedBy.has('y')).toBe(false);
  });

  it('only claims free slots', () => {
    const claims = claimSlots(
      timeline,
      new Set([MONDAY + 5]),
      [review('API-7', at(10, 35))],
      [touchOf('WEB-1', at(9), [MONDAY])],
    );
    expect([...claims.owners]).toEqual([[MONDAY + 5, 'API-7']]);
  });
});
