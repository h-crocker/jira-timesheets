import { Injectable, inject } from '@angular/core';
import type { ActivityKind, GithubCredentials } from '../models/domain';
import { mapLimited } from './map-limited';
import { SettingsService } from './settings.service';

const PAGE_SIZE = 100;
const MAX_IN_FLIGHT = 4;
const SEARCHES = ['author', 'reviewed-by', 'commenter'] as const;
/** How many pages of your events to read for pushes (GitHub keeps about 300). */
const MAX_EVENT_PAGES = 3;

/** Something you did on a pull request, and when. */
export interface PullRequestAction {
  id: string;
  kind: Exclude<ActivityKind, 'jira-worklog'>;
  at: Date;
  /** review only: your earliest comment in that review, if any. */
  startedAt?: Date;
  /** review only: the review's state, e.g. `APPROVED`. */
  state?: string;
  /** commit only: the commit message. */
  message?: string;
  /** push only: the branch pushed to. */
  branch?: string;
  /** push only: the GitHub event's id. */
  eventId?: string;
}

/** A pull request you worked on during the week, with what you did on it. */
export interface PullRequestActivity {
  /** owner/name */
  repo: string;
  number: number;
  title: string;
  body: string;
  branch: string;
  url: string;
  actions: PullRequestAction[];
}

interface SearchItem {
  number: number;
  repository_url: string;
  updated_at: string;
}

interface PullRequest {
  title: string;
  body: string | null;
  html_url: string;
  created_at: string;
  merged_at: string | null;
  merged_by?: { login: string } | null;
  user: { login: string } | null;
  head: { ref: string; repo?: { full_name: string } | null };
}

interface Commit {
  sha: string;
  author: { login: string } | null;
  commit: { author: { date: string } | null; message?: string };
}

interface Review {
  id: number;
  user: { login: string } | null;
  state: string;
  submitted_at?: string | null;
}

interface Comment {
  id: number;
  user: { login: string } | null;
  created_at: string;
  /** Review comments only: the review they belong to. */
  pull_request_review_id?: number | null;
}

interface GithubEvent {
  id: string;
  type: string | null;
  actor: { login: string } | null;
  repo: { name: string };
  payload: { ref?: string | null };
  created_at: string | null;
}

/** A push of yours to a branch, from your events. */
interface Push {
  eventId: string;
  /** owner/name */
  repo: string;
  branch: string;
  at: Date;
}

/** A pull request's activity without pushes, and the repository its branch lives in. */
interface FetchedPull {
  activity: PullRequestActivity;
  headRepo: string | null;
}

function inWindow(date: Date, from: Date, to: Date): boolean {
  return date >= from && date < to;
}

function dayBefore(date: Date): string {
  const day = new Date(date);
  day.setDate(day.getDate() - 1);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`;
}

function byTime(a: PullRequestAction, b: PullRequestAction): number {
  return a.at.getTime() - b.at.getTime();
}

/** A push of yours to a branch in [from, to), or nothing. */
function pushOf(event: GithubEvent, login: string, from: Date, to: Date): Push[] {
  const branch = event.payload.ref?.match(/^refs\/heads\/(.+)$/)?.[1];
  const at = event.created_at === null ? null : new Date(event.created_at);
  if (
    event.type !== 'PushEvent' ||
    event.actor?.login !== login ||
    branch === undefined ||
    at === null ||
    !inWindow(at, from, to)
  ) {
    return [];
  }
  return [{ eventId: event.id, repo: event.repo.name, branch, at }];
}

/** The pull request's activity with your pushes to its branch added; others are ignored. */
function withPushes({ activity, headRepo }: FetchedPull, pushes: Push[]): PullRequestActivity {
  const id = `gh:${activity.repo}#${activity.number}`;
  const onBranch = pushes
    .filter((push) => push.repo === headRepo && push.branch === activity.branch)
    .map((push): PullRequestAction => ({
      id: `${id}:push:${push.eventId}`,
      kind: 'push',
      at: push.at,
      branch: push.branch,
      eventId: push.eventId,
    }));
  if (onBranch.length === 0) {
    return activity;
  }
  return { ...activity, actions: [...activity.actions, ...onBranch].sort(byTime) };
}

function nextLink(header: string | null): string | null {
  const match = header?.match(/<([^>]+)>;\s*rel="next"/);
  return match?.[1] ?? null;
}

@Injectable({ providedIn: 'root' })
export class GithubIntegrationService {
  private readonly settingsService = inject(SettingsService);
  private readonly cache = new Map<string, FetchedPull>();

  /** Whether a GitHub token has been set. */
  isConfigured(): boolean {
    return this.settingsService.githubCredentials() !== null;
  }

  /**
   * The login of the user `credentials` belong to (the saved credentials when left out), from
   * `/user`. Settings uses it to test a connection with values that aren't saved yet.
   */
  async fetchUser(credentials?: GithubCredentials): Promise<{ login: string }> {
    const response = await this.fetch('/user', credentials);
    const { login } = (await response.json()) as { login: string };
    return { login };
  }

  /**
   * Pull requests in any repository (or the organisations in settings) that you opened, committed
   * or pushed to, merged, reviewed or commented on, updated since the day before `from`, with what
   * you did on each in [from, to). Pull requests you did nothing on in that window are left out.
   */
  async fetchMyPullRequestActivity(from: Date, to: Date): Promise<PullRequestActivity[]> {
    const { login } = await this.request<{ login: string }>('/user');
    const pushes = this.fetchPushes(login, from, to);
    const orgs = this.settingsService
      .settings()
      .githubOrgs.map((org) => org.trim())
      .filter((org) => org !== '');
    const found = new Map<string, SearchItem>();
    for (const who of SEARCHES) {
      const query = [
        'is:pr',
        `${who}:${login}`,
        `updated:>=${dayBefore(from)}`,
        ...orgs.map((org) => `org:${org}`),
      ].join(' ');
      const items = await this.paginate<SearchItem>(
        `/search/issues?q=${encodeURIComponent(query)}&per_page=${PAGE_SIZE}`,
        (page) => (page as { items: SearchItem[] }).items,
      );
      for (const item of items) {
        found.set(`${item.repository_url}#${item.number}`, item);
      }
    }
    const fetched = await mapLimited([...found.values()], MAX_IN_FLIGHT, (item) =>
      this.pullRequestActivity(item, login, from, to),
    );
    const myPushes = await pushes;
    return fetched
      .map((pull) => withPushes(pull, myPushes))
      .filter((pull) => pull.actions.length > 0);
  }

  /**
   * Your pushes to branches in [from, to), from your recent events (newest first). Without them
   * the rest still works, so a failed call means no pushes rather than an error.
   */
  private async fetchPushes(login: string, from: Date, to: Date): Promise<Push[]> {
    try {
      const pushes: Push[] = [];
      let url: string | null = `/users/${encodeURIComponent(login)}/events?per_page=${PAGE_SIZE}`;
      for (let page = 1; page <= MAX_EVENT_PAGES && url !== null; page++) {
        const response = await this.fetch(url);
        const events = (await response.json()) as GithubEvent[];
        pushes.push(...events.flatMap((event) => pushOf(event, login, from, to)));
        const reachedFrom = events.some(
          (event) => event.created_at !== null && new Date(event.created_at) < from,
        );
        if (events.length === 0 || reachedFrom) {
          break;
        }
        url = nextLink(response.headers.get('link'));
      }
      return pushes;
    } catch {
      return [];
    }
  }

  private async pullRequestActivity(
    item: SearchItem,
    login: string,
    from: Date,
    to: Date,
  ): Promise<FetchedPull> {
    const repo = item.repository_url.replace(/^.*\/repos\//, '');
    const cacheKey = `${repo}#${item.number}|${item.updated_at}|${from.getTime()}|${to.getTime()}`;
    const cached = this.cache.get(cacheKey);
    if (cached !== undefined) {
      return cached;
    }
    const base = `/repos/${repo}`;
    const since = from.toISOString();
    const [pull, commits, reviews, reviewComments, comments] = await Promise.all([
      this.request<PullRequest>(`${base}/pulls/${item.number}`),
      this.paginate<Commit>(`${base}/pulls/${item.number}/commits?per_page=${PAGE_SIZE}`),
      this.paginate<Review>(`${base}/pulls/${item.number}/reviews?per_page=${PAGE_SIZE}`),
      this.paginate<Comment>(
        `${base}/pulls/${item.number}/comments?since=${since}&per_page=${PAGE_SIZE}`,
      ),
      this.paginate<Comment>(
        `${base}/issues/${item.number}/comments?since=${since}&per_page=${PAGE_SIZE}`,
      ),
    ]);

    const id = `gh:${repo}#${item.number}`;
    const actions: PullRequestAction[] = [];
    const add = (
      kind: PullRequestAction['kind'],
      key: string | null,
      at: string | null | undefined,
      extra: Partial<PullRequestAction> = {},
    ) => {
      const date = at ? new Date(at) : null;
      if (date !== null && inWindow(date, from, to)) {
        const actionId = key === null ? `${id}:${kind}` : `${id}:${kind}:${key}`;
        actions.push({ id: actionId, kind, at: date, ...extra });
      }
    };
    if (pull.user?.login === login) {
      add('pr-opened', null, pull.created_at);
    }
    if (pull.merged_by?.login === login) {
      add('pr-merged', null, pull.merged_at);
    }
    for (const commit of commits) {
      // The author date: a rebase rewrites the committer date.
      if (commit.author?.login === login) {
        add('commit', commit.sha, commit.commit.author?.date, {
          message: commit.commit.message ?? '',
        });
      }
    }
    const myReviews = reviews.filter((review) => review.user?.login === login);
    const myReviewComments = reviewComments.filter((comment) => comment.user?.login === login);
    const submitted = new Set(
      myReviews.filter((review) => review.submitted_at).map((review) => review.id),
    );
    for (const review of myReviews) {
      // Every state counts: a review left only as comments is still reviewing. It started with
      // your earliest comment in it, if any.
      const started = myReviewComments
        .filter((comment) => comment.pull_request_review_id === review.id)
        .map((comment) => new Date(comment.created_at))
        .sort((a, b) => a.getTime() - b.getTime())[0];
      add('review', String(review.id), review.submitted_at, {
        state: review.state,
        ...(started === undefined ? {} : { startedAt: started }),
      });
    }
    const looseReviewComments = myReviewComments.filter(
      (comment) =>
        typeof comment.pull_request_review_id !== 'number' ||
        !submitted.has(comment.pull_request_review_id),
    );
    const myComments = comments.filter((comment) => comment.user?.login === login);
    for (const comment of [...looseReviewComments, ...myComments]) {
      add('comment', String(comment.id), comment.created_at);
    }

    const fetched: FetchedPull = {
      activity: {
        repo,
        number: item.number,
        title: pull.title,
        body: pull.body ?? '',
        branch: pull.head.ref,
        url: pull.html_url,
        actions: actions.sort(byTime),
      },
      headRepo: pull.head.repo?.full_name ?? null,
    };
    this.cache.set(cacheKey, fetched);
    return fetched;
  }

  private async paginate<T>(
    path: string,
    itemsOf: (page: unknown) => T[] = (page) => page as T[],
  ): Promise<T[]> {
    const items: T[] = [];
    let url: string | null = path;
    while (url !== null) {
      const response = await this.fetch(url);
      items.push(...itemsOf(await response.json()));
      url = nextLink(response.headers.get('link'));
    }
    return items;
  }

  private async request<T>(path: string): Promise<T> {
    return (await (await this.fetch(path)).json()) as T;
  }

  private async fetch(
    pathOrUrl: string,
    credentials = this.settingsService.githubCredentials(),
  ): Promise<Response> {
    if (credentials === null) {
      throw new Error('GitHub is not set up');
    }
    const base = credentials.apiUrl.trim().replace(/\/+$/, '');
    const url = /^https?:\/\//.test(pathOrUrl) ? pathOrUrl : `${base}${pathOrUrl}`;
    const response = await fetch(url, {
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${credentials.token}`,
        'X-GitHub-Api-Version': '2022-11-28',
      },
    });
    if (!response.ok) {
      let message = response.statusText;
      try {
        message = ((await response.json()) as { message?: string }).message ?? message;
      } catch {
        // Not JSON; keep the status text.
      }
      throw new Error(`GitHub request failed: ${response.status} ${message}`);
    }
    return response;
  }
}
