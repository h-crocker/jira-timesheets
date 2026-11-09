import { TestBed } from '@angular/core/testing';
import type { JiraWorklog } from '../models/domain';
import { JiraIntegrationService } from './jira-integration.service';
import { WeekCache } from './week-cache';

const WEEK = new Date(2026, 8, 28); // Monday, 28 Sep 2026
const OTHER_WEEK = new Date(2026, 8, 21); // Monday, 21 Sep 2026

function worklogsFor(count: number, prefix: string): JiraWorklog[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `${prefix}-${i}`,
    issueKey: `TEST-${i}`,
    started: new Date(2026, 8, 28, 9 + i),
    timeSpentSeconds: 3600,
    generated: false,
  }));
}

describe('WeekCache', () => {
  let jira: JiraIntegrationService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    jira = TestBed.inject(JiraIntegrationService);
  });

  it('loads worklogs and sets the week key', async () => {
    const cache = new WeekCache();
    const worklogs = worklogsFor(2, 'A');
    vi.spyOn(jira, 'fetchMyWorklogs').mockResolvedValue(worklogs);

    await cache.loadWeek(WEEK, jira, null);

    expect(cache.weekKey()).toBe('2026-09-28');
    expect(cache.worklogs()).toEqual(worklogs);
    expect(cache.loading()).toBe(false);
    expect(cache.error()).toBe(null);
  });

  it('shows a cached week at once and refreshes in the background', async () => {
    const cache = new WeekCache();
    const firstLoad = worklogsFor(1, 'A');
    const secondLoad = worklogsFor(2, 'B');
    vi.spyOn(jira, 'fetchMyWorklogs').mockResolvedValueOnce(firstLoad);

    await cache.loadWeek(WEEK, jira, null);
    expect(cache.worklogs()).toEqual(firstLoad);

    // Second load of the same week: the cached value is shown at once.
    vi.spyOn(jira, 'fetchMyWorklogs').mockImplementation(
      () => new Promise<JiraWorklog[]>((resolve) => setTimeout(() => resolve(secondLoad), 50)),
    );
    await cache.loadWeek(WEEK, jira, null);
    // The cached value is shown immediately (not the new fetch result).
    expect(cache.worklogs()).toEqual(firstLoad);

    // Wait for the background refresh to complete.
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(cache.worklogs()).toEqual(secondLoad);
  });

  it('ignores stale results when a newer request is in flight', async () => {
    const cache = new WeekCache();
    let resolveFirst: (value: JiraWorklog[]) => void;
    const firstPromise = new Promise<JiraWorklog[]>((resolve) => {
      resolveFirst = resolve;
    });
    vi.spyOn(jira, 'fetchMyWorklogs')
      .mockImplementationOnce(() => firstPromise)
      .mockResolvedValueOnce(worklogsFor(1, 'B'));

    // Start loading week 1.
    const promise1 = cache.loadWeek(WEEK, jira, null);
    // Start loading week 2 (which supersedes week 1).
    const promise2 = cache.loadWeek(OTHER_WEEK, jira, null);

    // Resolve week 1's request; it should be ignored.
    resolveFirst!(worklogsFor(1, 'A'));
    await promise1;
    await promise2;

    // The cache should only have week 2's data.
    expect(cache.weekKey()).toBe('2026-09-21');
    expect(cache.worklogs()).toEqual(worklogsFor(1, 'B'));
  });

  it('clears the cache when credentials change', async () => {
    const cache = new WeekCache();
    const worklogs = worklogsFor(1, 'A');
    vi.spyOn(jira, 'fetchMyWorklogs').mockResolvedValue(worklogs);

    await cache.loadWeek(WEEK, jira, null);
    expect(cache.worklogs()).toEqual(worklogs);

    // Changing credentials forces a new fetch.
    const newWorklogs = worklogsFor(1, 'B');
    vi.spyOn(jira, 'fetchMyWorklogs').mockResolvedValue(newWorklogs);
    await cache.loadWeek(WEEK, jira, {
      email: 'dev@example.com',
      apiToken: 'test-token',
      host: 'http://localhost:3000',
    });
    expect(cache.worklogs()).toEqual(newWorklogs);
    // The fetch was called again (not served from cache).
    expect(jira.fetchMyWorklogs).toHaveBeenCalledTimes(2);
  });

  it('shows an error when the load fails', async () => {
    const cache = new WeekCache();
    vi.spyOn(jira, 'fetchMyWorklogs').mockRejectedValue(new Error('Network error'));

    await cache.loadWeek(WEEK, jira, null);

    expect(cache.loading()).toBe(false);
    expect(cache.error()).toBe('Could not load worklogs: Network error');
    expect(cache.worklogs()).toEqual([]);
  });

  it('retries after an error', async () => {
    const cache = new WeekCache();
    const worklogs = worklogsFor(1, 'A');
    vi.spyOn(jira, 'fetchMyWorklogs')
      .mockRejectedValueOnce(new Error('Network error'))
      .mockResolvedValueOnce(worklogs);

    await cache.loadWeek(WEEK, jira, null);
    expect(cache.error()).toBe('Could not load worklogs: Network error');

    await cache.retry(jira, null);
    expect(cache.error()).toBe(null);
    expect(cache.worklogs()).toEqual(worklogs);
  });

  it('handles a miss for an uncached week', async () => {
    const cache = new WeekCache();
    const worklogs = worklogsFor(1, 'A');
    vi.spyOn(jira, 'fetchMyWorklogs').mockResolvedValue(worklogs);

    // First load: a miss.
    await cache.loadWeek(WEEK, jira, null);
    expect(cache.worklogs()).toEqual(worklogs);

    // Load a different week: also a miss.
    const otherWorklogs = worklogsFor(2, 'B');
    vi.spyOn(jira, 'fetchMyWorklogs').mockResolvedValue(otherWorklogs);
    await cache.loadWeek(OTHER_WEEK, jira, null);
    expect(cache.weekKey()).toBe('2026-09-21');
    expect(cache.worklogs()).toEqual(otherWorklogs);
  });

  it('reads Jira again for a week it was told to forget', async () => {
    const cache = new WeekCache();
    const fresh = worklogsFor(3, 'B');
    const fetch = vi
      .spyOn(jira, 'fetchMyWorklogs')
      .mockResolvedValueOnce(worklogsFor(1, 'A'))
      .mockResolvedValueOnce(fresh);
    await cache.loadWeek(WEEK, jira, null);

    cache.forget(WEEK);
    await cache.loadWeek(WEEK, jira, null);

    expect(fetch).toHaveBeenCalledTimes(2);
    expect(cache.worklogs()).toEqual(fresh);
  });
});
