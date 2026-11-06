import type { IncomingMessage, Server, ServerResponse } from 'node:http';

const http = require('node:http') as typeof import('node:http');

// A stand-in for the slice of Microsoft Graph (v1.0) the app reads: the signed-in user, their
// calendar view, their Teams chats and the messages in them. Responses follow Graph's shapes and
// page with @odata.nextLink. Graph sends CORS headers, so the app calls it directly; so does the
// mock. Any bearer token is accepted (the app sends "mock").
//
// The seed is "this week": the Monday-to-Friday around the time the mock was reset (UTC), so the
// mock shows meetings and chats whenever you try the app by hand.

type ShowAs = 'free' | 'tentative' | 'busy' | 'oof' | 'workingElsewhere' | 'unknown';
type ResponseKind =
  'none' | 'organizer' | 'tentativelyAccepted' | 'accepted' | 'declined' | 'notResponded';

interface MockEvent {
  id: string;
  subject: string;
  start: Date;
  end: Date;
  isAllDay: boolean;
  isCancelled: boolean;
  showAs: ShowAs;
  response: ResponseKind;
  organizer: Person;
  seriesMasterId: string | null;
}

interface Person {
  id: string;
  name: string;
  address: string;
}

interface MockMessage {
  id: string;
  createdDateTime: Date;
  /** Null for a system event (someone joined, the topic changed). */
  from: Person | null;
  content: string;
}

interface MockChat {
  id: string;
  topic: string | null;
  chatType: 'oneOnOne' | 'group';
  messages: MockMessage[];
}

const DEFAULT_PORT = 3002;
const DEFAULT_PAGE_SIZE = 10;
const DEFAULT_PAGE_LIMIT = 50;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

// Invented people and ids.
const ME: Person = {
  id: '0a1b2c3d-0000-4000-8000-000000000001',
  name: 'Mock User',
  address: 'mock.user@example.com',
};
const SAM: Person = {
  id: '0a1b2c3d-0000-4000-8000-000000000002',
  name: 'Sam Rivera',
  address: 'sam.rivera@example.com',
};
const JO: Person = {
  id: '0a1b2c3d-0000-4000-8000-000000000003',
  name: 'Jo Patel',
  address: 'jo.patel@example.com',
};
const ALEX: Person = {
  id: '0a1b2c3d-0000-4000-8000-000000000004',
  name: 'Alex Morgan',
  address: 'alex.morgan@example.com',
};

let events: MockEvent[] = [];
let chats: MockChat[] = [];
let weekStart = new Date(0);
let pageLimit = DEFAULT_PAGE_LIMIT;
let throttled = 0;
let activeServer: Server | null = null;

/** The Monday (00:00 UTC) of the week `now` is in. */
function mondayOf(now: Date): Date {
  const day = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  return new Date(day.getTime() - ((day.getUTCDay() + 6) % 7) * MS_PER_DAY);
}

/** A time in the seed week: `day` 0 is Monday; `time` is 'HH:MM' UTC. */
function at(day: number, time: string): Date {
  const [hours, minutes] = time.split(':').map(Number);
  return new Date(weekStart.getTime() + day * MS_PER_DAY + (hours * 60 + minutes) * 60_000);
}

function meeting(
  id: string,
  subject: string,
  day: number,
  from: string,
  to: string,
  extra: Partial<MockEvent> = {},
): MockEvent {
  return {
    id,
    subject,
    start: at(day, from),
    end: at(day, to),
    isAllDay: false,
    isCancelled: false,
    showAs: 'busy',
    response: 'accepted',
    organizer: SAM,
    seriesMasterId: null,
    ...extra,
  };
}

function seedEvents(): MockEvent[] {
  const standUps = [0, 1, 2, 3, 4].map((day) =>
    meeting(`evt-standup-${day}`, 'Daily stand-up', day, '09:30', '09:45', {
      seriesMasterId: 'series-standup',
    }),
  );
  return [
    ...standUps,
    meeting('evt-planning-0', 'Sprint planning', 0, '10:00', '11:30', {
      seriesMasterId: 'series-planning',
      organizer: JO,
    }),
    meeting('evt-design-review', 'Design review: card list', 1, '14:00', '15:00', {
      response: 'organizer',
      organizer: ME,
    }),
    meeting('evt-lunch-talk', 'Lunch talk: accessible forms', 2, '12:00', '13:00', {
      response: 'tentativelyAccepted',
      showAs: 'tentative',
      organizer: ALEX,
    }),
    meeting('evt-cancelled', 'Release sync', 3, '11:00', '11:30', {
      isCancelled: true,
      showAs: 'free',
      organizer: JO,
    }),
    meeting('evt-town-hall', 'Town hall', 3, '16:00', '17:00', {
      response: 'declined',
      showAs: 'free',
      organizer: ALEX,
    }),
    meeting('evt-architecture', 'Architecture forum', 4, '10:00', '11:00', {
      response: 'notResponded',
      showAs: 'tentative',
      organizer: ALEX,
    }),
    {
      ...meeting('evt-hack-day', 'Hack day', 2, '00:00', '00:00', {
        isAllDay: true,
        showAs: 'free',
        organizer: JO,
      }),
      end: at(3, '00:00'),
    },
    meeting('evt-out-of-office', 'Out of office', 4, '13:00', '17:30', {
      response: 'organizer',
      showAs: 'oof',
      organizer: ME,
    }),
    // The Friday before: outside the week.
    meeting('evt-last-week', 'Retrospective', -3, '15:00', '16:00', { organizer: JO }),
  ];
}

function message(id: string, from: Person | null, day: number, time: string, content: string) {
  return { id, from, createdDateTime: at(day, time), content };
}

function seedChats(): MockChat[] {
  // A burst of quick messages with no ticket key, a minute or two apart.
  const burst = ['14:02', '14:03', '14:05', '14:06', '14:08', '14:11'].map((time, index) =>
    message(`17${index}00`, ME, 2, time, `<p>Checking the build, step ${index + 1}</p>`),
  );
  return [
    {
      id: '19:web-team@thread.v2',
      topic: 'Web team',
      chatType: 'group',
      messages: [
        message('10100', ME, 0, '10:05', '<p>Picked up <strong>WEB-142</strong> card list</p>'),
        message('10200', JO, 0, '10:10', '<p>Thanks!</p>'),
        message('10300', null, 0, '10:12', '<systemEventMessage/>'),
        message(
          '10400',
          ME,
          1,
          '11:20',
          '<div>Paging for <a href="https://example.atlassian.net/browse/WEB-150">WEB-150</a> &amp; filters is up</div>',
        ),
        ...burst,
        message('10500', JO, 2, '14:15', '<p>Looks green</p>'),
      ],
    },
    {
      id: '19:mock-user_sam-rivera@unq.gbl.spaces',
      topic: null,
      chatType: 'oneOnOne',
      messages: [
        message('20100', SAM, 1, '09:00', '<p>Can you check API-87 today?</p>'),
        message('20200', ME, 3, '11:10', '<p>API-87&nbsp;headers look right. DOC-12 next?</p>'),
        message('20300', ME, 3, '11:12', '<p>Back in five</p>'),
      ],
    },
    {
      id: '19:lunch@thread.v2',
      topic: 'Lunch plans',
      chatType: 'group',
      messages: [
        message('30100', ALEX, 1, '11:45', '<p>Noodles?</p>'),
        message('30200', ME, 1, '11:46', '<p>Yes please</p>'),
      ],
    },
    {
      // Quiet since last week: the app stops listing chats here.
      id: '19:old-project@thread.v2',
      topic: 'Old project',
      chatType: 'group',
      messages: [message('40100', ME, -4, '10:00', '<p>Wrapping up WEB-142</p>')],
    },
  ];
}

/** Reseeds "this week" around `now`, clears throttling and resets the page limit. */
function resetMockGraph(now: Date = new Date()): void {
  weekStart = mondayOf(now);
  events = seedEvents();
  chats = seedChats();
  pageLimit = DEFAULT_PAGE_LIMIT;
  throttled = 0;
}

/** The Monday the seed week starts on (00:00 UTC). */
function seedWeekStart(): Date {
  return new Date(weekStart);
}

/** The most items any page holds, whatever $top asks for; lower it to test paging. */
function setPageLimit(limit: number): void {
  pageLimit = limit;
}

/** Answers the next `count` requests with 429 and `Retry-After: 0`, as Graph does when busy. */
function throttleNext(count: number): void {
  throttled = count;
}

/** Graph's dateTimeTimeZone, in UTC as the app asks with `Prefer: outlook.timezone="UTC"`. */
function graphDateTime(date: Date) {
  return { dateTime: date.toISOString().replace(/\.\d{3}Z$/, '.0000000'), timeZone: 'UTC' };
}

function send(res: ServerResponse, status: number, body: unknown, headers = {}): void {
  res.writeHead(status, {
    'Content-Type': 'application/json; odata.metadata=minimal; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Expose-Headers': 'Retry-After, Preference-Applied',
    ...headers,
  });
  res.end(JSON.stringify(body));
}

function sendError(res: ServerResponse, status: number, code: string, message: string): void {
  send(res, status, { error: { code, message } });
}

/** One page of `items`, with @odata.nextLink to the next when there is one. */
function sendPage(
  res: ServerResponse,
  url: URL,
  context: string,
  items: unknown[],
  defaultSize = DEFAULT_PAGE_SIZE,
  headers = {},
): void {
  const top = Number(url.searchParams.get('$top')) || defaultSize;
  const size = Math.max(1, Math.min(top, pageLimit));
  const skip = Math.max(0, Number(url.searchParams.get('$skiptoken')) || 0);
  const body: Record<string, unknown> = {
    '@odata.context': `${url.origin}/v1.0/$metadata#${context}`,
    value: items.slice(skip, skip + size),
  };
  if (skip + size < items.length) {
    const next = new URL(url);
    next.searchParams.set('$skiptoken', String(skip + size));
    // Graph leaves the $ of its query options unescaped.
    body['@odata.nextLink'] = next.toString().replaceAll('%24', '$');
  }
  send(res, 200, body, headers);
}

/** Keeps only the properties `$select` names (and the id), as Graph does. */
function select(url: URL, item: Record<string, unknown>): Record<string, unknown> {
  const fields = url.searchParams.get('$select');
  if (fields === null) {
    return item;
  }
  const keep = new Set(['id', '@odata.etag', ...fields.split(',').map((field) => field.trim())]);
  return Object.fromEntries(Object.entries(item).filter(([key]) => keep.has(key)));
}

function eventJson(event: MockEvent): Record<string, unknown> {
  return {
    '@odata.etag': `W/"${event.id}"`,
    id: event.id,
    subject: event.subject,
    start: graphDateTime(event.start),
    end: graphDateTime(event.end),
    isAllDay: event.isAllDay,
    isCancelled: event.isCancelled,
    showAs: event.showAs,
    responseStatus: { response: event.response, time: '0001-01-01T00:00:00Z' },
    seriesMasterId: event.seriesMasterId,
    type: event.seriesMasterId === null ? 'singleInstance' : 'occurrence',
    organizer: { emailAddress: { name: event.organizer.name, address: event.organizer.address } },
    isOrganizer: event.organizer === ME,
    bodyPreview: '',
  };
}

function messageJson(chat: MockChat, item: MockMessage): Record<string, unknown> {
  const created = item.createdDateTime.toISOString();
  return {
    id: item.id,
    replyToId: null,
    etag: item.id,
    messageType: item.from === null ? 'systemEventMessage' : 'message',
    createdDateTime: created,
    lastModifiedDateTime: created,
    deletedDateTime: null,
    subject: null,
    chatId: chat.id,
    from:
      item.from === null
        ? null
        : {
            application: null,
            device: null,
            user: {
              '@odata.type': '#microsoft.graph.teamworkUserIdentity',
              id: item.from.id,
              displayName: item.from.name,
              userIdentityType: 'aadUser',
            },
          },
    body: { contentType: 'html', content: item.content },
    attachments: [],
    mentions: [],
    reactions: [],
  };
}

function newestFirst(chat: MockChat): MockMessage[] {
  return [...chat.messages].sort(
    (a, b) => b.createdDateTime.getTime() - a.createdDateTime.getTime(),
  );
}

function chatJson(url: URL, chat: MockChat): Record<string, unknown> {
  const latest = newestFirst(chat)[0];
  const expand = url.searchParams.get('$expand') ?? '';
  return {
    id: chat.id,
    topic: chat.topic,
    chatType: chat.chatType,
    createdDateTime: chat.messages[0]?.createdDateTime.toISOString() ?? null,
    lastUpdatedDateTime: latest?.createdDateTime.toISOString() ?? null,
    tenantId: '0a1b2c3d-0000-4000-8000-0000000000ff',
    ...(expand.includes('lastMessagePreview')
      ? {
          lastMessagePreview:
            latest === undefined
              ? null
              : {
                  id: latest.id,
                  createdDateTime: latest.createdDateTime.toISOString(),
                  isDeleted: false,
                  messageType: latest.from === null ? 'systemEventMessage' : 'message',
                  body: { contentType: 'html', content: latest.content },
                  from:
                    latest.from === null
                      ? null
                      : { user: { id: latest.from.id, displayName: latest.from.name } },
                },
        }
      : {}),
  };
}

/** The `createdDateTime lt|le|gt|ge <date>` clauses of a messages $filter, joined by "and". */
function parseMessageFilter(filter: string | null): ((at: Date) => boolean) | null {
  if (filter === null) {
    return () => true;
  }
  const tests: Array<(at: Date) => boolean> = [];
  for (const clause of filter.split(/\s+and\s+/)) {
    const match = /^createdDateTime (lt|le|gt|ge) (\S+)$/.exec(clause.trim());
    const bound = match === null ? NaN : Date.parse(match[2]);
    if (match === null || Number.isNaN(bound)) {
      return null;
    }
    const op = match[1];
    tests.push((date) => {
      const time = date.getTime();
      return op === 'lt'
        ? time < bound
        : op === 'le'
          ? time <= bound
          : op === 'gt'
            ? time > bound
            : time >= bound;
    });
  }
  return (date) => tests.every((test) => test(date));
}

function handleCalendarView(req: IncomingMessage, res: ServerResponse, url: URL): void {
  const from = Date.parse(url.searchParams.get('startDateTime') ?? '');
  const to = Date.parse(url.searchParams.get('endDateTime') ?? '');
  if (Number.isNaN(from) || Number.isNaN(to)) {
    sendError(
      res,
      400,
      'ErrorInvalidParameter',
      "This request requires a time window specified by the query string parameters 'startDateTime' and 'endDateTime'.",
    );
    return;
  }
  const prefer = String(req.headers['prefer'] ?? '');
  const found = events
    .filter((event) => event.start.getTime() < to && event.end.getTime() > from)
    .sort((a, b) => a.start.getTime() - b.start.getTime())
    .map((event) => select(url, eventJson(event)));
  sendPage(res, url, "users('me')/calendarView", found, DEFAULT_PAGE_SIZE, {
    ...(prefer.includes('outlook.timezone')
      ? { 'Preference-Applied': 'outlook.timezone="UTC"' }
      : {}),
  });
}

function handleChats(res: ServerResponse, url: URL): void {
  const ordered = [...chats];
  if ((url.searchParams.get('$orderby') ?? '').startsWith('lastMessagePreview/createdDateTime')) {
    const latest = (chat: MockChat) => newestFirst(chat)[0]?.createdDateTime.getTime() ?? 0;
    ordered.sort((a, b) => latest(b) - latest(a));
  }
  sendPage(
    res,
    url,
    'chats',
    ordered.map((chat) => chatJson(url, chat)),
    DEFAULT_PAGE_LIMIT,
  );
}

function handleMessages(res: ServerResponse, url: URL, chat: MockChat): void {
  const matches = parseMessageFilter(url.searchParams.get('$filter'));
  if (matches === null) {
    sendError(res, 400, 'BadRequest', 'Invalid filter clause');
    return;
  }
  sendPage(
    res,
    url,
    `chats('${chat.id}')/messages`,
    newestFirst(chat)
      .filter((item) => matches(item.createdDateTime))
      .map((item) => messageJson(chat, item)),
    DEFAULT_PAGE_SIZE,
  );
}

function handleRequest(req: IncomingMessage, res: ServerResponse): void {
  const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);

  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET',
      'Access-Control-Allow-Headers': 'Authorization, Prefer, Content-Type',
    });
    res.end();
    return;
  }
  if (!/^Bearer \S+$/.test(req.headers.authorization ?? '')) {
    sendError(res, 401, 'InvalidAuthenticationToken', 'Access token is empty.');
    return;
  }
  if (throttled > 0) {
    throttled--;
    res.setHeader('Retry-After', '0');
    sendError(res, 429, 'TooManyRequests', 'Too many requests.');
    return;
  }
  const path = url.pathname.replace(/\/+$/, '');
  if (req.method !== 'GET' || !path.startsWith('/v1.0/')) {
    sendError(res, 404, 'NotFound', 'Resource not found.');
    return;
  }
  const route = path.slice('/v1.0'.length);

  if (route === '/me') {
    send(res, 200, {
      '@odata.context': `${url.origin}/v1.0/$metadata#users/$entity`,
      id: ME.id,
      displayName: ME.name,
      mail: ME.address,
      userPrincipalName: ME.address,
    });
    return;
  }
  if (route === '/me/calendarView') {
    handleCalendarView(req, res, url);
    return;
  }
  if (route === '/me/chats') {
    handleChats(res, url);
    return;
  }
  const messagesRoute = /^\/me\/chats\/([^/]+)\/messages$/.exec(route);
  if (messagesRoute !== null) {
    const id = decodeURIComponent(messagesRoute[1]);
    const chat = chats.find((candidate) => candidate.id === id);
    if (chat === undefined) {
      sendError(res, 404, 'NotFound', 'Chat not found.');
      return;
    }
    handleMessages(res, url, chat);
    return;
  }
  sendError(res, 404, 'NotFound', 'Resource not found.');
}

function resolvePort(port?: number): number {
  if (port !== undefined) {
    return port;
  }
  const envPort = Number(process.env['GRAPH_PORT']);
  return Number.isInteger(envPort) && envPort >= 0 ? envPort : DEFAULT_PORT;
}

function startServer(port?: number): Promise<Server> {
  const server = http.createServer((req, res) => {
    try {
      handleRequest(req, res);
    } catch {
      sendError(res, 500, 'InternalServerError', 'Internal server error.');
    }
  });
  activeServer = server;
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(resolvePort(port), () => resolve(server));
  });
}

function stopServer(server: Server = activeServer as Server): Promise<void> {
  activeServer = null;
  return new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
    server.closeAllConnections();
  });
}

resetMockGraph();

export = {
  startServer,
  stopServer,
  resetMockGraph,
  seedWeekStart,
  setPageLimit,
  throttleNext,
  ME_ID: ME.id,
};
