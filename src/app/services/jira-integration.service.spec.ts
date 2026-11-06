import type * as http from 'node:http';
import { TestBed } from '@angular/core/testing';
import mockServer from '../../../mock-jira-server';
import { JIRA_RELAY_URL, JiraIntegrationService } from './jira-integration.service';
import { saveChanges, type WorklogChange } from './save-queue';
import { SettingsService } from './settings.service';

const { startServer, stopServer, resetMockJira, writes, lockIssue, failNext } = mockServer;

const MONDAY = new Date(2026, 8, 28); // the mock seeds worklogs in this week
const NEXT_MONDAY = new Date(2026, 9, 5);

describe('JiraIntegrationService', () => {
  let server: http.Server;
  let host: string;

  beforeAll(async () => {
    server = await startServer(0);
    const address = server.address();
    if (address === null || typeof address !== 'object') {
      throw new Error('mock server has no address');
    }
    host = `http://localhost:${address.port}`;
  });

  afterAll(async () => {
    await stopServer(server);
  });

  beforeEach(() => {
    localStorage.clear();
    resetMockJira();
  });

  function service(email = 'dev@example.com'): JiraIntegrationService {
    TestBed.inject(SettingsService).setCredentials({ email, apiToken: 'token', host });
    return TestBed.inject(JiraIntegrationService);
  }

  it("finds the user's worklogs for the week on any issue, and only theirs", async () => {
    const mine = await service().fetchMyWorklogs(MONDAY, NEXT_MONDAY);
    expect(mine.map((worklog) => `${worklog.issueKey} ${worklog.comment}`).sort()).toEqual([
      'GWP-2070 Code review',
      'GWP-2070 Logged on Done',
      'GWP-2070 Work on feature',
      'GWP-2080 Logged on Done',
      'GWP-2080 Support ticket',
      'HR-1 Leave (morning)',
    ]);

    const theirs = await service('colleague@example.com').fetchMyWorklogs(MONDAY, NEXT_MONDAY);
    expect(theirs.map((worklog) => worklog.comment)).toEqual(["Colleague's pairing session"]);
  });

  it('returns nothing outside the requested window', async () => {
    expect(await service().fetchMyWorklogs(new Date(2026, 8, 21), MONDAY)).toEqual([]);
  });

  it("creates worklogs with Jira's date format and reads them back", async () => {
    const bodies: string[] = [];
    const realFetch = globalThis.fetch;
    const spy = vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
      if (init?.method === 'POST') {
        bodies.push(String(init.body));
      }
      return realFetch(input, init);
    });
    try {
      const created = await service().createWorklog(
        'GWP-3000',
        '2026-10-01T13:15:00.000Z',
        900,
        'Planning',
      );
      expect(created.started.toISOString()).toBe('2026-10-01T13:15:00.000Z');
      expect(created.comment).toBe('Planning');
      expect(JSON.parse(bodies[0]).started).toBe('2026-10-01T13:15:00.000+0000');
    } finally {
      spy.mockRestore();
    }
  });

  it('marks the worklogs it creates, and reads the mark back', async () => {
    const requests: Array<{ url: string; body: string }> = [];
    const realFetch = globalThis.fetch;
    const spy = vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
      if (init?.method === 'POST') {
        requests.push({ url: String(input), body: String(init.body) });
      }
      return realFetch(input, init);
    });
    const created = await service()
      .createWorklog('GWP-3000', '2026-10-01T13:15:00.000Z', 900, 'Plan')
      .finally(() => spy.mockRestore());
    expect(created.generated).toBe(true);
    expect(requests[0].url).toContain('/rest/api/3/issue/GWP-3000/worklog');
    expect(JSON.parse(requests[0].body).properties).toEqual([
      { key: 'jira-timesheets', value: { generated: true, version: 1 } },
    ]);

    const worklogs = await service().fetchMyWorklogs(MONDAY, NEXT_MONDAY);
    expect(worklogs.filter((worklog) => worklog.generated).map((worklog) => worklog.id)).toEqual([
      created.id,
    ]);
    // The seeded worklogs were logged some other way.
    expect(worklogs.filter((worklog) => !worklog.generated)).toHaveLength(6);
  });

  it('creates, updates and deletes worklogs without touching estimates or notifying anyone', async () => {
    const writes: Array<{ method: string; url: URL }> = [];
    const realFetch = globalThis.fetch;
    const spy = vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
      if (init?.method !== undefined && init.method !== 'GET') {
        writes.push({ method: init.method, url: new URL(String(input)) });
      }
      return realFetch(input, init);
    });
    try {
      const jira = service();
      const created = await jira.createWorklog('GWP-3000', '2026-10-01T13:15:00.000Z', 900, 'Plan');
      const updated = await jira.updateWorklog(
        'GWP-3000',
        created.id,
        new Date('2026-10-01T14:00:00.000Z'),
        1800,
        'Planning',
      );
      expect(updated.started.toISOString()).toBe('2026-10-01T14:00:00.000Z');
      expect(updated.timeSpentSeconds).toBe(1800);
      expect(updated.comment).toBe('Planning');
      expect(updated.generated).toBe(true);
      await jira.deleteWorklog('GWP-3000', created.id);
    } finally {
      spy.mockRestore();
    }

    expect(writes.map(({ method, url }) => `${method} ${url.pathname}`)).toEqual([
      'POST /rest/api/3/issue/GWP-3000/worklog',
      'PUT /rest/api/3/issue/GWP-3000/worklog/10008',
      'DELETE /rest/api/3/issue/GWP-3000/worklog/10008',
    ]);
    for (const { url } of writes) {
      expect(url.searchParams.get('adjustEstimate')).toBe('leave');
      expect(url.searchParams.get('notifyUsers')).toBe('false');
      expect(url.searchParams.has('overrideEditableFlag')).toBe(false);
    }
  });

  it('updates a worklog keeping its comment when none is given', async () => {
    const jira = service();
    const created = await jira.createWorklog('GWP-3000', '2026-10-01T13:15:00.000Z', 900, 'Plan');
    const updated = await jira.updateWorklog(
      'GWP-3000',
      created.id,
      new Date('2026-10-01T13:15:00.000Z'),
      2700,
    );
    expect(updated.timeSpentSeconds).toBe(2700);
    expect(updated.comment).toBe('Plan');
  });

  it('remembers the worklogs it replaced, per week, merging what it adds', async () => {
    const jira = service();
    expect(await jira.fetchReplaced(MONDAY)).toEqual([]);

    const first = {
      id: '1',
      issueKey: 'GWP-2080',
      started: new Date('2026-09-29T15:00:00Z'),
      timeSpentSeconds: 900,
      comment: 'Logged on Done',
      generated: false,
    };
    const { comment: _, ...second } = { ...first, id: '2' };
    await jira.saveReplaced(MONDAY, [first]);
    await jira.saveReplaced(MONDAY, [first, second]);

    expect(await jira.fetchReplaced(MONDAY)).toEqual([first, second]);
    expect(await jira.fetchReplaced(NEXT_MONDAY)).toEqual([]);
    // Another user's copies are their own.
    expect(await service('colleague@example.com').fetchReplaced(MONDAY)).toEqual([]);
  });

  it('looks up the summaries of issues that exist, leaving out keys Jira does not know', async () => {
    const summaries = await service().fetchIssueSummaries([
      'GWP-2070',
      'UTF-8',
      'GWP-2070',
      'HR-1',
    ]);
    expect([...summaries]).toEqual([
      ['GWP-2070', 'Rate limiting for the public API'],
      ['HR-1', 'Annual leave'],
    ]);
  });

  it('reads Atlassian Document Format comments as plain text', async () => {
    await fetch(`${host}/rest/api/3/issue/GWP-3000/worklog`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        started: '2026-10-01T10:00:00.000+0000',
        timeSpentSeconds: 900,
        comment: {
          type: 'doc',
          version: 1,
          content: [
            {
              type: 'paragraph',
              content: [
                { type: 'text', text: 'Sprint ' },
                { type: 'text', text: 'planning' },
              ],
            },
            { type: 'paragraph', content: [{ type: 'text', text: 'Notes' }] },
          ],
        },
      }),
    });
    const worklogs = await service().fetchMyWorklogs(MONDAY, NEXT_MONDAY);
    expect(worklogs.find((worklog) => worklog.issueKey === 'GWP-3000')?.comment).toBe(
      'Sprint planning\nNotes',
    );
  });

  describe('Jira evidence', () => {
    // The timeline around the mock's seed week: a week either side.
    const FROM = new Date(2026, 8, 21);
    const TO = new Date(2026, 9, 12);

    /** Records the JQL of every search and how many requests run at once. */
    function watchRequests() {
      const jql: string[] = [];
      const paths: string[] = [];
      let inFlight = 0;
      let maxInFlight = 0;
      const realFetch = globalThis.fetch;
      const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
        const url = new URL(String(input));
        paths.push(`${url.pathname}${url.search}`);
        if (url.pathname.endsWith('/search/jql')) {
          jql.push(
            init?.body === undefined
              ? (url.searchParams.get('jql') ?? '')
              : JSON.parse(String(init.body)).jql,
          );
        }
        inFlight++;
        maxInFlight = Math.max(maxInFlight, inFlight);
        try {
          return await realFetch(input, init);
        } finally {
          inFlight--;
        }
      });
      return { jql, paths, maxInFlight: () => maxInFlight, restore: () => spy.mockRestore() };
    }

    it('reads the profile once, with the time zone', async () => {
      const requests = watchRequests();
      try {
        const jira = service();
        const [first, second] = await Promise.all([jira.fetchProfile(), jira.fetchProfile()]);
        expect(first).toEqual({
          accountId: '5d1f0f3c8e1a2b0c7a9d0001',
          displayName: 'Developer',
          timeZone: 'Etc/UTC',
        });
        expect(second).toBe(first);
        expect(requests.paths.filter((path) => path.includes('/myself'))).toHaveLength(1);
      } finally {
        requests.restore();
      }
    });

    it('reads statuses with their categories', async () => {
      const statuses = await service().fetchStatuses();
      expect(statuses.get('3')).toEqual({ name: 'In Progress', category: 'indeterminate' });
      expect(statuses.get('10001')).toEqual({ name: 'In Review', category: 'indeterminate' });
      expect(statuses.get('10003')).toEqual({ name: 'Done', category: 'done' });
    });

    it('finds a field by name, ignoring case', async () => {
      const jira = service();
      expect(await jira.findFieldId('tester')).toBe('customfield_10050');
      expect(await jira.findFieldId('Reviewer')).toBeNull();
    });

    it('finds touched issues with updatedBy, your worklogs and the tickets you test', async () => {
      const requests = watchRequests();
      try {
        const issues = await service().fetchTouchedIssues(FROM, TO);
        expect(requests.jql).toEqual([
          'issue in updatedBy("5d1f0f3c8e1a2b0c7a9d0001", "2026-09-20", "2026-10-13")' +
            ' OR (worklogAuthor = currentUser() AND worklogDate >= "2026-09-20" AND worklogDate <= "2026-10-13")' +
            ' OR (cf[10050] = currentUser() AND updated >= "2026-09-20")',
        ]);
        expect(issues.map((issue) => issue.key)).toEqual([
          'API-87',
          'DOC-12',
          'GWP-2070',
          'GWP-2080',
          'HR-1',
          'WEB-142',
          'WEB-150',
        ]);
        expect(issues[0]).toEqual({
          key: 'API-87',
          summary: 'Rate limit headers',
          statusId: '10003',
          statusName: 'Done',
          assigneeAccountId: '5d1f0f3c8e1a2b0c7a9d0002',
          created: new Date('2026-09-15T10:00:00Z'),
          testerAccountId: '5d1f0f3c8e1a2b0c7a9d0001',
        });
      } finally {
        requests.restore();
      }
    });

    it('leaves the tester clause out when the tester field does not exist', async () => {
      TestBed.inject(SettingsService).updateSettings({ testerFieldName: 'Reviewer' });
      const requests = watchRequests();
      try {
        await service().fetchTouchedIssues(FROM, TO);
        expect(requests.jql).toHaveLength(1);
        expect(requests.jql[0]).toContain('updatedBy("5d1f0f3c8e1a2b0c7a9d0001"');
        expect(requests.jql[0]).not.toContain('cf[');
      } finally {
        requests.restore();
      }
    });

    it('reads every page of a changelog and of the comments', async () => {
      const requests = watchRequests();
      try {
        const jira = service();
        const changelog = await jira.fetchChangelog('DOC-12');
        const comments = await jira.fetchComments('DOC-12');
        expect(changelog).toHaveLength(62);
        expect(changelog[61]).toEqual({
          id: expect.any(String),
          authorAccountId: '5d1f0f3c8e1a2b0c7a9d0001',
          created: new Date('2026-10-02T15:00:00Z'),
          items: [
            {
              field: 'status',
              fieldId: 'status',
              from: '3',
              fromString: 'In Progress',
              to: '10001',
              toString: 'In Review',
            },
          ],
        });
        expect(comments).toHaveLength(61);
        expect(comments[60]).toEqual({
          id: expect.any(String),
          authorAccountId: '5d1f0f3c8e1a2b0c7a9d0001',
          created: new Date('2026-10-02T10:00:00Z'),
        });
        expect(requests.paths.filter((path) => path.includes('/changelog'))).toHaveLength(2);
        expect(requests.paths.filter((path) => path.includes('/comment'))).toHaveLength(2);
      } finally {
        requests.restore();
      }
    });

    it('lists the tickets assigned to you in progress, with when they started', async () => {
      expect(await service().fetchInProgressAssigned()).toEqual([
        {
          key: 'WEB-142',
          summary: 'Card list skeleton',
          since: new Date('2026-09-29T09:40:00Z'),
        },
        {
          key: 'WEB-150',
          summary: 'Search results paging',
          since: new Date('2026-09-24T16:40:00Z'),
        },
      ]);
    });

    it('turns your comments and status changes into evidence, four requests at a time', async () => {
      const requests = watchRequests();
      try {
        const evidence = await service().fetchJiraEvidence(FROM, TO);
        expect(
          evidence.map(
            (item) => `${item.issueKey} ${item.kind} ${item.at.toISOString()} ${item.label}`,
          ),
        ).toEqual([
          'API-87 jira-comment 2026-10-01T11:05:00.000Z Commented in Jira',
          'API-87 jira-transition 2026-10-01T11:20:00.000Z Moved In Test → Done',
          'DOC-12 jira-comment 2026-10-02T10:00:00.000Z Commented in Jira',
          'DOC-12 jira-transition 2026-10-02T09:00:00.000Z Moved To Do → In Progress',
          'DOC-12 jira-transition 2026-10-02T15:00:00.000Z Moved In Progress → In Review',
          'WEB-142 jira-comment 2026-09-30T10:35:00.000Z Commented in Jira',
          'WEB-142 jira-transition 2026-09-29T09:40:00.000Z Moved To Do → In Progress',
          'WEB-150 jira-transition 2026-09-24T16:40:00.000Z Moved To Do → In Progress',
        ]);
        expect(evidence[1].transition).toEqual({
          toStatusName: 'Done',
          toStatusCategory: 'done',
          asTester: true,
        });
        expect(requests.maxInFlight()).toBeLessThanOrEqual(4);
      } finally {
        requests.restore();
      }
    });
  });

  describe('saving changes', () => {
    const noWait = { sleep: () => Promise.resolve() };

    function changes(): WorklogChange[] {
      return [
        {
          id: 'new',
          kind: 'create',
          issueKey: 'WEB-142',
          started: new Date('2026-10-01T09:00:00Z'),
          timeSpentSeconds: 1800,
          comment: 'Development',
        },
        {
          id: 'moved',
          kind: 'update',
          issueKey: 'GWP-2080',
          worklogId: '10004',
          started: new Date('2026-09-30T15:00:00Z'),
          timeSpentSeconds: 3600,
        },
        { id: 'gone', kind: 'delete', issueKey: 'GWP-2070', worklogId: '10006' },
      ];
    }

    it('makes every write with adjustEstimate=leave and notifyUsers=false', async () => {
      const results = await saveChanges(changes(), service().worklogWriter(), noWait);
      expect(results.map((result) => result.status)).toEqual(['saved', 'saved', 'saved']);

      const recorded = writes();
      expect(recorded.map((write) => write.method)).toEqual(['POST', 'PUT', 'DELETE']);
      for (const write of recorded) {
        expect(write.query['adjustEstimate']).toBe('leave');
        expect(write.query['notifyUsers']).toBe('false');
        expect(write.query).not.toHaveProperty('overrideEditableFlag');
      }

      const worklogs = await service().fetchMyWorklogs(MONDAY, NEXT_MONDAY);
      const comments = worklogs.map((worklog) => `${worklog.issueKey} ${worklog.comment}`);
      expect(comments).toContain('WEB-142 Development');
      expect(comments).not.toContain('GWP-2070 Logged on Done');
      expect(worklogs.find((worklog) => worklog.id === '10004')?.timeSpentSeconds).toBe(3600);
    });

    it("fails a locked issue's change with the mock's message and saves the rest", async () => {
      lockIssue('GWP-2080');
      const results = await saveChanges(changes(), service().worklogWriter(), noWait);
      expect(results).toEqual([
        { id: 'new', status: 'saved' },
        {
          id: 'moved',
          status: 'failed',
          message: 'You cannot log work on this issue: it is locked.',
        },
        { id: 'gone', status: 'saved' },
      ]);
    });

    it('joins field errors from Jira into the message', async () => {
      const create = changes()[0] as Extract<WorklogChange, { kind: 'create' }>;
      const results = await saveChanges(
        [{ ...create, timeSpentSeconds: 0 }],
        service().worklogWriter(),
        noWait,
      );
      expect(results[0]).toEqual({
        id: 'new',
        status: 'failed',
        message: 'Must be a positive number of seconds',
      });
    });

    it("waits as long as Jira's Retry-After says on a 429", async () => {
      failNext(429, 1, { 'Retry-After': '2' });
      const waits: number[] = [];
      const results = await saveChanges(changes().slice(0, 1), service().worklogWriter(), {
        sleep: (ms) => {
          waits.push(ms);
          return Promise.resolve();
        },
      });
      expect(waits).toEqual([2000]);
      expect(results[0].status).toBe('saved');
      expect(writes()).toHaveLength(2);
    });

    it('retries a 500 once, then gives up', async () => {
      failNext(500, 2);
      const results = await saveChanges(changes().slice(0, 1), service().worklogWriter(), noWait);
      expect(results[0]).toEqual({ id: 'new', status: 'failed', message: 'Internal server error' });
      expect(writes()).toHaveLength(2);
    });

    it('retries a write that never got an answer once', async () => {
      const spy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));
      const results = await saveChanges(changes().slice(0, 1), service().worklogWriter(), noWait);
      expect(results[0].status).toBe('failed');
      expect(spy).toHaveBeenCalledTimes(2);
      spy.mockRestore();
    });

    it('stops on a 401, skipping what has not started', async () => {
      failNext(401);
      const results = await saveChanges(changes(), service().worklogWriter(), {
        ...noWait,
        concurrency: 1,
      });
      expect(results).toEqual([
        { id: 'new', status: 'failed', message: 'Jira rejected your credentials' },
        { id: 'moved', status: 'skipped' },
        { id: 'gone', status: 'skipped' },
      ]);
      expect(writes()).toHaveLength(1);
    });
  });

  describe('routing', () => {
    let requests: Array<{ url: string; headers: Record<string, string> }>;
    let spy: ReturnType<typeof vi.spyOn>;

    beforeEach(() => {
      requests = [];
      spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
        const url = String(input);
        requests.push({ url, headers: { ...(init?.headers as Record<string, string>) } });
        const body = url.includes('/myself') ? { accountId: 'me' } : { issues: [], isLast: true };
        return new Response(JSON.stringify(body), {
          headers: { 'Content-Type': 'application/json' },
        });
      });
    });

    afterEach(() => spy.mockRestore());

    function useSite(site: string): JiraIntegrationService {
      TestBed.inject(SettingsService).setCredentials({
        email: 'me@example.com',
        apiToken: 'token',
        host: site,
      });
      return TestBed.inject(JiraIntegrationService);
    }

    it('goes through the relay, naming the Jira site in X-Jira-Host', async () => {
      TestBed.configureTestingModule({
        providers: [{ provide: JIRA_RELAY_URL, useValue: 'http://localhost:4200/jira-relay' }],
      });
      await useSite('https://example-site.atlassian.net/jira/your-work').fetchMyWorklogs(
        MONDAY,
        NEXT_MONDAY,
      );

      expect(requests.length).toBeGreaterThan(0);
      for (const request of requests) {
        expect(request.url.startsWith('http://localhost:4200/jira-relay/rest/api/3/')).toBe(true);
        expect(request.headers['X-Jira-Host']).toBe('https://example-site.atlassian.net');
        expect(request.headers['Authorization']).toMatch(/^Basic /);
      }
    });

    it('calls the site directly without a relay, adding a missing https://', async () => {
      await useSite('example-site.atlassian.net').fetchMyWorklogs(MONDAY, NEXT_MONDAY);

      expect(requests.length).toBeGreaterThan(0);
      for (const request of requests) {
        expect(request.url.startsWith('https://example-site.atlassian.net/rest/api/3/')).toBe(true);
        expect(request.headers['X-Jira-Host']).toBeUndefined();
      }
    });
  });
});
