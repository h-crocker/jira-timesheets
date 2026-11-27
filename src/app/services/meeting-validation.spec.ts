import type { MeetingRepeat, ScheduledMeeting } from '../models/domain';
import { parseMeeting, validateMeeting } from './meeting-validation';

function meeting(repeat: MeetingRepeat, extra: Partial<ScheduledMeeting> = {}): ScheduledMeeting {
  return {
    id: 'm1',
    title: 'Sprint planning',
    issueKey: 'OPS-12',
    start: '14:00',
    end: '15:00',
    repeat,
    startsOn: '2026-01-05',
    endsOn: '',
    ...extra,
  };
}

const weekly = (days: number[], every: 1 | 2 | 4 = 1): MeetingRepeat => ({
  kind: 'weekly',
  every,
  days,
});

describe('validateMeeting', () => {
  const week = new Date(2026, 10, 2);
  const valid = meeting(weekly([3]));

  it('accepts a valid meeting', () => {
    expect(validateMeeting(valid, 'schedule')).toEqual({});
  });

  it('gives each error message', () => {
    expect(validateMeeting({ ...valid, title: '   ' }, 'schedule')).toEqual({
      title: 'Give the meeting a title.',
    });
    expect(validateMeeting({ ...valid, title: 'x'.repeat(121) }, 'schedule').title).toBe(
      'Give the meeting a title.',
    );
    expect(validateMeeting({ ...valid, issueKey: 'ops12' }, 'schedule')).toEqual({
      issueKey: 'Enter a ticket key, like OPS-12.',
    });
    expect(validateMeeting({ ...valid, issueKey: '' }, 'schedule').issueKey).toBeDefined();
    expect(validateMeeting({ ...valid, end: '14:00' }, 'schedule')).toEqual({
      end: 'To must be after From.',
    });
    expect(validateMeeting({ ...valid, end: '14:10' }, 'schedule').end).toBe(
      'To must be after From.',
    );
    expect(validateMeeting({ ...valid, repeat: weekly([]) }, 'schedule')).toEqual({
      days: 'Choose at least one day.',
    });
    expect(validateMeeting({ ...valid, endsOn: '2026-01-04' }, 'schedule')).toEqual({
      endsOn: "Ends on can't be before Starts on.",
    });
    expect(validateMeeting({ ...valid, endsOn: '2026-01-05' }, 'schedule')).toEqual({});
  });

  it("rejects Doesn't repeat on the Schedule page", () => {
    const once = meeting({ kind: 'none' }, { startsOn: '2026-11-04' });
    expect(validateMeeting(once, 'schedule')).toEqual({ startsOn: 'Choose a day in this week.' });
    expect(validateMeeting(once, 'step', week)).toEqual({});
  });

  it('rejects a one-off outside the week in step 2', () => {
    const once = meeting({ kind: 'none' }, { startsOn: '2026-11-09' });
    expect(validateMeeting(once, 'step', week)).toEqual({
      startsOn: 'Choose a day in this week.',
    });
    expect(validateMeeting({ ...once, startsOn: '2026-11-08' }, 'step', week)).toEqual({});
  });
});

describe('parseMeeting', () => {
  it('keeps a well-formed meeting', () => {
    const m = meeting(weekly([2, 4], 2));
    expect(parseMeeting(JSON.parse(JSON.stringify(m)))).toEqual(m);
  });

  it('drops anything not shaped like a meeting', () => {
    expect(parseMeeting(null)).toBeNull();
    expect(parseMeeting({ ...meeting(weekly([2])), start: 9 })).toBeNull();
    expect(parseMeeting(meeting({ kind: 'weekly', every: 3, days: [1] } as never))).toBeNull();
    expect(parseMeeting(meeting({ kind: 'weekly', every: 1, days: [8] }))).toBeNull();
    expect(parseMeeting(meeting({ kind: 'monthly-date', day: 32 }))).toBeNull();
    expect(parseMeeting(meeting({ kind: 'monthly-nth', nth: 5, weekday: 1 } as never))).toBeNull();
    expect(parseMeeting(meeting({ kind: 'yearly' } as never))).toBeNull();
    expect(parseMeeting({ ...meeting(weekly([2])), id: '' })).toBeNull();
  });
});
