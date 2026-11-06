import type { CalendarItem } from '../components/week-calendar/calendar-types';
import type { WizardDraft } from './wizard-draft';

/** Applies the times you set by hand (or removals) to a layer's items, by item id. */
export function applyOverrides(
  items: CalendarItem[],
  overrides: WizardDraft['overrides'],
): CalendarItem[] {
  return items.flatMap((item) => {
    const override = overrides[item.id];
    if (override === undefined) return [item];
    if (override === 'deleted') return [];
    return [{ ...item, start: new Date(override.start), end: new Date(override.end) }];
  });
}
