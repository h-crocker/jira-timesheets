import { Component, computed, effect, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, ParamMap, Router } from '@angular/router';
import { Dialog } from '../../components/dialog/dialog';
import { Icon } from '../../components/icon/icon';
import { WeekCalendarComponent } from '../../components/week-calendar/week-calendar';
import { WeekSummaryComponent } from '../../components/week-summary/week-summary';
import type { CalendarItem } from '../../components/week-calendar/calendar-types';
import type { JiraWorklog } from '../../models/domain';
import {
  dayTotals,
  formatDuration,
  formatTimeOfDay,
  minutesOf,
  targetMinutes,
  visibleDays,
  weekdayName,
} from '../../components/week-calendar/calendar-geometry';
import { JiraIntegrationService } from '../../services/jira-integration.service';
import { parseDateKey, startOfWeek, weekKey } from '../../services/schedule-time';
import { SettingsService } from '../../services/settings.service';
import { sameOffsetsAllWeek } from '../../services/time-zone';
import { WeekCache } from '../../services/week-cache';

interface TimeZoneBanner {
  browserTz: string;
  jiraTz: string;
  same: boolean;
}

const EMPTY_PARAM_MAP: ParamMap = {
  get: () => null,
  getAll: () => [],
  has: () => false,
  keys: [],
};

@Component({
  selector: 'app-home-page',
  imports: [WeekCalendarComponent, WeekSummaryComponent, Dialog, Icon],
  templateUrl: './home-page.html',
  styleUrl: './home-page.scss',
})
export class HomePage {
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly weekCache = inject(WeekCache);
  private readonly settingsService = inject(SettingsService);
  private readonly jira = inject(JiraIntegrationService);

  readonly credentials = this.settingsService.credentials;
  readonly worklogs = this.weekCache.worklogs;
  readonly loading = this.weekCache.loading;
  readonly error = this.weekCache.error;

  /** The current week, from the URL query parameter or this week. */
  readonly queryParams = toSignal(this.route.queryParamMap, {
    initialValue: EMPTY_PARAM_MAP,
  });

  readonly weekStart = computed(() => {
    const param = this.queryParams()?.get('week') ?? null;
    if (param !== null) {
      const date = parseDateKey(param);
      if (date !== null) return date;
    }
    return startOfWeek(new Date());
  });

  /** The worklogs as calendar items. */
  readonly calendarItems = computed<CalendarItem[]>(() =>
    this.worklogs().map((worklog) => ({
      id: worklog.id,
      issueKey: worklog.issueKey,
      title: worklog.comment ?? worklog.issueKey,
      start: worklog.started,
      end: new Date(worklog.started.getTime() + worklog.timeSpentSeconds * 1000),
      kind: 'logged' as const,
    })),
  );

  /** The settings for the calendar. */
  readonly calendarSettings = this.settingsService.settings;

  /** The day totals for the week summary. */
  readonly calendarDays = computed(() => {
    const days = visibleDays(this.calendarItems(), this.calendarSettings(), this.weekStart());
    return dayTotals(this.calendarItems(), days, targetMinutes(this.calendarSettings()));
  });

  /** The target minutes for the week summary. */
  readonly calendarTargetMinutes = computed(() => targetMinutes(this.calendarSettings()));

  /** Today's date for the calendar. */
  readonly today = computed(() => new Date());

  /** The selected worklog for the details dialog. */
  readonly selectedWorklog = signal<JiraWorklog | null>(null);
  readonly dialogOpen = computed(() => this.selectedWorklog() !== null);

  /** The Jira profile's time zone. */
  readonly jiraTimeZone = signal<string | null>(null);

  /** The browser's time zone. */
  readonly browserTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

  /** The time zone banner, if the zones differ. */
  readonly timeZoneBanner = computed<TimeZoneBanner | null>(() => {
    const jiraTz = this.jiraTimeZone();
    if (jiraTz === null || jiraTz === '') return null;
    const browserTz = this.browserTimeZone;
    if (jiraTz === browserTz) return null;
    const weekStart = this.weekStart();
    const same = sameOffsetsAllWeek(jiraTz, browserTz, weekStart);
    return { browserTz, jiraTz, same };
  });

  /** The URL for "Open in Jira". */
  readonly jiraBrowseUrl = computed(() => {
    const worklog = this.selectedWorklog();
    const credentials = this.credentials();
    if (worklog === null || credentials === null) return '';
    const host = credentials.host.replace(/^https?:\/\//, '');
    return `https://${host}/browse/${worklog.issueKey}`;
  });

  constructor() {
    // Load the Jira time zone when credentials are available.
    effect(() => {
      const credentials = this.credentials();
      if (credentials === null) {
        this.jiraTimeZone.set(null);
        return;
      }
      void this.jira
        .getCurrentUserTimeZone()
        .then((tz) => {
          this.jiraTimeZone.set(tz);
        })
        .catch(() => {
          this.jiraTimeZone.set(null);
        });
    });
  }

  protected onItemClicked(id: string): void {
    const worklog = this.worklogs().find((w) => w.id === id);
    if (worklog !== undefined) {
      this.selectedWorklog.set(worklog);
    }
  }

  protected onDialogClosed(): void {
    this.selectedWorklog.set(null);
  }

  protected startTimesheet(): void {
    const key = weekKey(this.weekStart());
    this.router.navigate([`/week/${key}/timesheet`]);
  }

  protected openSettings(): void {
    this.settingsService.settingsOpen.set(true);
  }

  /** The selected worklog's day and time, for the details dialog. */
  readonly selectedDayTime = computed(() => {
    const worklog = this.selectedWorklog();
    if (worklog === null) return '';
    const day = worklog.started;
    const time = formatTimeOfDay(minutesOf(day));
    return `${weekdayName(day)} ${time}`;
  });

  /** The selected worklog's duration, for the details dialog. */
  readonly selectedDuration = computed(() => {
    const worklog = this.selectedWorklog();
    if (worklog === null) return '';
    return formatDuration(worklog.timeSpentSeconds / 60);
  });
}
