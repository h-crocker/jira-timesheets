import { formatWeekLabel } from './week-label';

describe('formatWeekLabel', () => {
  it('shows the working days, day first, with the year', () => {
    expect(formatWeekLabel(new Date(2026, 10, 2), [1, 2, 3, 4, 5])).toBe('2 – 6 Nov 2026');
  });

  it('names both months when the working days cross a month', () => {
    expect(formatWeekLabel(new Date(2026, 8, 28), [1, 2, 3, 4, 5])).toBe('28 Sep – 2 Oct 2026');
  });

  it('names both years when the working days cross a year', () => {
    expect(formatWeekLabel(new Date(2029, 11, 31), [1, 2, 3, 4, 5])).toBe(
      '31 Dec 2029 – 4 Jan 2030',
    );
  });

  it('follows the working days', () => {
    expect(formatWeekLabel(new Date(2026, 10, 2), [2, 3, 4, 5, 6])).toBe('3 – 7 Nov 2026');
    expect(formatWeekLabel(new Date(2026, 10, 2), [3])).toBe('4 Nov 2026');
  });

  it('falls back to Monday to Friday with no working days', () => {
    expect(formatWeekLabel(new Date(2026, 10, 2), [])).toBe('2 – 6 Nov 2026');
  });
});
