import { Injectable, InjectionToken, inject } from '@angular/core';
import {
  createCloudClient,
  isApiError,
  isNetworkError,
  isRateLimitError,
  type CloudClient,
} from 'jira.js';
import type { Worklog } from 'jira.js/cloud';
import { evidenceFromJira } from '../estimation/evidence-from-jira';
import type { Evidence } from '../estimation/types';
import type {
  ChangelogEntry,
  InProgressIssue,
  JiraComment,
  JiraProfile,
  JiraStatus,
  JiraWorklog,
  TouchedIssue,
} from '../models/domain';
import { mapLimited } from './map-limited';
import { JiraWriteError, type WorklogWriter } from './save-queue';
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
/** Every write leaves the issue's estimate alone and emails nobody (D22). */
const SAFE_WRITE = { adjustEstimate: 'leave', notifyUsers: false } as const;
/** Fields read for each issue found by fetchTouchedIssues. */
const TOUCHED_FIELDS = ['summary', 'status', 'assignee', 'created'];
const STATUS_CATEGORIES = new Set<unknown>(['new', 'indeterminate', 'done']);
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

/** Jira's errorMessages and errors from an error body, joined with "; ". */
function jiraMessages(body: unknown): string {
  if (body === null || typeof body !== 'object') {
    return '';
  }
  const { errorMessages, errors } = body as { errorMessages?: unknown; errors?: unknown };
  const messages = Array.isArray(errorMessages) ? errorMessages : [];
  const fieldErrors = errors !== null && typeof errors === 'object' ? Object.values(errors) : [];
  return [...messages, ...fieldErrors]
    .filter((message): message is string => typeof message === 'string' && message !== '')
    .join('; ');
}

/** Any error from a jira.js write, as the JiraWriteError the save queue understands. */
function toWriteError(error: unknown): JiraWriteError {
  if (isApiError(error)) {
    const retryAfterMs = isRateLimitError(error) ? error.retryAfterMs : undefined;
    return new JiraWriteError(
      jiraMessages(error.body) || error.statusText || `Jira answered ${error.status}`,
      error.status,
      retryAfterMs === undefined ? null : retryAfterMs / 1000,
    );
  }
  const message = error instanceof Error ? error.message : String(error);
  // Only a request that never got an answer is retried (status null). Anything else failed for a
  // reason a retry won't fix, and a retried create Jira may already have accepted would duplicate
  // the worklog, so it gets status 0: recorded as failed, never retried.
  return new JiraWriteError(message, isNetworkError(error) ? null : 0, null);
}

async function asWriteError(write: Promise<unknown>): Promise<void> {
  try {
    await write;
  } catch (error) {
    throw toWriteError(error);
  }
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

function asDate(value: unknown): Date | undefined {
  const date =
    value instanceof Date ? value : typeof value === 'string' ? new Date(value) : undefined;
  return date === undefined || Number.isNaN(date.getTime()) ? undefined : date;
}

function accountIdOf(user: unknown): string | undefined {
  const accountId = (user as { accountId?: unknown } | null | undefined)?.accountId;
  return typeof accountId === 'string' ? accountId : undefined;
}

/** `cf[10050]` for `customfield_10050`; null for a field JQL can't name that way. */
function customFieldClause(fieldId: string): string | null {
  const match = fieldId.match(/^customfield_(\d+)$/);
  return match === null ? null : `cf[${match[1]}]`;
}

function toTouchedIssue(
  issue: { key?: string; fields?: Record<string, unknown> },
  testerFieldId: string | null,
): TouchedIssue | null {
  if (issue.key === undefined) {
    return null;
  }
  const fields = issue.fields ?? {};
  const status = fields['status'] as { id?: unknown; name?: unknown } | null | undefined;
  const summary = fields['summary'];
  const created = asDate(fields['created']);
  const assigneeAccountId = accountIdOf(fields['assignee']);
  const testerAccountId = testerFieldId === null ? undefined : accountIdOf(fields[testerFieldId]);
  return {
    key: issue.key,
    summary: typeof summary === 'string' ? summary : issue.key,
    ...(typeof status?.id === 'string' ? { statusId: status.id } : {}),
    ...(typeof status?.name === 'string' ? { statusName: status.name } : {}),
    ...(assigneeAccountId === undefined ? {} : { assigneeAccountId }),
    ...(created === undefined ? {} : { created }),
    ...(testerAccountId === undefined ? {} : { testerAccountId }),
  };
}

@Injectable({ providedIn: 'root' })
export class JiraIntegrationService {
  private readonly relayUrl = inject(JIRA_RELAY_URL);
  private client: CloudClient | null = null;
  private clientKey: string | null = null;
  private profile: Promise<JiraProfile> | null = null;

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
      // jira.js sends a plain-text comment through API v2, which drops `properties` and the
      // query parameters.
      ...(comment === undefined || comment === '' ? {} : { comment: toAdf(comment) }),
      properties: [{ key: GENERATED_PROPERTY_KEY, value: GENERATED_PROPERTY_VALUE }],
      expand: 'properties',
      ...SAFE_WRITE,
    });
    return this.toJiraWorklog(issueKey, created);
  }

  /** Moves or resizes a worklog. Without a comment, the worklog keeps the one it has. */
  async updateWorklog(
    issueKey: string,
    worklogId: string,
    started: Date,
    timeSpentSeconds: number,
    comment?: string,
  ): Promise<JiraWorklog> {
    const client = this.getClient();
    const updated = await client.issueWorklogs.updateWorklog({
      issueIdOrKey: issueKey,
      id: worklogId,
      // An ADF comment, as for createWorklog: a plain-text one would go through API v2.
      body: {
        started: jiraDateTime(started),
        timeSpentSeconds,
        ...(comment === undefined || comment === '' ? {} : { comment: toAdf(comment) }),
      },
      expand: 'properties',
      ...SAFE_WRITE,
    });
    return this.toJiraWorklog(issueKey, updated);
  }

  async deleteWorklog(issueKey: string, worklogId: string): Promise<void> {
    const client = this.getClient();
    await client.issueWorklogs.deleteWorklog({
      issueIdOrKey: issueKey,
      id: worklogId,
      ...SAFE_WRITE,
    });
  }

  /** The three worklog writes, throwing JiraWriteError, for saveChanges. */
  worklogWriter(): WorklogWriter {
    return {
      create: (change) =>
        asWriteError(
          this.createWorklog(
            change.issueKey,
            change.started.toISOString(),
            change.timeSpentSeconds,
            change.comment,
          ),
        ),
      update: (change) =>
        asWriteError(
          this.updateWorklog(
            change.issueKey,
            change.worklogId,
            change.started,
            change.timeSpentSeconds,
            change.comment,
          ),
        ),
      delete: (change) => asWriteError(this.deleteWorklog(change.issueKey, change.worklogId)),
    };
  }

  refreshClient(): void {
    this.client = null;
    this.clientKey = null;
    this.profile = null;
  }

  /** The current user from `/myself`, read once per set of credentials. */
  fetchProfile(): Promise<JiraProfile> {
    // getClient() forgets the profile when the credentials change.
    const client = this.getClient();
    this.profile ??= client.myself.getCurrentUser().then((user) => {
      if (user.accountId === undefined) {
        throw new Error('Jira did not identify the current user');
      }
      return {
        accountId: user.accountId,
        displayName: user.displayName ?? '',
        timeZone: user.timeZone ?? '',
      };
    });
    const pending = this.profile;
    pending.catch(() => {
      if (this.profile === pending) {
        this.profile = null;
      }
    });
    return pending;
  }

  /** Every status, by id, with its category. Statuses with no category are left out. */
  async fetchStatuses(): Promise<Map<string, JiraStatus>> {
    const statuses = await this.getClient().workflowStatuses.getStatuses();
    const byId = new Map<string, JiraStatus>();
    for (const status of statuses) {
      const category = status.statusCategory?.key;
      if (status.id !== undefined && STATUS_CATEGORIES.has(category)) {
        byId.set(status.id, {
          name: status.name ?? status.id,
          category: category as JiraStatus['category'],
        });
      }
    }
    return byId;
  }

  /** The id of the field with this name, ignoring case, or null when there is none. */
  async findFieldId(name: string): Promise<string | null> {
    const wanted = name.trim().toLowerCase();
    if (wanted === '') {
      return null;
    }
    const fields = await this.getClient().issueFields.getFields();
    const field = fields.find((candidate) => candidate.name?.trim().toLowerCase() === wanted);
    return field?.id ?? null;
  }

  /**
   * Issues you changed or commented on (D9), logged work on, or test (D8) between the two days,
   * in one search.
   */
  async fetchTouchedIssues(from: Date, to: Date): Promise<TouchedIssue[]> {
    const [{ accountId }, testerFieldId] = await Promise.all([
      this.fetchProfile(),
      this.findFieldId(this.settingsService.settings().testerFieldName),
    ]);
    // JQL dates are read in the Jira profile's zone, which can differ from the browser's: widen by
    // a day each side (the mapper keeps only [from, to) itself).
    const start = jqlDate(addDays(from, -1));
    const end = jqlDate(addDays(to, 1));
    const testerClause = testerFieldId === null ? null : customFieldClause(testerFieldId);
    const jql =
      `issue in updatedBy("${accountId}", "${start}", "${end}")` +
      ` OR (worklogAuthor = currentUser() AND worklogDate >= "${start}" AND worklogDate <= "${end}")` +
      (testerClause === null
        ? ''
        : ` OR (${testerClause} = currentUser() AND updated >= "${start}")`);
    const fields =
      testerClause === null || testerFieldId === null
        ? TOUCHED_FIELDS
        : [...TOUCHED_FIELDS, testerFieldId];
    const issues = await this.searchAll(jql, fields);
    return issues
      .map((issue) => toTouchedIssue(issue, testerClause === null ? null : testerFieldId))
      .filter((issue) => issue !== null);
  }

  /** Every change in the issue's changelog, oldest first. */
  async fetchChangelog(key: string): Promise<ChangelogEntry[]> {
    const client = this.getClient();
    const entries: ChangelogEntry[] = [];
    let startAt = 0;
    for (;;) {
      const page = await client.issues.getChangeLogs({
        issueIdOrKey: key,
        startAt,
        maxResults: PAGE_SIZE,
      });
      for (const history of page.values) {
        if (history.id !== undefined && history.created !== undefined) {
          entries.push({
            id: history.id,
            ...(history.author?.accountId === undefined
              ? {}
              : { authorAccountId: history.author.accountId }),
            created: history.created,
            items: (history.items ?? []).map((item) => ({
              field: item.field ?? '',
              ...(item.fieldId === undefined ? {} : { fieldId: item.fieldId }),
              from: item.from ?? null,
              fromString: item.fromString ?? null,
              to: item.to ?? null,
              toString: item.toString ?? null,
            })),
          });
        }
      }
      startAt += page.values.length;
      if (page.values.length === 0 || startAt >= page.total) {
        return entries;
      }
    }
  }

  /** Every comment on the issue, oldest first. */
  async fetchComments(key: string): Promise<JiraComment[]> {
    const client = this.getClient();
    const comments: JiraComment[] = [];
    let startAt = 0;
    for (;;) {
      const page = await client.issueComments.getComments({
        issueIdOrKey: key,
        startAt,
        maxResults: PAGE_SIZE,
      });
      const items = page.comments ?? [];
      for (const comment of items) {
        if (comment.id !== undefined && comment.created !== undefined) {
          comments.push({
            id: comment.id,
            ...(comment.author?.accountId === undefined
              ? {}
              : { authorAccountId: comment.author.accountId }),
            created: comment.created,
          });
        }
      }
      const total = page.total ?? startAt + items.length;
      startAt += items.length;
      if (items.length === 0 || startAt >= total) {
        return comments;
      }
    }
  }

  /** Tickets assigned to you in Jira's In Progress category, with when they got there. */
  async fetchInProgressAssigned(): Promise<InProgressIssue[]> {
    const issues = await this.searchAll(
      'assignee = currentUser() AND statusCategory = "In Progress"',
      ['summary', 'statuscategorychangedate'],
    );
    return issues.flatMap((issue): InProgressIssue[] => {
      if (issue.key === undefined) {
        return [];
      }
      const summary = issue.fields?.['summary'];
      const since = asDate(issue.fields?.['statuscategorychangedate']);
      return [
        {
          key: issue.key,
          summary: typeof summary === 'string' ? summary : issue.key,
          ...(since === undefined ? {} : { since }),
        },
      ];
    });
  }

  /**
   * Your comments and status changes in Jira over [from, to) as evidence: the touched issues,
   * then each one's changelog and comments, at most four requests at a time.
   */
  async fetchJiraEvidence(from: Date, to: Date): Promise<Evidence[]> {
    const [{ accountId }, statuses, touched] = await Promise.all([
      this.fetchProfile(),
      this.fetchStatuses(),
      this.fetchTouchedIssues(from, to),
    ]);
    const issues = await mapLimited(touched, MAX_LOOKUPS, async (issue) => {
      const changelog = await this.fetchChangelog(issue.key);
      const comments = await this.fetchComments(issue.key);
      return {
        key: issue.key,
        summary: issue.summary,
        ...(issue.testerAccountId === undefined ? {} : { testerAccountId: issue.testerAccountId }),
        changelog,
        comments,
      };
    });
    return evidenceFromJira({ accountId, issues, statuses, from, to });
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

  private async currentAccountId(): Promise<string> {
    return (await this.fetchProfile()).accountId;
  }

  /** Every issue the JQL finds, following the pages, with the fields asked for. */
  private async searchAll(
    jql: string,
    fields: string[],
  ): Promise<{ key?: string; fields?: Record<string, unknown> }[]> {
    const client = this.getClient();
    const issues: { key?: string; fields?: Record<string, unknown> }[] = [];
    let nextPageToken: string | undefined;
    do {
      const page = await client.issueSearch.searchAndReconsileIssuesUsingJql({
        jql,
        fields,
        maxResults: PAGE_SIZE,
        nextPageToken,
      });
      const found = page.issues ?? [];
      issues.push(...found);
      nextPageToken =
        page.isLast !== true && found.length > 0 ? (page.nextPageToken ?? undefined) : undefined;
    } while (nextPageToken !== undefined);
    return issues;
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
    this.profile = null;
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
