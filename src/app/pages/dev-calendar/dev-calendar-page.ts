import { Component, signal } from '@angular/core';
import {
  WeekCalendarComponent,
  type CalendarItemChange,
  type CalendarRange,
} from '../../components/week-calendar/week-calendar';
import type { CalendarKind, CalendarItem } from '../../components/week-calendar/calendar-types';
import {
  formatTimeOfDay,
  minutesOf,
  weekdayName,
} from '../../components/week-calendar/calendar-geometry';
import type { UserSettings } from '../../models/domain';

/** The mockup's step 4 wizard week, as invented calendar items. */
function stepFourItems(): CalendarItem[] {
  let nextId = 0;
  const at = (
    dayOffset: number,
    start: number,
    end: number,
    kind: CalendarKind,
    issueKey: string,
    title: string,
    extra: Partial<CalendarItem> = {},
  ): CalendarItem => ({
    id: `cal-${++nextId}`,
    issueKey,
    title,
    start: onDay(dayOffset, start),
    end: onDay(dayOffset, end),
    kind,
    ...extra,
  });
  return [
    at(0, 9 * 60, 9 * 60 + 30, 'logged', 'WEB-142', 'Checkout address validation'),
    at(0, 9 * 60 + 30, 9 * 60 + 45, 'logged', 'OPS-12', 'Daily stand-up'),
    at(0, 9 * 60 + 45, 12 * 60 + 45, 'logged', 'WEB-142', 'Checkout address validation'),
    at(0, 13 * 60 + 45, 17 * 60 + 30, 'logged', 'WEB-142', 'Checkout address validation'),
    at(1, 9 * 60, 9 * 60 + 30, 'logged', 'WEB-142', 'Checkout address validation'),
    at(1, 9 * 60 + 30, 9 * 60 + 45, 'logged', 'OPS-12', 'Daily stand-up'),
    at(1, 9 * 60 + 45, 12 * 60 + 45, 'logged', 'WEB-142', 'Checkout address validation'),
    at(1, 13 * 60 + 45, 17 * 60 + 30, 'logged', 'API-87', 'Rate limit headers'),
    at(2, 9 * 60, 9 * 60 + 30, 'logged', 'WEB-151', 'Saved cards list'),
    at(2, 9 * 60 + 30, 9 * 60 + 45, 'logged', 'OPS-12', 'Daily stand-up'),
    at(2, 9 * 60 + 45, 12 * 60 + 45, 'logged', 'WEB-151', 'Saved cards list'),
    at(4, 13 * 60 + 45, 17 * 60 + 30, 'leave', 'LEAVE-1', 'Annual leave', { state: 'new' }),
    at(2, 14 * 60, 15 * 60, 'meeting', 'OPS-12', 'Sprint planning', { state: 'new' }),
    at(3, 9 * 60 + 30, 9 * 60 + 45, 'meeting', 'OPS-12', 'Daily stand-up', { state: 'new' }),
    at(3, 11 * 60, 11 * 60 + 30, 'meeting', 'WEB-151', 'Design review: checkout', { state: 'new' }),
    at(3, 16 * 60, 16 * 60 + 30, 'meeting', 'GEN-1', '1:1 with Sam', { state: 'new' }),
    at(4, 9 * 60 + 30, 9 * 60 + 45, 'meeting', 'OPS-12', 'Daily stand-up', { state: 'new' }),
    at(2, 15 * 60, 16 * 60, 'general', 'TRAIN-3', 'Security training', { state: 'new' }),
    at(3, 14 * 60, 14 * 60 + 30, 'general', 'GEN-1', 'Teams chats', { state: 'new' }),
    at(2, 13 * 60 + 45, 14 * 60, 'ticket', 'WEB-151', 'Saved cards list', {
      state: 'new',
      estimated: true,
    }),
    at(2, 16 * 60, 17 * 60 + 30, 'ticket', 'WEB-151', 'Saved cards list', {
      state: 'new',
      estimated: true,
    }),
    at(3, 9 * 60, 9 * 60 + 30, 'ticket', 'WEB-151', 'Saved cards list', {
      state: 'new',
      estimated: true,
    }),
    at(3, 9 * 60 + 45, 11 * 60, 'ticket', 'WEB-151', 'Saved cards list', { state: 'new' }),
    at(3, 11 * 60 + 30, 12 * 60 + 45, 'ticket', 'WEB-151', 'Saved cards list', { state: 'new' }),
    at(3, 13 * 60 + 45, 14 * 60, 'ticket', 'APP-33', 'Testing: login lockout', { state: 'new' }),
    at(3, 14 * 60 + 30, 15 * 60, 'review', 'API-90', 'Review: acme/api#88', { state: 'new' }),
    at(3, 15 * 60, 16 * 60, 'ticket', 'WEB-151', 'Saved cards list', {
      state: 'new',
      estimated: true,
    }),
    at(3, 16 * 60 + 30, 17 * 60 + 30, 'ticket', 'WEB-151', 'Saved cards list', {
      state: 'new',
      estimated: true,
    }),
    at(4, 9 * 60, 9 * 60 + 30, 'ticket', 'WEB-151', 'Saved cards list', {
      state: 'new',
      estimated: true,
    }),
    at(4, 9 * 60 + 45, 11 * 60 + 45, 'ticket', 'WEB-151', 'Saved cards list', { state: 'new' }),
    at(4, 11 * 60 + 45, 12 * 60 + 45, 'none', 'GEN-1', 'No evidence', { state: 'new' }),
  ];
}

function onDay(dayOffset: number, minutes: number): Date {
  const day = new Date(2026, 10, 2 + dayOffset);
  day.setHours(0, minutes, 0, 0);
  return day;
}

const SETTINGS: UserSettings = {
  startTime: '09:00',
  hoursPerDay: 7.5,
  lunchMinutes: 60,
  workDays: [1, 2, 3, 4, 5],
  allocations: [],
  schedules: [],
  spreadPrefixes: [],
  weekAllocations: {},
  leaveIssueKey: 'LEAVE-1',
  placeholderIssueKey: 'GEN-0',
  githubOrgs: [],
  generalIssueKey: 'GEN-1',
  testerFieldName: 'Tester',
  meetingMappings: [],
  microsoft: { tenantId: '', clientId: '', graphUrl: 'https://graph.microsoft.com/v1.0' },
  theme: 'system',
};

@Component({
  selector: 'app-dev-calendar-page',
  imports: [WeekCalendarComponent],
  template: `
    <main>
      <h1>Calendar showcase</h1>
      <p class="muted">The mockup's step 4 week, read-only:</p>
      <section class="card">
        <app-week-calendar
          [weekStart]="weekStart"
          [items]="items()"
          [settings]="settings"
          [today]="today"
          (itemClicked)="onItemClicked($event)"
        />
      </section>
      <p class="muted">
        The wizard preview: compact, editable and creatable; drag, resize, delete and draw:
      </p>
      <section class="card">
        <app-week-calendar
          [weekStart]="weekStart"
          [items]="items()"
          [settings]="settings"
          [today]="today"
          [compact]="true"
          [editable]="true"
          [creatable]="true"
          (itemClicked)="onItemClicked($event)"
          (itemChanged)="onItemChanged($event)"
          (itemDeleteRequested)="onItemDeleteRequested($event)"
          (rangeSelected)="onRangeSelected($event)"
        />
      </section>
      <pre data-testid="last-change">{{ lastChange() }}</pre>
    </main>
  `,
})
export class DevCalendarPage {
  readonly weekStart = new Date(2026, 10, 2);
  readonly today = new Date(2026, 10, 5);
  readonly settings = SETTINGS;
  readonly items = signal<CalendarItem[]>(
    stepFourItems().map((item) => ({ ...item, editable: true })),
  );
  readonly lastChange = signal('');

  protected onItemClicked(id: string): void {
    const item = this.items().find((candidate) => candidate.id === id);
    this.describe(`itemClicked: ${item?.issueKey ?? id}`);
  }

  protected onItemChanged(change: CalendarItemChange): void {
    this.items.update((items) =>
      items.map((item) =>
        item.id === change.id ? { ...item, start: change.start, end: change.end } : item,
      ),
    );
    const item = this.items().find((candidate) => candidate.id === change.id);
    if (item !== undefined) {
      this.describe(`itemChanged: ${item.issueKey} ${this.time(item)}`);
    }
  }

  protected onItemDeleteRequested(id: string): void {
    this.items.update((items) =>
      items.map((item) => (item.id === id ? { ...item, state: 'deleted' as const } : item)),
    );
    const item = this.items().find((candidate) => candidate.id === id);
    if (item !== undefined) {
      this.describe(`itemDeleteRequested: ${item.issueKey}`);
    }
  }

  protected onRangeSelected(range: CalendarRange): void {
    const item: CalendarItem = {
      id: `drawn-${this.items().length + 1}`,
      issueKey: 'GEN-1',
      title: 'New block',
      start: range.start,
      end: range.end,
      kind: 'none',
      state: 'new',
      editable: true,
    };
    this.items.update((items) => [...items, item]);
    this.describe(
      `rangeSelected: ${weekdayName(range.start)} ${this.time({ start: range.start, end: range.end })}`,
    );
  }

  private describe(message: string): void {
    this.lastChange.set(message);
  }

  private time(item: { start: Date; end: Date }): string {
    return `${formatTimeOfDay(minutesOf(item.start))}–${formatTimeOfDay(minutesOf(item.end))}`;
  }
}
