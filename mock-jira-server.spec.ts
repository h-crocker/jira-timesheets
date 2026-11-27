import * as http from 'node:http';
import {
  DashboardUserSchema,
  EntityPropertySchema,
  FieldDetailsSchema,
  IssueSchema,
  PageChangelogSchema,
  PageOfCommentsSchema,
  PageOfWorklogsSchema,
  PropertyKeysSchema,
  SearchAndReconcileResultsSchema,
  StatusDetailsSchema,
  WorklogSchema,
} from 'jira.js/cloud';
import server from './mock-jira-server';

const { startServer, stopServer, resetMockJira, writes, lockIssue, unlockIssue, failNext } = server;

const baseUrl = (port: number) => `http://localhost:${port}`;
const basic = (email: string) => `Basic ${Buffer.from(`${email}:any-token`).toString('base64')}`;
const DEV = { Authorization: basic('dev@example.com') };
const COLLEAGUE = { Authorization: basic('colleague@example.com') };
const JSON_HEADERS = { ...DEV, 'Content-Type': 'application/json' };

describe('mock Jira server', () => {
  let server: http.Server;
  let base: string;

  beforeAll(async () => {
    server = await startServer(0);
    const address = server.address();
    if (address === null || typeof address !== 'object') {
      throw new Error('Server address is not available');
    }
    base = baseUrl(address.port);
  });

  afterAll(async () => {
    await stopServer(server);
  });

  beforeEach(() => resetMockJira());

  const getJson = async (path: string, headers: Record<string, string> = DEV) => {
    const response = await fetch(`${base}${path}`, { headers });
    return { response, body: await response.json() };
  };

  it('GET v3 worklogs matches the Jira Cloud shape jira.js validates against', async () => {
    const { response, body } = await getJson('/rest/api/3/issue/GWP-2070/worklog');
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('application/json');
    expect(PageOfWorklogsSchema.safeParse(body).error).toBeUndefined();

    expect(body.total).toBe(4);
    const devWorklog = body.worklogs.find(
      (worklog: { started: string }) => worklog.started === '2026-09-28T09:00:00.000+0000',
    );
    expect(devWorklog.timeSpent).toBe('1h 30m');
    expect(devWorklog.author.accountId).toBe('5d1f0f3c8e1a2b0c7a9d0001');
    expect(devWorklog.comment).toEqual({
      type: 'doc',
      version: 1,
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Work on feature' }] }],
    });
    const authors = new Set(
      body.worklogs.map(
        (worklog: { author: { emailAddress: string } }) => worklog.author.emailAddress,
      ),
    );
    expect(authors).toEqual(new Set(['dev@example.com', 'colleague@example.com']));
  });

  it('GET v2 worklogs returns plain-text comments', async () => {
    const { body } = await getJson('/rest/api/2/issue/GWP-2070/worklog');
    expect(body.worklogs.map((worklog: { comment: string }) => worklog.comment)).toContain(
      'Code review',
    );
  });

  it('filters worklogs with startedAfter (inclusive) and startedBefore (exclusive)', async () => {
    const after = Date.parse('2026-09-28T09:00:00Z');
    const before = Date.parse('2026-09-29T09:00:00Z');
    const { body } = await getJson(
      `/rest/api/3/issue/GWP-2070/worklog?startedAfter=${after}&startedBefore=${before}`,
    );
    expect(body.total).toBe(2);
    expect(body.worklogs.map((worklog: { started: string }) => worklog.started).sort()).toEqual([
      '2026-09-28T09:00:00.000+0000',
      '2026-09-28T13:00:00.000+0000',
    ]);
  });

  it('POST v2 creates a worklog for the authenticated user', async () => {
    const response = await fetch(`${base}/rest/api/2/issue/GWP-2070/worklog`, {
      method: 'POST',
      headers: { ...COLLEAGUE, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        started: '2026-09-30T09:00:00.000+0100',
        timeSpentSeconds: 3600,
        comment: 'Added via test',
      }),
    });
    expect(response.status).toBe(201);
    const created = await response.json();
    expect(created.started).toBe('2026-09-30T08:00:00.000+0000');
    expect(created.comment).toBe('Added via test');
    expect(created.author.emailAddress).toBe('colleague@example.com');

    const { body } = await getJson(`/rest/api/3/issue/GWP-2070/worklog/${created.id}`);
    expect(WorklogSchema.safeParse(body).error).toBeUndefined();
    expect(body.comment.content[0].content[0].text).toBe('Added via test');
  });

  it("POST rejects a started date that isn't in Jira's format", async () => {
    const response = await fetch(`${base}/rest/api/2/issue/GWP-2070/worklog`, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ started: '2026-09-30T09:00:00.000Z', timeSpentSeconds: 3600 }),
    });
    expect(response.status).toBe(400);
    const body = await response.json();
    expect(Object.keys(body.errors)).toEqual(['started']);
  });

  it('POST v3 accepts only Atlassian Document Format comments', async () => {
    const post = (comment: unknown) =>
      fetch(`${base}/rest/api/3/issue/GWP-2070/worklog`, {
        method: 'POST',
        headers: JSON_HEADERS,
        body: JSON.stringify({
          started: '2026-09-30T09:00:00.000+0000',
          timeSpentSeconds: 900,
          comment,
        }),
      });
    expect((await post('plain text')).status).toBe(400);
    const accepted = await post({
      type: 'doc',
      version: 1,
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'ADF' }] }],
    });
    expect(accepted.status).toBe(201);
    expect((await accepted.json()).comment.content[0].content[0].text).toBe('ADF');
  });

  it('stores worklog properties and returns them only when expanded', async () => {
    const properties = [{ key: 'jira-timesheets', value: { generated: true, version: 1 } }];
    const response = await fetch(`${base}/rest/api/3/issue/GWP-2070/worklog?expand=properties`, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({
        started: '2026-09-30T09:00:00.000+0000',
        timeSpentSeconds: 900,
        properties,
      }),
    });
    expect(response.status).toBe(201);
    const created = await response.json();
    expect(WorklogSchema.safeParse(created).error).toBeUndefined();
    expect(created.properties).toEqual(properties);

    const plain = await getJson(`/rest/api/3/issue/GWP-2070/worklog/${created.id}`);
    expect(plain.body).not.toHaveProperty('properties');

    const page = await getJson('/rest/api/3/issue/GWP-2070/worklog?expand=properties');
    expect(PageOfWorklogsSchema.safeParse(page.body).error).toBeUndefined();
    const byId = new Map(
      page.body.worklogs.map((worklog: { id: string; properties: unknown }) => [
        worklog.id,
        worklog.properties,
      ]),
    );
    expect(byId.get(created.id)).toEqual(properties);
    expect(
      [...byId.values()].filter((value) => Array.isArray(value) && value.length === 0),
    ).toHaveLength(4);
  });

  it('POST rejects properties without a key or a value', async () => {
    for (const properties of [
      { key: 'x', value: 1 },
      [{ value: 1 }],
      [{ key: '', value: 1 }],
      [{ key: 'x' }],
    ]) {
      const response = await fetch(`${base}/rest/api/3/issue/GWP-2070/worklog`, {
        method: 'POST',
        headers: JSON_HEADERS,
        body: JSON.stringify({
          started: '2026-09-30T09:00:00.000+0000',
          timeSpentSeconds: 900,
          properties,
        }),
      });
      expect(response.status, JSON.stringify(properties)).toBe(400);
      expect(Object.keys((await response.json()).errors)).toEqual(['properties']);
    }
  });

  it('POST with an invalid body returns 400 with Jira-style errors', async () => {
    const response = await fetch(`${base}/rest/api/2/issue/GWP-2070/worklog`, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ started: 'not-a-date', timeSpentSeconds: -5 }),
    });
    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body.errorMessages).toEqual([]);
    expect(Object.keys(body.errors).sort()).toEqual(['started', 'timeSpentSeconds']);
  });

  it("DELETE removes the caller's own worklog but refuses someone else's", async () => {
    const { body } = await getJson('/rest/api/3/issue/GWP-2070/worklog');
    const mine = body.worklogs.find(
      (worklog: { author: { emailAddress: string } }) =>
        worklog.author.emailAddress === 'dev@example.com',
    );
    const theirs = body.worklogs.find(
      (worklog: { author: { emailAddress: string } }) =>
        worklog.author.emailAddress !== 'dev@example.com',
    );

    const refused = await fetch(`${base}/rest/api/3/issue/GWP-2070/worklog/${theirs.id}`, {
      method: 'DELETE',
      headers: DEV,
    });
    expect(refused.status).toBe(403);

    const deleted = await fetch(`${base}/rest/api/3/issue/GWP-2070/worklog/${mine.id}`, {
      method: 'DELETE',
      headers: DEV,
    });
    expect(deleted.status).toBe(204);
    const deletedAgain = await fetch(`${base}/rest/api/3/issue/GWP-2070/worklog/${mine.id}`, {
      method: 'DELETE',
      headers: DEV,
    });
    expect(deletedAgain.status).toBe(404);
    expect((await deletedAgain.json()).errorMessages).toEqual(['Worklog not found']);
  });

  it("PUT v3 updates the caller's own worklog, keeping what it leaves out", async () => {
    const { body } = await getJson('/rest/api/3/issue/GWP-2070/worklog');
    const mine = body.worklogs.find(
      (worklog: { author: { emailAddress: string } }) =>
        worklog.author.emailAddress === 'dev@example.com',
    );
    const theirs = body.worklogs.find(
      (worklog: { author: { emailAddress: string } }) =>
        worklog.author.emailAddress !== 'dev@example.com',
    );
    const put = (id: string, update: unknown) =>
      fetch(`${base}/rest/api/3/issue/GWP-2070/worklog/${id}`, {
        method: 'PUT',
        headers: JSON_HEADERS,
        body: JSON.stringify(update),
      });

    const response = await put(mine.id, {
      started: '2026-09-28T10:00:00.000+0000',
      timeSpentSeconds: 1800,
    });
    expect(response.status).toBe(200);
    const updated = await response.json();
    expect(WorklogSchema.safeParse(updated).error).toBeUndefined();
    expect(updated.started).toBe('2026-09-28T10:00:00.000+0000');
    expect(updated.timeSpentSeconds).toBe(1800);
    expect(updated.comment).toEqual(mine.comment);

    const commented = await put(mine.id, {
      comment: {
        type: 'doc',
        version: 1,
        content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Renamed' }] }],
      },
    });
    expect((await commented.json()).comment.content[0].content[0].text).toBe('Renamed');

    expect((await put(mine.id, { timeSpentSeconds: 0 })).status).toBe(400);
    expect((await put(mine.id, { comment: 'plain text' })).status).toBe(400);
    expect((await put(theirs.id, { timeSpentSeconds: 900 })).status).toBe(403);
    expect((await put('99999', { timeSpentSeconds: 900 })).status).toBe(404);
  });

  it("records every write's method, path and query until reset", async () => {
    await fetch(
      `${base}/rest/api/3/issue/GWP-2070/worklog?adjustEstimate=leave&notifyUsers=false`,
      {
        method: 'POST',
        headers: JSON_HEADERS,
        body: JSON.stringify({ started: '2026-09-30T09:00:00.000+0000', timeSpentSeconds: 900 }),
      },
    );
    await fetch(`${base}/rest/api/3/issue/GWP-2070/worklog/10001?notifyUsers=false`, {
      method: 'DELETE',
      headers: DEV,
    });
    await getJson('/rest/api/3/issue/GWP-2070/worklog');

    expect(writes()).toEqual([
      {
        method: 'POST',
        path: '/rest/api/3/issue/GWP-2070/worklog',
        query: { adjustEstimate: 'leave', notifyUsers: 'false' },
      },
      {
        method: 'DELETE',
        path: '/rest/api/3/issue/GWP-2070/worklog/10001',
        query: { notifyUsers: 'false' },
      },
    ]);
    resetMockJira();
    expect(writes()).toEqual([]);
  });

  it('rejects an adjustEstimate Jira does not know', async () => {
    const del = (adjustEstimate: string) =>
      fetch(`${base}/rest/api/3/issue/GWP-2070/worklog/10001?adjustEstimate=${adjustEstimate}`, {
        method: 'DELETE',
        headers: DEV,
      });
    const refused = await del('sometimes');
    expect(refused.status).toBe(400);
    expect(Object.keys((await refused.json()).errors)).toEqual(['adjustEstimate']);
    expect((await del('leave')).status).toBe(204);
  });

  it('accepts writes again once an issue is unlocked', async () => {
    lockIssue('GWP-2070');
    unlockIssue('GWP-2070');
    const response = await fetch(`${base}/rest/api/3/issue/GWP-2070/worklog`, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ started: '2026-09-30T09:00:00.000+0000', timeSpentSeconds: 900 }),
    });
    expect(response.status).toBe(201);
  });

  it('refuses writes to a locked issue with Jira-style errors', async () => {
    lockIssue('GWP-2070');
    const post = (key: string) =>
      fetch(`${base}/rest/api/3/issue/${key}/worklog`, {
        method: 'POST',
        headers: JSON_HEADERS,
        body: JSON.stringify({ started: '2026-09-30T09:00:00.000+0000', timeSpentSeconds: 900 }),
      });
    const refused = await post('GWP-2070');
    expect(refused.status).toBe(400);
    expect(await refused.json()).toEqual({
      errorMessages: ['You cannot log work on this issue: it is locked.'],
      errors: {},
    });
    const deleted = await fetch(`${base}/rest/api/3/issue/GWP-2070/worklog/10001`, {
      method: 'DELETE',
      headers: DEV,
    });
    expect(deleted.status).toBe(400);
    expect((await getJson('/rest/api/3/issue/GWP-2070/worklog')).response.status).toBe(200);
    expect((await post('GWP-2080')).status).toBe(201);

    resetMockJira();
    expect((await post('GWP-2070')).status).toBe(201);
  });

  it('fails the next writes as planned, with the given headers', async () => {
    const post = () =>
      fetch(`${base}/rest/api/3/issue/GWP-2070/worklog`, {
        method: 'POST',
        headers: JSON_HEADERS,
        body: JSON.stringify({ started: '2026-09-30T09:00:00.000+0000', timeSpentSeconds: 900 }),
      });

    failNext(429, 2, { 'Retry-After': '2' });
    // Reads are not writes: they neither fail nor use up the plan.
    expect((await getJson('/rest/api/3/issue/GWP-2070/worklog')).response.status).toBe(200);
    for (let i = 0; i < 2; i++) {
      const limited = await post();
      expect(limited.status).toBe(429);
      expect(limited.headers.get('retry-after')).toBe('2');
      expect((await limited.json()).errorMessages).toEqual(['Rate limit exceeded.']);
    }
    expect((await post()).status).toBe(201);

    failNext(500);
    expect((await post()).status).toBe(500);
    expect((await post()).status).toBe(201);

    failNext(401);
    const unauthorised = await post();
    expect(unauthorised.status).toBe(401);
    expect((await unauthorised.json()).errorMessages).toEqual([
      'Client must be authenticated to access this resource.',
    ]);
    expect((await post()).status).toBe(201);

    failNext(500, 3);
    resetMockJira();
    expect((await post()).status).toBe(201);
  });

  it('GET myself identifies the caller from their Basic credentials', async () => {
    const colleague = await getJson('/rest/api/3/myself', COLLEAGUE);
    expect(DashboardUserSchema.safeParse(colleague.body).error).toBeUndefined();
    expect(colleague.body.accountId).toBe('5d1f0f3c8e1a2b0c7a9d0002');

    const anonymous = await getJson('/rest/api/3/myself', {});
    expect(anonymous.body.emailAddress).toBe('dev@example.com');

    const malformed = await fetch(`${base}/rest/api/3/myself`, {
      headers: { Authorization: 'Basic !!!' },
    });
    expect(malformed.status).toBe(401);
  });

  it("JQL search finds issues carrying the caller's worklogs in a date range", async () => {
    const jql = encodeURIComponent(
      'worklogAuthor = currentUser() AND worklogDate >= "2026-09-28" AND worklogDate <= "2026-10-04"',
    );
    const dev = await getJson(`/rest/api/3/search/jql?jql=${jql}&fields=summary`);
    expect(SearchAndReconcileResultsSchema.safeParse(dev.body).error).toBeUndefined();
    expect(dev.body.issues.map((issue: { key: string }) => issue.key)).toEqual([
      'GWP-2070',
      'GWP-2080',
      'HR-1',
    ]);
    expect(dev.body.isLast).toBe(true);

    const colleague = await getJson(`/rest/api/3/search/jql?jql=${jql}`, COLLEAGUE);
    expect(colleague.body.issues.map((issue: { key: string }) => issue.key)).toEqual(['GWP-2070']);

    const nextWeek = encodeURIComponent(
      'worklogAuthor = currentUser() AND worklogDate >= "2026-10-05"',
    );
    expect((await getJson(`/rest/api/3/search/jql?jql=${nextWeek}`)).body.issues).toEqual([]);
  });

  it('JQL search pages with nextPageToken and rejects JQL it does not understand', async () => {
    const response = await fetch(`${base}/rest/api/3/search/jql`, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ jql: 'worklogAuthor = currentUser()', maxResults: 1 }),
    });
    const first = await response.json();
    expect(first.issues.map((issue: { key: string }) => issue.key)).toEqual(['GWP-2070']);
    expect(first.isLast).toBe(false);
    const second = await getJson(
      `/rest/api/3/search/jql?jql=worklogAuthor%3DcurrentUser()&maxResults=1&nextPageToken=${first.nextPageToken}`,
    );
    expect(second.body.issues.map((issue: { key: string }) => issue.key)).toEqual(['GWP-2080']);
    expect(second.body.isLast).toBe(false);

    expect((await getJson('/rest/api/3/search/jql?jql=project%20%3D%20GWP')).response.status).toBe(
      400,
    );
  });

  it('GET issue returns the fields asked for, and 404 for keys that do not exist', async () => {
    const { response, body } = await getJson('/rest/api/3/issue/GWP-2070?fields=summary');
    expect(response.status).toBe(200);
    expect(IssueSchema.safeParse(body).error).toBeUndefined();
    expect(body).toMatchObject({
      key: 'GWP-2070',
      fields: { summary: 'Rate limiting for the public API' },
    });
    expect((await getJson('/rest/api/3/issue/NOPE-1?fields=summary')).response.status).toBe(404);
  });

  it("knows the scheduled meetings' tickets before any work is logged on them", async () => {
    for (const [key, summary] of [
      ['OPS-12', 'Team ceremonies'],
      ['OPS-20', 'Architecture'],
      ['TRAIN-3', 'Training'],
    ]) {
      const { response, body } = await getJson(`/rest/api/3/issue/${key}?fields=summary`);
      expect(response.status).toBe(200);
      expect(body).toMatchObject({ key, fields: { summary } });
    }
  });

  it('stores user properties for the caller only', async () => {
    const path =
      '/rest/api/3/user/properties/jira-timesheets.test?accountId=5d1f0f3c8e1a2b0c7a9d0001';
    expect((await getJson(path)).response.status).toBe(404);

    const put = (value: unknown, headers = JSON_HEADERS) =>
      fetch(`${base}${path}`, { method: 'PUT', headers, body: JSON.stringify(value) });
    expect((await put({ n: 1 })).status).toBe(201);
    expect((await put({ n: 2 })).status).toBe(200);
    const { response, body } = await getJson(path);
    expect(response.status).toBe(200);
    expect(EntityPropertySchema.safeParse(body).error).toBeUndefined();
    expect(body).toEqual({ key: 'jira-timesheets.test', value: { n: 2 } });

    const keys = await getJson('/rest/api/3/user/properties?accountId=5d1f0f3c8e1a2b0c7a9d0001');
    expect(PropertyKeysSchema.safeParse(keys.body).error).toBeUndefined();
    expect(keys.body.keys.map((entry: { key: string }) => entry.key)).toEqual([
      'jira-timesheets.test',
    ]);

    expect((await put({ n: 3 }, { ...COLLEAGUE, 'Content-Type': 'application/json' })).status).toBe(
      403,
    );
  });

  it('sends no CORS headers, like Jira Cloud', async () => {
    const preflight = await fetch(`${base}/rest/api/3/issue/GWP-2070/worklog`, {
      method: 'OPTIONS',
      headers: { Origin: 'http://localhost:4200', 'Access-Control-Request-Method': 'GET' },
    });
    expect(preflight.headers.get('access-control-allow-origin')).toBeNull();
    const get = await fetch(`${base}/rest/api/3/issue/GWP-2070/worklog`, {
      headers: { Origin: 'http://localhost:4200' },
    });
    expect(get.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('refuses writes with a browser user agent, even with the no-check token, like Jira Cloud', async () => {
    const post = (userAgent: string) =>
      fetch(`${base}/rest/api/3/issue/GWP-2070/worklog`, {
        method: 'POST',
        headers: { ...JSON_HEADERS, 'User-Agent': userAgent, 'X-Atlassian-Token': 'no-check' },
        body: JSON.stringify({ started: '2026-09-30T09:00:00.000+0000', timeSpentSeconds: 900 }),
      });
    const browser = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/141.0 Safari/537.36';

    const refused = await post(browser);
    expect(refused.status).toBe(403);
    expect(await refused.text()).toBe('XSRF check failed');
    expect((await post('jira-timesheets-relay')).status).toBe(201);
    const read = await fetch(`${base}/rest/api/3/issue/GWP-2070/worklog`, {
      headers: { ...DEV, 'User-Agent': browser },
    });
    expect(read.status).toBe(200);
  });

  describe('issue activity', () => {
    const search = async (jql: string, fields = 'summary', headers = DEV) => {
      const { response, body } = await getJson(
        `/rest/api/3/search/jql?jql=${encodeURIComponent(jql)}&fields=${fields}`,
        headers,
      );
      expect(response.status).toBe(200);
      expect(SearchAndReconcileResultsSchema.safeParse(body).error).toBeUndefined();
      return body.issues as { key: string; fields: Record<string, unknown> }[];
    };
    const keys = (issues: { key: string }[]) => issues.map((issue) => issue.key);

    it('GET myself includes the time zone', async () => {
      const { body } = await getJson('/rest/api/3/myself');
      expect(body.timeZone).toBe('Etc/UTC');
    });

    it('GET status lists statuses with their categories', async () => {
      const { body } = await getJson('/rest/api/3/status');
      for (const status of body) {
        expect(StatusDetailsSchema.safeParse(status).error).toBeUndefined();
      }
      expect(
        body.map(
          (status: { id: string; name: string; statusCategory: { key: string } }) =>
            `${status.id} ${status.name} ${status.statusCategory.key}`,
        ),
      ).toEqual([
        '10000 To Do new',
        '3 In Progress indeterminate',
        '10001 In Review indeterminate',
        '10002 In Test indeterminate',
        '10003 Done done',
      ]);
    });

    it('GET field lists a custom user field named Tester', async () => {
      const { body } = await getJson('/rest/api/3/field');
      for (const field of body) {
        expect(FieldDetailsSchema.safeParse(field).error).toBeUndefined();
      }
      const tester = body.find((field: { name: string }) => field.name === 'Tester');
      expect(tester).toEqual(
        expect.objectContaining({
          id: 'customfield_10050',
          custom: true,
          schema: expect.objectContaining({ type: 'user', customId: 10050 }),
          clauseNames: ['cf[10050]', 'Tester'],
        }),
      );
    });

    it('GET changelog returns status changes by you and by others, a page at a time', async () => {
      const { body } = await getJson('/rest/api/3/issue/API-87/changelog');
      expect(PageChangelogSchema.safeParse(body).error).toBeUndefined();
      expect(
        body.values.map(
          (history: {
            author: { emailAddress: string };
            created: string;
            items: { fieldId: string; fromString: string; toString: string }[];
          }) =>
            `${history.author.emailAddress} ${history.created} ${history.items[0].fieldId} ` +
            `${history.items[0].fromString} → ${history.items[0].toString}`,
        ),
      ).toEqual([
        'colleague@example.com 2026-09-22T09:00:00.000+0000 status To Do → In Progress',
        'colleague@example.com 2026-09-28T14:00:00.000+0000 status In Progress → In Test',
        'dev@example.com 2026-10-01T11:20:00.000+0000 status In Test → Done',
      ]);
      expect(body.values[2].items[0]).toEqual(
        expect.objectContaining({ from: '10002', to: '10003' }),
      );

      const first = await getJson('/rest/api/3/issue/DOC-12/changelog?startAt=0&maxResults=50');
      expect(first.body).toEqual(
        expect.objectContaining({ startAt: 0, maxResults: 50, total: 62, isLast: false }),
      );
      expect(first.body.values).toHaveLength(50);
      const last = await getJson('/rest/api/3/issue/DOC-12/changelog?startAt=50&maxResults=50');
      expect(last.body.values).toHaveLength(12);
      expect(last.body.isLast).toBe(true);

      expect((await getJson('/rest/api/3/issue/NOPE-1/changelog')).response.status).toBe(404);
    });

    it('GET comment returns comments by you and by others, a page at a time', async () => {
      const { body } = await getJson('/rest/api/3/issue/WEB-142/comment');
      expect(PageOfCommentsSchema.safeParse(body).error).toBeUndefined();
      expect(
        body.comments.map(
          (comment: { author: { emailAddress: string }; created: string }) =>
            `${comment.author.emailAddress} ${comment.created}`,
        ),
      ).toEqual([
        'dev@example.com 2026-09-30T10:35:00.000+0000',
        'colleague@example.com 2026-09-30T11:00:00.000+0000',
      ]);
      expect(body.comments[0].body.type).toBe('doc');

      const page = await getJson('/rest/api/3/issue/DOC-12/comment?startAt=50&maxResults=50');
      expect(page.body).toEqual(
        expect.objectContaining({ startAt: 50, maxResults: 50, total: 61 }),
      );
      expect(page.body.comments).toHaveLength(11);
    });

    it("JQL updatedBy finds issues with the account's changes or comments", async () => {
      const mine = await search(
        'issue in updatedBy("5d1f0f3c8e1a2b0c7a9d0001", "2026-09-21", "2026-10-12")',
      );
      expect(keys(mine)).toEqual(['API-87', 'DOC-12', 'WEB-142', 'WEB-150']);
      const theirs = await search('issue in updatedBy("5d1f0f3c8e1a2b0c7a9d0002")');
      expect(keys(theirs)).toEqual(['API-87', 'APP-9', 'DOC-12', 'WEB-142']);
    });

    it('JQL joins the touched-issue clauses with OR and parentheses, and finds tickets you test', async () => {
      const jql =
        'issue in updatedBy("5d1f0f3c8e1a2b0c7a9d0099", "2026-09-21", "2026-10-12")' +
        ' OR (worklogAuthor = currentUser() AND worklogDate >= "2026-09-21" AND worklogDate <= "2026-10-12")' +
        ' OR (cf[10050] = currentUser() AND updated >= "2026-09-21")';
      const issues = await search(jql, 'summary,status,assignee,created,customfield_10050');
      expect(keys(issues)).toEqual(['API-87', 'GWP-2070', 'GWP-2080', 'HR-1']);
      const tested = issues[0].fields;
      expect(tested['summary']).toBe('Rate limit headers');
      expect((tested['status'] as { id: string }).id).toBe('10003');
      expect((tested['assignee'] as { accountId: string }).accountId).toBe(
        '5d1f0f3c8e1a2b0c7a9d0002',
      );
      expect((tested['customfield_10050'] as { accountId: string }).accountId).toBe(
        '5d1f0f3c8e1a2b0c7a9d0001',
      );
      expect(tested['created']).toBe('2026-09-15T10:00:00.000+0000');

      expect(keys(await search('cf[10050] = currentUser() AND updated >= "2026-10-02"'))).toEqual(
        [],
      );
      expect(keys(await search('cf[10050] = currentUser()', 'summary', COLLEAGUE))).toEqual([]);
    });

    it('JQL finds the issues assigned to you in the In Progress category', async () => {
      const issues = await search(
        'assignee = currentUser() AND statusCategory = "In Progress"',
        'summary,statuscategorychangedate',
      );
      expect(
        issues.map((issue) => `${issue.key} ${issue.fields['statuscategorychangedate']}`),
      ).toEqual(['WEB-142 2026-09-29T09:40:00.000+0000', 'WEB-150 2026-09-24T16:40:00.000+0000']);
      const colleague = await search(
        'assignee = currentUser() AND statusCategory = "In Progress"',
        'summary',
        COLLEAGUE,
      );
      expect(keys(colleague)).toEqual(['APP-9', 'DOC-12']);
    });

    it('JQL refuses custom fields and clauses it does not know', async () => {
      for (const jql of [
        'cf[10020] = currentUser()',
        'statusCategory = "Somewhere"',
        '(assignee = currentUser()',
        'assignee = currentUser() OR',
      ]) {
        const { response } = await getJson(`/rest/api/3/search/jql?jql=${encodeURIComponent(jql)}`);
        expect(response.status).toBe(400);
      }
    });
  });

  it('unknown routes return 404', async () => {
    const { response, body } = await getJson('/rest/api/2/issue/GWP-2070/comments');
    expect(response.status).toBe(404);
    expect(body.errorMessages).toEqual(['Not found']);
  });
});
