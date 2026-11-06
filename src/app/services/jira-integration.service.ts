import { Injectable, InjectionToken, inject } from '@angular/core';
import { createCloudClient, type CloudClient } from 'jira.js';
import type { Worklog } from 'jira.js/cloud';
import type { JiraWorklog } from '../models/domain';
import { mapLimited } from './map-limited';
import { SettingsService } from './settings.service';

const DEFAULT_HOST = 'http://localhost:3000';
const PAGE_SIZE = 50;
/** Worklog property that marks the worklogs this app created. */
const GENERATED_PROPERTY_KEY = 'jira-timesheets';
const GENERATED_PROPERTY_VALUE = { generated: true, version: 1 };
/** User property, one per week, holding copies of the worklogs the app replaced. */
const REPLACED_PROPERTY_PREFIX = 'jira-timesheets.replaced.';
/** Issue lookups in flight at once. */
const MAX_LOOKUPS = 4;
// ADF nodes whose children are inline text rather than blocks.
const INLINE_PARENTS = new Set<unknown>(['paragraph', 'heading', 'codeBlock']);

/**
 * Base URL of the dev-server relay to Jira (proxy.conf.mjs), or null to call Jira directly.
 * Browsers can't call Jira Cloud directly because it sends no CORS headers.
 */
export const JIRA_RELAY_URL = new InjectionToken<string | null>('JIRA_RELAY_URL', {
  factory: () => null,
});

function siteOrigin(host: string | undefined): string {
  const trimmed = host?.trim() ?? '';
  if (trimmed === '') {
    return DEFAULT_HOST;
  }
  try {
    return new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`)
      .origin;
  } catch {
    return trimmed;
  }
}

/** Jira wants yyyy-MM-dd'T'HH:mm:ss.SSSZ (2026-09-28T09:00:00.000+0000), not a trailing "Z". */
function jiraDateTime(date: Date): string {
  return date.toISOString().replace(/Z$/, '+0000');
}

/** Plain text as an Atlassian Document Format document, one paragraph per line. */
function toAdf(text: string) {
  return {
    type: 'doc',
    version: 1,
    content: text.split('\n').map((line) => ({
      type: 'paragraph',
      content: line === '' ? [] : [{ type: 'text', text: line }],
    })),
  };
}

function jqlDate(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function addDays(date: Date, days: number): Date {
  const result = new Date(date);
  result.setDate(result.getDate() + days);
  return result;
}

function httpStatus(error: unknown): number | undefined {
  const status = (error as { status?: unknown } | null)?.status;
  return typeof status === 'number' ? status : undefined;
}

/** The worklogs stored in a week's replaced-worklogs property, skipping anything malformed. */
function parseReplaced(value: unknown): JiraWorklog[] {
  const worklogs = (value as { worklogs?: unknown } | null)?.worklogs;
  if (!Array.isArray(worklogs)) {
    return [];
  }
  return worklogs.flatMap((item): JiraWorklog[] => {
    const { id, issueKey, started, timeSpentSeconds, comment } = (item ?? {}) as Record<
      string,
      unknown
    >;
    const date = typeof started === 'string' ? new Date(started) : null;
    if (
      typeof id !== 'string' ||
      typeof issueKey !== 'string' ||
      date === null ||
      Number.isNaN(date.getTime()) ||
      typeof timeSpentSeconds !== 'number'
    ) {
      return [];
    }
    return [
      {
        id,
        issueKey,
        started: date,
        timeSpentSeconds,
        generated: false,
        ...(typeof comment === 'string' ? { comment } : {}),
      },
    ];
  });
}

@Injectable({ providedIn: 'root' })
export class JiraIntegrationService {
  private readonly relayUrl = inject(JIRA_RELAY_URL);
  private client: CloudClient | null = null;
  private clientKey: string | null = null;
  private accountId: Promise<string> | null = null;

  constructor(private readonly settingsService: SettingsService) {}

  /**
   * The current user's worklogs started in [from, to). Issues are found by searching for the
   * user's worklogs, plus `issueKeys`, since search results can lag behind worklogs just written.
   */
  async fetchMyWorklogs(from: Date, to: Date, issueKeys: string[] = []): Promise<JiraWorklog[]> {
    const [accountId, found] = await Promise.all([
      this.currentAccountId(),
      this.findIssuesWithMyWorklogs(from, to),
    ]);
    const keys = [...new Set([...found, ...issueKeys])];
    const results = await Promise.all(
      keys.map((key) => this.fetchIssueWorklogs(key, from, to, accountId)),
    );
    return results.flat();
  }

  async createWorklog(
    issueKey: string,
    started: string,
    timeSpentSeconds: number,
    comment?: string,
  ): Promise<JiraWorklog> {
    const client = this.getClient();
    const created = await client.issueWorklogs.addWorklog({
      issueIdOrKey: issueKey,
      started: jiraDateTime(new Date(started)),
      timeSpentSeconds,
      // jira.js sends a plain-text comment through API v2, which drops `properties`.
      ...(comment === undefined || comment === '' ? {} : { comment: toAdf(comment) }),
      properties: [{ key: GENERATED_PROPERTY_KEY, value: GENERATED_PROPERTY_VALUE }],
      expand: 'properties',
    });
    return this.toJiraWorklog(issueKey, created);
  }

  async deleteWorklog(issueKey: string, worklogId: string): Promise<void> {
    const client = this.getClient();
    await client.issueWorklogs.deleteWorklog({ issueIdOrKey: issueKey, id: worklogId });
  }

  refreshClient(): void {
    this.client = null;
    this.clientKey = null;
    this.accountId = null;
  }

  /** The current user's time zone from the Jira profile. */
  async getCurrentUserTimeZone(): Promise<string> {
    const client = this.getClient();
    const user = await client.myself.getCurrentUser();
    return user.timeZone ?? '';
  }

  /** The current user's display name and email from the Jira profile. */
  async getCurrentUser(): Promise<{ displayName: string; email: string }> {
    const client = this.getClient();
    const user = await client.myself.getCurrentUser();
    const displayName = typeof user.displayName === 'string' ? user.displayName : undefined;
    const email = typeof user['email'] === 'string' ? user['email'] : undefined;
    return {
      displayName: displayName ?? email ?? 'Unknown',
      email: email ?? '',
    };
  }

  /** Copies of the automatic worklogs that syncs of this week replaced. */
  async fetchReplaced(weekStart: Date): Promise<JiraWorklog[]> {
    const client = this.getClient();
    const accountId = await this.currentAccountId();
    const propertyKey = REPLACED_PROPERTY_PREFIX + jqlDate(weekStart);
    // Check the property exists first: until a sync saves one, reading it would be a 404.
    const { keys = [] } = await client.userProperties.getUserPropertyKeys({ accountId });
    if (!keys.some((key) => key.key === propertyKey)) {
      return [];
    }
    try {
      const property = await client.userProperties.getUserProperty({ accountId, propertyKey });
      return parseReplaced(property.value);
    } catch (error) {
      if (httpStatus(error) === 404) {
        return [];
      }
      throw error;
    }
  }

  /** Adds copies of `worklogs` to this week's replaced worklogs, before they are deleted. */
  async saveReplaced(weekStart: Date, worklogs: JiraWorklog[]): Promise<void> {
    if (worklogs.length === 0) {
      return;
    }
    const merged = new Map(
      (await this.fetchReplaced(weekStart)).map((worklog) => [worklog.id, worklog]),
    );
    for (const worklog of worklogs) {
      merged.set(worklog.id, worklog);
    }
    await this.getClient().userProperties.setUserProperty({
      accountId: await this.currentAccountId(),
      propertyKey: REPLACED_PROPERTY_PREFIX + jqlDate(weekStart),
      body: {
        version: 1,
        worklogs: [...merged.values()].map((worklog) => ({
          id: worklog.id,
          issueKey: worklog.issueKey,
          started: worklog.started.toISOString(),
          timeSpentSeconds: worklog.timeSpentSeconds,
          ...(worklog.comment === undefined ? {} : { comment: worklog.comment }),
        })),
      },
    });
  }

  /**
   * Summaries of the issues you can see, by key, in the order asked. Keys Jira doesn't know, or
   * won't show you, are left out. Each issue is read with a GET: Jira Cloud refused the bulk
   * fetch POST from the browser (403).
   */
  async fetchIssueSummaries(keys: string[]): Promise<Map<string, string>> {
    const client = this.getClient();
    const unique = [...new Set(keys)];
    const found = await mapLimited(unique, MAX_LOOKUPS, async (key) => {
      try {
        const issue = await client.issues.getIssue({ issueIdOrKey: key, fields: ['summary'] });
        const summary = (issue.fields as { summary?: unknown } | undefined)?.summary;
        return [key, typeof summary === 'string' ? summary : key] as const;
      } catch (error) {
        const status = httpStatus(error);
        if (status === 404 || status === 403) {
          return null;
        }
        throw error;
      }
    });
    return new Map(found.filter((entry) => entry !== null));
  }

  private currentAccountId(): Promise<string> {
    // getClient() forgets the account when the credentials change.
    const client = this.getClient();
    this.accountId ??= client.myself.getCurrentUser().then(({ accountId }) => {
      if (accountId === undefined) {
        throw new Error('Jira did not identify the current user');
      }
      return accountId;
    });
    const pending = this.accountId;
    pending.catch(() => {
      if (this.accountId === pending) {
        this.accountId = null;
      }
    });
    return pending;
  }

  private async findIssuesWithMyWorklogs(from: Date, to: Date): Promise<string[]> {
    const client = this.getClient();
    // JQL dates are days in the Jira profile's time zone, so search a day either side; the
    // `started` window in fetchIssueWorklogs makes the exact cut.
    const jql =
      `worklogAuthor = currentUser() AND worklogDate >= "${jqlDate(addDays(from, -1))}"` +
      ` AND worklogDate <= "${jqlDate(addDays(to, 1))}"`;
    const keys: string[] = [];
    let nextPageToken: string | undefined;
    do {
      const page = await client.issueSearch.searchAndReconsileIssuesUsingJql({
        jql,
        fields: ['summary'],
        maxResults: PAGE_SIZE,
        nextPageToken,
      });
      const issues = page.issues ?? [];
      for (const issue of issues) {
        if (issue.key !== undefined) {
          keys.push(issue.key);
        }
      }
      nextPageToken =
        page.isLast !== true && issues.length > 0 ? (page.nextPageToken ?? undefined) : undefined;
    } while (nextPageToken !== undefined);
    return keys;
  }

  private async fetchIssueWorklogs(
    issueKey: string,
    from: Date,
    to: Date,
    accountId: string,
  ): Promise<JiraWorklog[]> {
    const client = this.getClient();
    const worklogs: JiraWorklog[] = [];
    let startAt = 0;
    for (;;) {
      const page = await client.issueWorklogs.getIssueWorklog({
        issueIdOrKey: issueKey,
        startAt,
        maxResults: PAGE_SIZE,
        startedAfter: from.getTime(),
        startedBefore: to.getTime(),
        expand: 'properties',
      });
      const items = page.worklogs ?? [];
      for (const item of items) {
        // Issues are shared: colleagues' time must not count as ours, let alone be deleted.
        if (item.author?.accountId === accountId) {
          worklogs.push(this.toJiraWorklog(issueKey, item));
        }
      }
      const total = page.total ?? startAt + items.length;
      startAt += items.length;
      if (items.length === 0 || startAt >= total) {
        return worklogs;
      }
    }
  }

  private getClient(): CloudClient {
    const credentials = this.settingsService.credentials();
    const site = siteOrigin(credentials?.host);
    const key = credentials === null ? 'default' : `${site}\u0000${credentials.email}`;
    if (this.client !== null && this.clientKey === key) {
      return this.client;
    }
    this.accountId = null;
    this.client = createCloudClient({
      host: this.relayUrl ?? site,
      ...(this.relayUrl === null ? {} : { headers: { 'X-Jira-Host': site } }),
      ...(credentials === null
        ? {}
        : {
            auth: {
              type: 'basic' as const,
              email: credentials.email,
              apiToken: credentials.apiToken,
            },
          }),
    });
    this.clientKey = key;
    return this.client;
  }

  private toJiraWorklog(issueKey: string, worklog: Worklog): JiraWorklog {
    return {
      id: worklog.id ?? '',
      issueKey,
      started: worklog.started instanceof Date ? worklog.started : new Date(worklog.started ?? 0),
      timeSpentSeconds: worklog.timeSpentSeconds ?? 0,
      comment: this.extractComment(worklog.comment),
      generated: (worklog.properties ?? []).some(
        ({ key, value }) =>
          key === GENERATED_PROPERTY_KEY &&
          typeof value === 'object' &&
          value !== null &&
          (value as { generated?: unknown }).generated === true,
      ),
    };
  }

  private extractComment(comment: Worklog['comment']): string | undefined {
    if (comment === undefined) {
      return undefined;
    }
    if (typeof comment === 'string') {
      return comment;
    }
    const text = this.collectText(comment).trim();
    return text === '' ? undefined : text;
  }

  /** Plain text of an Atlassian Document Format node, with blocks on separate lines. */
  private collectText(node: unknown): string {
    if (node === null || typeof node !== 'object') {
      return '';
    }
    const { type, text, content } = node as { type?: unknown; text?: unknown; content?: unknown };
    if (type === 'text') {
      return typeof text === 'string' ? text : '';
    }
    if (type === 'hardBreak') {
      return '\n';
    }
    const children = Array.isArray(content) ? content.map((child) => this.collectText(child)) : [];
    return children.join(INLINE_PARENTS.has(type) ? '' : '\n');
  }
}
