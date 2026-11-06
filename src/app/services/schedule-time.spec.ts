import {
  addDays,
  isoWeekday,
  parseDateKey,
  startOfDay,
  startOfWeek,
  weekKey,
} from './schedule-time';

function localDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

describe('schedule-time', () => {
  describe('startOfWeek', () => {
    it('returns the Monday of the week for a Monday', () => {
      const monday = new Date(2026, 8, 28); // Mon 28 Sep 2026
      expect(localDate(startOfWeek(monday))).toBe('2026-09-28');
    });

    it('returns the Monday of the week for a Wednesday', () => {
      const wednesday = new Date(2026, 8, 30); // Wed 30 Sep 2026
      expect(localDate(startOfWeek(wednesday))).toBe('2026-09-28');
    });

    it('returns the Monday of the week for a Sunday', () => {
      const sunday = new Date(2026, 9, 4); // Sun 4 Oct 2026
      expect(localDate(startOfWeek(sunday))).toBe('2026-09-28');
    });

    it('returns the Monday of the week for a Friday', () => {
      const friday = new Date(2026, 9, 2); // Fri 2 Oct 2026
      expect(localDate(startOfWeek(friday))).toBe('2026-09-28');
    });
  });

  describe('weekKey', () => {
    it('formats a week start as yyyy-mm-dd', () => {
      const monday = new Date(2026, 8, 28);
      expect(weekKey(monday)).toBe('2026-09-28');
    });

    it('pads single-digit months and days', () => {
      const monday = new Date(2026, 0, 5); // Mon 5 Jan 2026
      expect(weekKey(monday)).toBe('2026-01-05');
    });
  });

  describe('parseDateKey', () => {
    it('parses a valid yyyy-mm-dd key', () => {
      const date = parseDateKey('2026-09-28');
      expect(date).not.toBeNull();
      expect(date!.getFullYear()).toBe(2026);
      expect(date!.getMonth()).toBe(8); // 0-based
      expect(date!.getDate()).toBe(28);
    });

    it('returns null for an invalid key', () => {
      expect(parseDateKey('not-a-date')).toBeNull();
      expect(parseDateKey('2026-1-01')).toBeNull();
    });
  });

  describe('addDays', () => {
    it('adds days to a date', () => {
      const date = new Date(2026, 8, 28);
      const result = addDays(date, 7);
      expect(result.getDate()).toBe(5);
      expect(result.getMonth()).toBe(9); // October
    });

    it('subtracts days from a date', () => {
      const date = new Date(2026, 8, 28);
      const result = addDays(date, -7);
      expect(result.getDate()).toBe(21);
      expect(result.getMonth()).toBe(8); // September
    });
  });

  describe('isoWeekday', () => {
    it('returns 1 for Monday', () => {
      const monday = new Date(2026, 8, 28);
      expect(isoWeekday(monday)).toBe(1);
    });

    it('returns 7 for Sunday', () => {
      const sunday = new Date(2026, 9, 4);
      expect(isoWeekday(sunday)).toBe(7);
    });
  });

  describe('startOfDay', () => {
    it('returns midnight for a date with time', () => {
      const date = new Date(2026, 8, 28, 14, 30, 0);
      const result = startOfDay(date);
      expect(result.getHours()).toBe(0);
      expect(result.getMinutes()).toBe(0);
      expect(result.getSeconds()).toBe(0);
    });
  });
});
