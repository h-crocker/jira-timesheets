import { sameOffsetsAllWeek } from './time-zone';

describe('sameOffsetsAllWeek', () => {
  // A week in summer 2026: Europe/London is on BST (UTC+1) and Europe/Lisbon is on WEST (UTC+1).
  const summerWeek = new Date(2026, 6, 6); // Monday, 6 July 2026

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

  // The week the UK and the EU move their clocks forward: Sunday 29 March 2026 at 01:00 UTC.
  const springForwardWeek = new Date(2026, 2, 23); // Monday, 23 March 2026

  it('returns false when the zones agree most of the week but differ after a clock change', () => {
    // Europe/London moves to UTC+1 on the Sunday; Africa/Abidjan stays on UTC+0. They agree
    // from Monday to early Sunday, then differ.
    expect(sameOffsetsAllWeek('Europe/London', 'Africa/Abidjan', springForwardWeek)).toBe(false);
  });

  it('returns true when both zones change their clocks at the same moment', () => {
    // Europe/London and Europe/Lisbon both move from UTC+0 to UTC+1 at 01:00 UTC on the Sunday.
    expect(sameOffsetsAllWeek('Europe/London', 'Europe/Lisbon', springForwardWeek)).toBe(true);
  });

  it('returns false when zones differ at some point in the week', () => {
    // Europe/London (UTC+0 in Jan, UTC+1 in Jul) and Pacific/Kiritimati (always UTC+14) differ.
    expect(sameOffsetsAllWeek('Europe/London', 'Pacific/Kiritimati', winterWeek)).toBe(false);
  });
});
