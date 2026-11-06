/**
 * Whether two time zones have the same UTC offset for every 15 minutes of the week
 * starting at `weekStart` (a Monday).
 */
export function sameOffsetsAllWeek(zoneA: string, zoneB: string, weekStart: Date): boolean {
  const start = weekStart.getTime();
  const end = start + 7 * 24 * 60 * 60 * 1000;
  for (let time = start; time < end; time += 15 * 60 * 1000) {
    if (utcOffset(time, zoneA) !== utcOffset(time, zoneB)) {
      return false;
    }
  }
  return true;
}

/** The UTC offset in milliseconds for a given time in a given time zone. */
function utcOffset(time: number, timeZone: string): number {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  const parts = formatter.formatToParts(new Date(time));
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  const year = get('year');
  const month = get('month');
  const day = get('day');
  const hour = get('hour') % 24;
  const minute = get('minute');
  const second = get('second');
  const localAsUtc = Date.UTC(year, month - 1, day, hour, minute, second);
  return localAsUtc - time;
}
