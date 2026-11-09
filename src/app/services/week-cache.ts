import { Injectable, signal } from '@angular/core';
import type { JiraCredentials, JiraWorklog } from '../models/domain';
import { JiraIntegrationService } from './jira-integration.service';
import { addDays, parseDateKey, weekKey } from './schedule-time';

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Unexpected error';
}

/**
 * Caches worklogs per week key and credentials. A cached week is shown at once and
 * refreshed in the background. Navigating away cancels the previous week's request
 * (stale results are ignored).
 */
@Injectable({ providedIn: 'root' })
export class WeekCache {
  readonly worklogs = signal<JiraWorklog[]>([]);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly weekKey = signal('');

  private cache = new Map<string, JiraWorklog[]>();
  private credentialsKey = '';
  private requestCounter = 0;

  /**
   * Loads the worklogs for the week starting at `weekStart`. A cached week is shown at once
   * and refreshed in the background.
   */
  async loadWeek(
    weekStart: Date,
    jira: JiraIntegrationService,
    credentials: JiraCredentials | null,
  ): Promise<void> {
    const key = weekKey(weekStart);
    this.weekKey.set(key);
    this.error.set(null);

    const credKey =
      credentials === null
        ? 'none'
        : `${credentials.email}\u0000${credentials.host}\u0000${credentials.apiToken}`;
    if (credKey !== this.credentialsKey) {
      this.cache.clear();
      this.credentialsKey = credKey;
    }

    const cached = this.cache.get(key);
    if (cached !== undefined) {
      this.worklogs.set(cached);
      this.loading.set(false);
      void this.refresh(weekStart, jira, key);
      return;
    }

    this.loading.set(true);
    const request = ++this.requestCounter;
    try {
      const worklogs = await jira.fetchMyWorklogs(weekStart, addDays(weekStart, 7), []);
      if (request !== this.requestCounter) return;
      this.cache.set(key, worklogs);
      this.worklogs.set(worklogs);
      this.loading.set(false);
    } catch (error) {
      if (request !== this.requestCounter) return;
      this.error.set(`Could not load worklogs: ${errorMessage(error)}`);
      this.loading.set(false);
    }
  }

  /** Forgets a week, so the next load reads Jira before showing it (after saving). */
  forget(weekStart: Date): void {
    this.cache.delete(weekKey(weekStart));
  }

  /** Clears the error and reloads the current week. */
  async retry(jira: JiraIntegrationService, credentials: JiraCredentials | null): Promise<void> {
    const key = this.weekKey();
    const weekStart = parseDateKey(key);
    if (weekStart === null) return;
    // Force a reload by clearing the cache entry.
    this.cache.delete(key);
    await this.loadWeek(weekStart, jira, credentials);
  }

  private async refresh(weekStart: Date, jira: JiraIntegrationService, key: string): Promise<void> {
    const request = ++this.requestCounter;
    try {
      const worklogs = await jira.fetchMyWorklogs(weekStart, addDays(weekStart, 7), []);
      if (request !== this.requestCounter) return;
      this.cache.set(key, worklogs);
      if (this.weekKey() === key) {
        this.worklogs.set(worklogs);
      }
    } catch {
      // Background refresh failure is silent.
    }
  }
}
