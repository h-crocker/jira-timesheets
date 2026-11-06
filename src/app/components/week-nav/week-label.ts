const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONDAY_TO_FRIDAY = [1, 2, 3, 4, 5];

function addDays(date: Date, days: number): Date {
  const result = new Date(date.getTime());
  result.setDate(result.getDate() + days);
  return result;
}

/**
 * The week as design.md writes it, e.g. `2 – 6 Nov 2026`: the first to the last working day
 * (1 = Monday … 7 = Sunday), naming the month and year only where they change.
 */
export function formatWeekLabel(weekStart: Date, workDays: readonly number[]): string {
  const days = [...(workDays.length > 0 ? workDays : MONDAY_TO_FRIDAY)].sort((a, b) => a - b);
  const first = addDays(weekStart, days[0] - 1);
  const last = addDays(weekStart, days[days.length - 1] - 1);
  const full = (date: Date) => `${date.getDate()} ${MONTHS[date.getMonth()]} ${date.getFullYear()}`;
  if (first.getTime() === last.getTime()) {
    return full(first);
  }
  if (first.getFullYear() !== last.getFullYear()) {
    return `${full(first)} – ${full(last)}`;
  }
  if (first.getMonth() !== last.getMonth()) {
    return `${first.getDate()} ${MONTHS[first.getMonth()]} – ${full(last)}`;
  }
  return `${first.getDate()} – ${full(last)}`;
}
