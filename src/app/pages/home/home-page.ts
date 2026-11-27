import {
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  linkedSignal,
  signal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { Dialog } from '../../components/dialog/dialog';
import { Icon } from '../../components/icon/icon';
import { WeekCalendarComponent } from '../../components/week-calendar/week-calendar';
import { WeekNavComponent } from '../../components/week-nav/week-nav';
import { formatWeekLabel } from '../../components/week-nav/week-label';
import { WeekSummaryComponent } from '../../components/week-summary/week-summary';
import type { CalendarItem } from '../../components/week-calendar/calendar-types';
import type { JiraCredentials, JiraWorklog } from '../../models/domain';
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
import { timesheetTable } from '../../services/timesheet-table';
import { WeekCache } from '../../services/week-cache';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MINUTE = 60_000;

interface TimeZoneBanner {
  browserTz: string;
  jiraTz: string;
  same: boolean;
}

/** The Monday a `?week=` value names, or this week's. */
function weekFromParam(param: string | null): Date {
  const date = param === null ? null : parseDateKey(param);
  return date ?? startOfWeek(new Date());
}

/** `<host>/browse/<key>` on the Jira site, whether or not the saved host has a scheme. */
function browseUrl(credentials: JiraCredentials, issueKey: string): string {
  const host = credentials.host.trim().replace(/\/+$/, '');
  const site = /^https?:\/\//i.test(host) ? host : `https://${host}`;
  return `${site}/browse/${encodeURIComponent(issueKey)}`;
}

@Component({
  selector: 'app-home-page',
  imports: [WeekCalendarComponent, WeekNavComponent, WeekSummaryComponent, Dialog, Icon],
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
  readonly settings = this.settingsService.settings;
  readonly worklogs = this.weekCache.worklogs;
  readonly loading = this.weekCache.loading;
  readonly error = this.weekCache.error;

  private readonly queryParams = toSignal(this.route.queryParamMap);

  /**
   * The week on show. It follows `?week=`, but a click sets it at once rather than waiting for
   * the navigation, so clicking ‹ five times quickly moves five weeks.
   */
  readonly weekStart = linkedSignal(() => weekFromParam(this.queryParams()?.get('week') ?? null));

  readonly weekLabel = computed(() => formatWeekLabel(this.weekStart(), this.settings().workDays));

  /** Issue summaries by key, for the calendar and the details dialog. */
  private readonly summaries = signal<ReadonlyMap<string, string>>(new Map());
  private readonly summariesRequested = new Set<string>();
  private summariesFor: JiraCredentials | null | undefined = undefined;

  /** The worklogs as calendar items: "KEY Summary". */
  readonly calendarItems = computed<CalendarItem[]>(() => {
    const summaries = this.summaries();
    return this.worklogs().map((worklog) => ({
      id: worklog.id,
      issueKey: worklog.issueKey,
      title: summaries.get(worklog.issueKey) ?? '',
      start: worklog.started,
      end: new Date(worklog.started.getTime() + worklog.timeSpentSeconds * 1000),
      kind: 'logged' as const,
    }));
  });

  /** A day's hours, in minutes. */
  readonly dayTargetMinutes = computed(() => targetMinutes(this.settings()));

  /** The week's hours, in minutes: a day's hours on every working day. */
  readonly weekTargetMinutes = computed(
    () => this.dayTargetMinutes() * this.settings().workDays.length,
  );

  /** The day totals for the week summary. */
  readonly calendarDays = computed(() => {
    const days = visibleDays(this.calendarItems(), this.settings(), this.weekStart());
    return dayTotals(this.calendarItems(), days, this.dayTargetMinutes());
  });

  /** Now, moved on every minute so the calendar's today and "now" line keep up. */
  readonly today = signal(new Date());

  /** The worklog shown in the details dialog. */
  readonly selectedWorklog = signal<JiraWorklog | null>(null);
  readonly dialogOpen = computed(() => this.selectedWorklog() !== null);

  readonly selectedSummary = computed(() => {
    const worklog = this.selectedWorklog();
    return worklog === null ? '' : (this.summaries().get(worklog.issueKey) ?? '');
  });

  /** The selected worklog's day and time range, e.g. "Mon 28 Sep, 09:00–10:30". */
  readonly selectedWhen = computed(() => {
    const worklog = this.selectedWorklog();
    if (worklog === null) return '';
    const start = worklog.started;
    const end = new Date(start.getTime() + worklog.timeSpentSeconds * 1000);
    const day = `${weekdayName(start)} ${start.getDate()} ${MONTHS[start.getMonth()]}`;
    return `${day}, ${formatTimeOfDay(minutesOf(start))}–${formatTimeOfDay(minutesOf(end))}`;
  });

  readonly selectedDuration = computed(() => {
    const worklog = this.selectedWorklog();
    return worklog === null ? '' : formatDuration(Math.round(worklog.timeSpentSeconds / 60));
  });

  /** The "Open in Jira" link. */
  readonly jiraBrowseUrl = computed(() => {
    const worklog = this.selectedWorklog();
    const credentials = this.credentials();
    return worklog === null || credentials === null ? '' : browseUrl(credentials, worklog.issueKey);
  });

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
    const same = sameOffsetsAllWeek(jiraTz, browserTz, this.weekStart());
    return { browserTz, jiraTz, same };
  });

  /** "Copied" shows on the Copy button for a moment after copying. */
  readonly copied = signal(false);

  constructor() {
    const timer = setInterval(() => this.today.set(new Date()), MINUTE);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));

    // Load the week's worklogs when the week or the credentials change. Without credentials
    // nothing is read and no stale error shows.
    effect(() => {
      const week = this.weekStart();
      const credentials = this.credentials();
      if (credentials === null) {
        this.weekCache.error.set(null);
        return;
      }
      void this.weekCache.loadWeek(week, this.jira, credentials);
    });

    // Read the summaries of issues not seen yet. New credentials may see different issues, so
    // they start again.
    effect(() => {
      const credentials = this.credentials();
      if (credentials !== this.summariesFor) {
        this.summariesFor = credentials;
        this.summariesRequested.clear();
        this.summaries.set(new Map());
      }
      if (credentials === null) return;
      const missing = [...new Set(this.worklogs().map((worklog) => worklog.issueKey))].filter(
        (key) => !this.summariesRequested.has(key),
      );
      if (missing.length === 0) return;
      missing.forEach((key) => this.summariesRequested.add(key));
      void this.jira
        .fetchIssueSummaries(missing)
        .then((found) => {
          if (this.summariesFor !== credentials) return;
          this.summaries.update((known) => new Map([...known, ...found]));
        })
        .catch(() => missing.forEach((key) => this.summariesRequested.delete(key)));
    });

    // Load the Jira time zone when credentials are available.
    effect(() => {
      const credentials = this.credentials();
      if (credentials === null) {
        this.jiraTimeZone.set(null);
        return;
      }
      void this.jira
        .getCurrentUserTimeZone()
        .then((tz) => this.jiraTimeZone.set(tz))
        .catch(() => this.jiraTimeZone.set(null));
    });
  }

  protected onWeekChange(week: Date): void {
    this.weekStart.set(week);
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { week: weekKey(week) },
    });
  }

  protected retry(): void {
    void this.weekCache.retry(this.jira, this.credentials());
  }

  protected async copyTimesheet(): Promise<void> {
    const table = timesheetTable(this.worklogs(), this.weekStart(), this.weekLabel());
    try {
      const clipboard = navigator.clipboard;
      if (typeof ClipboardItem !== 'undefined' && typeof clipboard.write === 'function') {
        await clipboard.write([
          new ClipboardItem({
            'text/html': new Blob([table.html], { type: 'text/html' }),
            'text/plain': new Blob([table.text], { type: 'text/plain' }),
          }),
        ]);
      } else {
        await clipboard.writeText(table.text);
      }
    } catch {
      // Neither the mockup nor design.md has wording for a failed copy, so the button just
      // doesn't say "Copied".
      return;
    }
    this.copied.set(true);
    setTimeout(() => this.copied.set(false), 2000);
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
    void this.router.navigate(['/week', weekKey(this.weekStart()), 'timesheet']);
  }

  /** The Schedule page, coming back to this week. */
  protected openSchedule(): void {
    void this.router.navigate(['/schedule'], { queryParams: { week: weekKey(this.weekStart()) } });
  }

  protected openSettings(): void {
    this.settingsService.settingsOpen.set(true);
  }
}
