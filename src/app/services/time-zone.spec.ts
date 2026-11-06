import { sameOffsetsAllWeek } from './time-zone';

describe('sameOffsetsAllWeek', () => {
  // A week in summer 2026: Europe/London is on BST (UTC+1) and Europe/Lisbon is on WEST (UTC+1).
  const summerWeek = new Date(2026, 6, 1); // Monday, 1 July 2026

  // A week in winter 2026: both are on UTC+0.
  const winterWeek = new Date(2026, 0, 5); // Monday, 5 January 2026

  it('returns true when both zones have the same offset all week', () => {
    // Europe/London and Europe/Lisbon are both UTC+0 in winter.
    expect(sameOffsetsAllWeek('Europe/London', 'Europe/Lisbon', winterWeek)).toBe(true);
    // Both are UTC+1 in summer (BST/WEST).
    expect(sameOffsetsAllWeek('Europe/London', 'Europe/Lisbon', summerWeek)).toBe(true);
  });

  it('returns false for zones that are always different', () => {
    // Europe/London (UTC+0/+1) and America/New_York (UTC-5/-4) are never the same.
    expect(sameOffsetsAllWeek('Europe/London', 'America/New_York', winterWeek)).toBe(false);
    expect(sameOffsetsAllWeek('Europe/London', 'America/New_York', summerWeek)).toBe(false);
  });

  it('returns true for the same zone', () => {
    expect(sameOffsetsAllWeek('Europe/London', 'Europe/London', summerWeek)).toBe(true);
  });

  // The phase spec: Europe/London vs Europe/Lisbon in a 2026 week: true;
  // Europe/London vs America/New_York: false.
  it('matches the phase spec examples', () => {
    expect(sameOffsetsAllWeek('Europe/London', 'Europe/Lisbon', winterWeek)).toBe(true);
    expect(sameOffsetsAllWeek('Europe/London', 'America/New_York', winterWeek)).toBe(false);
  });

  it('returns false when zones differ at some point in the week', () => {
    // Europe/London (UTC+0 in Jan, UTC+1 in Jul) and Pacific/Kiritimati (always UTC+14) differ.
    expect(sameOffsetsAllWeek('Europe/London', 'Pacific/Kiritimati', winterWeek)).toBe(false);
  });
});
