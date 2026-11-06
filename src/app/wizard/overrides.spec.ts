import type { CalendarItem } from '../components/week-calendar/calendar-types';
import { applyOverrides } from './overrides';

const item = (id: string, hour: number): CalendarItem => ({
  id,
  issueKey: 'LEAVE-1',
  title: 'Annual leave',
  start: new Date(2026, 10, 2, hour),
  end: new Date(2026, 10, 2, hour + 1),
  kind: 'leave',
});

describe('applyOverrides', () => {
  it('moves overridden items, drops deleted ones and keeps the rest', () => {
    const moved = {
      start: new Date(2026, 10, 2, 14).toISOString(),
      end: new Date(2026, 10, 2, 15, 15).toISOString(),
    };
    const result = applyOverrides([item('a', 9), item('b', 10), item('c', 11)], {
      a: moved,
      b: 'deleted',
    });
    expect(result.map((i) => i.id)).toEqual(['a', 'c']);
    expect(result[0].start).toEqual(new Date(2026, 10, 2, 14));
    expect(result[0].end).toEqual(new Date(2026, 10, 2, 15, 15));
    expect(result[1]).toEqual(item('c', 11));
  });
});
