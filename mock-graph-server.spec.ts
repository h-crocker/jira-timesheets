import type * as http from 'node:http';
import server from './mock-graph-server';

const { startServer, stopServer, resetMockGraph, seedWeekStart, setPageLimit, throttleNext } =
  server;
const AUTH = { Authorization: 'Bearer mock' };
// A Wednesday; the seed week is Monday 28 September 2026.
const NOW = new Date('2026-09-30T12:00:00Z');
const MONDAY = '2026-09-28T00:00:00Z';
const NEXT_MONDAY = '2026-10-05T00:00:00Z';

interface Page<T> {
  value: T[];
  '@odata.nextLink'?: string;
}

describe('mock Graph server', () => {
  let graph: http.Server;
  let base: string;

  beforeAll(async () => {
    graph = await startServer(0);
    const address = graph.address();
    if (address === null || typeof address !== 'object') {
      throw new Error('Server address is not available');
    }
    base = `http://localhost:${address.port}/v1.0`;
  });

  afterAll(async () => {
    await stopServer(graph);
  });

  beforeEach(() => resetMockGraph(NOW));

  const get = async (path: string, headers: Record<string, string> = AUTH) => {
    const response = await fetch(path.startsWith('http') ? path : `${base}${path}`, { headers });
    return { response, body: await response.json() };
  };

  /** Every item, following @odata.nextLink; also how many pages it took. */
  const getAll = async <T>(path: string) => {
    const items: T[] = [];
    let next: string | undefined = path;
    let pages = 0;
    while (next !== undefined) {
      const { body } = (await get(next)) as { body: Page<T> };
      items.push(...body.value);
      next = body['@odata.nextLink'];
      pages++;
    }
    return { items, pages };
  };

  const calendarView = (extra = '') =>
    `/me/calendarView?startDateTime=${MONDAY}&endDateTime=${NEXT_MONDAY}${extra}`;

  it('seeds the week the mock was reset in, starting on Monday', () => {
    expect(seedWeekStart().toISOString()).toBe('2026-09-28T00:00:00.000Z');
    resetMockGraph(new Date('2026-10-04T23:00:00Z'));
    expect(seedWeekStart().toISOString()).toBe('2026-09-28T00:00:00.000Z');
    resetMockGraph(new Date('2026-10-05T00:00:00Z'));
    expect(seedWeekStart().toISOString()).toBe('2026-10-05T00:00:00.000Z');
  });

  it('requires a bearer token and sends CORS headers', async () => {
    const { response, body } = await get('/me', {});
    expect(response.status).toBe(401);
    expect(body.error.code).toBe('InvalidAuthenticationToken');

    const preflight = await fetch(`${base}/me`, {
      method: 'OPTIONS',
      headers: { Origin: 'http://localhost:4200', 'Access-Control-Request-Method': 'GET' },
    });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get('access-control-allow-headers')).toContain('Authorization');
    expect(preflight.headers.get('access-control-allow-headers')).toContain('Prefer');
    const ok = await get('/me');
    expect(ok.response.headers.get('access-control-allow-origin')).toBe('*');
  });

  it('returns the signed-in user', async () => {
    const { body } = await get('/me');
    expect(body).toMatchObject({ displayName: 'Mock User', mail: 'mock.user@example.com' });
    expect(body.id).toBe(server.ME_ID);
  });

  it("lists the week's calendar events in order, in UTC, with only the selected fields", async () => {
    const { response, body } = await get(
      calendarView('&$top=100&$select=subject,start,end,isOrganizer'),
      { ...AUTH, Prefer: 'outlook.timezone="UTC"' },
    );
    expect(response.headers.get('preference-applied')).toBe('outlook.timezone="UTC"');
    const items = (body as Page<Record<string, unknown>>).value;
    expect(items.map((item) => item['subject'])).toEqual([
      'Daily stand-up',
      'Sprint planning',
      'Daily stand-up',
      'Design review: card list',
      'Hack day',
      'Daily stand-up',
      'Lunch talk: accessible forms',
      'Daily stand-up',
      'Release sync',
      'Town hall',
      'Daily stand-up',
      'Architecture forum',
      'Out of office',
    ]);
    expect(items[0]).toEqual({
      '@odata.etag': 'W/"evt-standup-0"',
      id: 'evt-standup-0',
      subject: 'Daily stand-up',
      start: { dateTime: '2026-09-28T09:30:00.0000000', timeZone: 'UTC' },
      end: { dateTime: '2026-09-28T09:45:00.0000000', timeZone: 'UTC' },
      isOrganizer: false,
    });
  });

  it('describes each kind of seeded event the way Graph does', async () => {
    const { items } = await getAll<Record<string, unknown>>(calendarView('&$top=100'));
    const byId = Object.fromEntries(items.map((item) => [item['id'], item]));
    expect(byId['evt-standup-2']).toMatchObject({
      seriesMasterId: 'series-standup',
      type: 'occurrence',
      responseStatus: { response: 'accepted' },
    });
    expect(byId['evt-planning-0']).toMatchObject({ seriesMasterId: 'series-planning' });
    expect(byId['evt-design-review']).toMatchObject({
      isOrganizer: true,
      responseStatus: { response: 'organizer' },
      type: 'singleInstance',
    });
    expect(byId['evt-lunch-talk']).toMatchObject({
      responseStatus: { response: 'tentativelyAccepted' },
    });
    expect(byId['evt-town-hall']).toMatchObject({ responseStatus: { response: 'declined' } });
    expect(byId['evt-cancelled']).toMatchObject({ isCancelled: true });
    expect(byId['evt-hack-day']).toMatchObject({
      isAllDay: true,
      start: { dateTime: '2026-09-30T00:00:00.0000000' },
      end: { dateTime: '2026-10-01T00:00:00.0000000' },
    });
    expect(byId['evt-out-of-office']).toMatchObject({
      showAs: 'oof',
      start: { dateTime: '2026-10-02T13:00:00.0000000' },
    });
    expect(byId['evt-last-week']).toBeUndefined();
  });

  it('pages the calendar view with @odata.nextLink, ten at a time by default', async () => {
    const first = await get(calendarView());
    expect(first.body.value).toHaveLength(10);
    expect(first.body['@odata.nextLink']).toContain('$skiptoken=10');
    const { items, pages } = await getAll(calendarView('&$top=4'));
    expect(items).toHaveLength(13);
    expect(pages).toBe(4);
  });

  it('asks for a time window on the calendar view', async () => {
    const { response, body } = await get('/me/calendarView');
    expect(response.status).toBe(400);
    expect(body.error.code).toBe('ErrorInvalidParameter');
  });

  it('lists chats by their last message, newest first, with a preview', async () => {
    const { body } = await get(
      '/me/chats?$expand=lastMessagePreview&$orderby=lastMessagePreview/createdDateTime desc&$top=50',
    );
    const items = (body as Page<{ topic: string | null; lastMessagePreview: unknown }>).value;
    expect(items.map((chat) => chat.topic)).toEqual([
      null,
      'Web team',
      'Lunch plans',
      'Old project',
    ]);
    expect(items[0].lastMessagePreview).toMatchObject({
      createdDateTime: '2026-10-01T11:12:00.000Z',
      messageType: 'message',
    });
  });

  it('pages chats and caps pages at the page limit', async () => {
    setPageLimit(3);
    const { items, pages } = await getAll('/me/chats?$top=50');
    expect(items).toHaveLength(4);
    expect(pages).toBe(2);
  });

  it("lists a chat's messages newest first, filtered by creation time and paged", async () => {
    const chat = encodeURIComponent('19:web-team@thread.v2');
    const { items, pages } = await getAll<{
      createdDateTime: string;
      messageType: string;
      from: { user: { id: string } } | null;
      body: { contentType: string; content: string };
    }>(
      `/me/chats/${chat}/messages?$top=4&$orderby=createdDateTime desc&$filter=createdDateTime lt 2026-09-30T14:06:00Z`,
    );
    expect(pages).toBe(2);
    expect(items.map((item) => item.createdDateTime)).toEqual([
      '2026-09-30T14:05:00.000Z',
      '2026-09-30T14:03:00.000Z',
      '2026-09-30T14:02:00.000Z',
      '2026-09-29T11:20:00.000Z',
      '2026-09-28T10:12:00.000Z',
      '2026-09-28T10:10:00.000Z',
      '2026-09-28T10:05:00.000Z',
    ]);
    expect(items[4]).toMatchObject({ messageType: 'systemEventMessage', from: null });
    expect(items[0].from?.user.id).toBe(server.ME_ID);
    expect(items[3].body).toEqual({
      contentType: 'html',
      content: expect.stringContaining('WEB-150'),
    });
  });

  it('refuses filters it does not understand and chats that do not exist', async () => {
    const chat = encodeURIComponent('19:web-team@thread.v2');
    expect((await get(`/me/chats/${chat}/messages?$filter=subject eq 'x'`)).response.status).toBe(
      400,
    );
    expect((await get('/me/chats/19%3Anope/messages')).response.status).toBe(404);
  });

  it('can throttle requests with 429 and Retry-After', async () => {
    throttleNext(2);
    const first = await get('/me');
    expect(first.response.status).toBe(429);
    expect(first.response.headers.get('retry-after')).toBe('0');
    expect((await get('/me')).response.status).toBe(429);
    expect((await get('/me')).response.status).toBe(200);
  });
});
