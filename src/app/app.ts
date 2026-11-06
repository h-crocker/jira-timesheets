import { Component, computed, effect, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, ParamMap, Router, RouterOutlet } from '@angular/router';
import { WeekNavComponent } from './components/week-nav/week-nav';
import { Icon } from './components/icon/icon';
import { applyTheme } from './services/theme';
import type { JiraCredentials, JiraWorklog } from './models/domain';
import { JiraIntegrationService } from './services/jira-integration.service';
import { parseDateKey, startOfWeek, weekKey } from './services/schedule-time';
import { SettingsService } from './services/settings.service';
import { WeekCache } from './services/week-cache';
import { timesheetTable } from './services/timesheet-table';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const EMPTY_PARAM_MAP: ParamMap = {
  get: () => null,
  getAll: () => [],
  has: () => false,
  keys: [],
};

function formatWeekLabel(weekStart: Date): string {
  const end = new Date(weekStart.getTime() + 6 * 24 * 60 * 60 * 1000);
  const day = (date: Date) => `${MONTHS[date.getMonth()]} ${date.getDate()}`;
  return `${day(weekStart)} – ${day(end)}`;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Unexpected error';
}

@Component({
  selector: 'app-root',
  imports: [WeekNavComponent, Icon, RouterOutlet],
  styleUrl: './app.scss',
  templateUrl: './app.html',
})
export class App {
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly settingsService = inject(SettingsService);
  private readonly jira = inject(JiraIntegrationService);
  private readonly weekCache = inject(WeekCache);

  readonly credentials = this.settingsService.credentials;
  readonly loading = this.weekCache.loading;
  readonly error = this.weekCache.error;
  readonly worklogs = this.weekCache.worklogs;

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

  readonly weekLabel = computed(() => formatWeekLabel(this.weekStart()));

  /** The copied state for the Copy button. */
  readonly copied = signal(false);

  constructor() {
    // Apply the theme.
    effect(() => {
      applyTheme(this.settingsService.settings().theme, document.documentElement);
    });

    // Load the week's worklogs when the week or credentials change.
    // No credentials: clear any stale error and don't fire a request.
    effect(() => {
      const week = this.weekStart();
      const credentials = this.credentials();
      if (credentials === null) {
        this.weekCache.error.set(null);
        return;
      }
      void this.weekCache.loadWeek(week, this.jira, credentials);
    });
  }

  protected onWeekChange(week: Date): void {
    const key = weekKey(week);
    this.router.navigate(['', { queryParams: { week: key } }]);
  }

  protected async copyTimesheet(): Promise<void> {
    const worklogs = this.worklogs();
    const weekStart = this.weekStart();
    const weekLabel = this.weekLabel();
    const table = timesheetTable(worklogs, weekStart, weekLabel);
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
      this.copied.set(true);
      setTimeout(() => this.copied.set(false), 2000);
    } catch (error) {
      this.copied.set(false);
    }
  }

  protected retry(): void {
    void this.weekCache.retry(this.jira, this.credentials());
  }
}
