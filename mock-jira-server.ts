import type { IncomingMessage, Server, ServerResponse } from 'node:http';

const http = require('node:http') as typeof import('node:http');

// A stand-in for the slice of the Jira Cloud REST API the app uses. Responses follow the Cloud
// shapes (v3 comments in Atlassian Document Format, account-id users, string `timeSpent`) so they
// pass jira.js's schemas, and requests are held to the same rules Jira documents.
//
// Deliberately sends no CORS headers: Jira Cloud doesn't either, so a page served from localhost
// can't call it directly. `npm start` relays requests through the dev server (see proxy.conf.mjs).
// Like Jira Cloud, it also refuses writes sent with a browser's user agent ("XSRF check failed").

interface MockUser {
  accountId: string;
  emailAddress: string;
  displayName: string;
}

interface EntityProperty {
  key: string;
  value: unknown;
}

interface StoredWorklog {
  id: string;
  issueKey: string;
  authorId: string;
  started: Date;
  timeSpentSeconds: number;
  comment?: string;
  properties: EntityProperty[];
  created: Date;
  updated: Date;
}

/** A request that changes something, as `writes()` reports it. */
interface RecordedWrite {
  method: string;
  path: string;
  query: Record<string, string>;
}

interface PlannedFailure {
  status: number;
  remaining: number;
  headers: Record<string, string>;
}

interface AdfNode {
  type?: unknown;
  text?: unknown;
  content?: unknown;
}

type ApiVersion = '2' | '3';

type StatusCategoryKey = 'new' | 'indeterminate' | 'done';

interface MockStatus {
  id: string;
  name: string;
  category: StatusCategoryKey;
}

interface ChangeItem {
  field: string;
  fieldId: string;
  fieldtype: string;
  from: string | null;
  fromString: string | null;
  to: string | null;
  toString: string | null;
}

interface MockHistory {
  id: string;
  authorId: string;
  created: Date;
  items: ChangeItem[];
}

interface MockComment {
  id: string;
  authorId: string;
  body: string;
  created: Date;
}

/** An issue with a workflow: status, people, changelog and comments. */
interface MockIssue {
  key: string;
  summary: string;
  statusId: string;
  assigneeId?: string;
  testerId?: string;
  created: Date;
  statusCategoryChanged: Date;
  histories: MockHistory[];
  comments: MockComment[];
}

/** What a JQL clause is checked against. */
interface SearchCandidate {
  worklogs: StoredWorklog[];
  issue: MockIssue | undefined;
}

const DEV_USER: MockUser = {
  accountId: '5d1f0f3c8e1a2b0c7a9d0001',
  emailAddress: 'dev@example.com',
  displayName: 'Developer',
};

const COLLEAGUE: MockUser = {
  accountId: '5d1f0f3c8e1a2b0c7a9d0002',
  emailAddress: 'colleague@example.com',
  displayName: 'Colleague',
};

const DEFAULT_PORT = 3000;
// Page sizes when the caller doesn't ask for one.
const DEFAULT_WORKLOG_PAGE_SIZE = 5000;
const DEFAULT_SEARCH_PAGE_SIZE = 50;
// Jira documents `started` as yyyy-MM-dd'T'HH:mm:ss.SSSZ, e.g. 2026-09-28T09:00:00.000+0000.
const JIRA_DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}[+-]\d{4}$/;
const MAX_PROPERTY_KEY_LENGTH = 255;
// The values Jira accepts for a worklog write's `adjustEstimate`.
const ADJUST_ESTIMATE_VALUES = new Set(['new', 'leave', 'manual', 'auto']);
const LOCKED_MESSAGE = 'You cannot log work on this issue: it is locked.';
// The errorMessages sent with a failure planned by failNext().
const FAILURE_MESSAGES: Record<number, string> = {
  401: 'Client must be authenticated to access this resource.',
  429: 'Rate limit exceeded.',
  500: 'Internal server error',
  503: 'Service unavailable',
};
const AVATAR = 'https://example.com/avatar.png';
// Jira caps a changelog page at 100; comments come 5000 to a page unless asked otherwise.
const MAX_CHANGELOG_PAGE_SIZE = 100;
const DEFAULT_COMMENT_PAGE_SIZE = 5000;
/** The custom user field naming who tests an issue. */
const TESTER_FIELD_ID = 'customfield_10050';
const STATUSES: MockStatus[] = [
  { id: '10000', name: 'To Do', category: 'new' },
  { id: '3', name: 'In Progress', category: 'indeterminate' },
  { id: '10001', name: 'In Review', category: 'indeterminate' },
  { id: '10002', name: 'In Test', category: 'indeterminate' },
  { id: '10003', name: 'Done', category: 'done' },
];
const TO_DO = '10000';
const IN_PROGRESS = '3';
const IN_REVIEW = '10001';
const IN_TEST = '10002';
const DONE = '10003';
const STATUS_CATEGORIES: Record<
  StatusCategoryKey,
  { id: number; name: string; colorName: string }
> = {
  new: { id: 2, name: 'To Do', colorName: 'blue-gray' },
  indeterminate: { id: 4, name: 'In Progress', colorName: 'yellow' },
  done: { id: 3, name: 'Done', colorName: 'green' },
};
// The fields /field lists: system fields the app reads, the Tester field and one it doesn't use.
const FIELDS = [
  { id: 'summary', name: 'Summary', custom: false, schema: { type: 'string', system: 'summary' } },
  { id: 'status', name: 'Status', custom: false, schema: { type: 'status', system: 'status' } },
  { id: 'assignee', name: 'Assignee', custom: false, schema: { type: 'user', system: 'assignee' } },
  {
    id: 'created',
    name: 'Created',
    custom: false,
    schema: { type: 'datetime', system: 'created' },
  },
  {
    id: 'updated',
    name: 'Updated',
    custom: false,
    schema: { type: 'datetime', system: 'updated' },
  },
  {
    id: 'statuscategorychangedate',
    name: 'Status Category Changed',
    custom: false,
    schema: { type: 'datetime', system: 'statuscategorychangedate' },
  },
  {
    id: TESTER_FIELD_ID,
    name: 'Tester',
    custom: true,
    schema: {
      type: 'user',
      custom: 'com.atlassian.jira.plugin.system.customfieldtypes:userpicker',
      customId: 10050,
    },
  },
  {
    id: 'customfield_10020',
    name: 'Sprint',
    custom: true,
    schema: {
      type: 'array',
      items: 'json',
      custom: 'com.pyxis.greenhopper.jira:gh-sprint',
      customId: 10020,
    },
  },
];
// Issues that exist before anyone logs work on them, with their summaries. Logging work on any other
// key creates that issue.
const ISSUE_SUMMARIES: Record<string, string> = {
  'GWP-100': 'General development',
  'GWP-1999': 'Rate limiting design',
  'GWP-2070': 'Rate limiting for the public API',
  'GWP-2080': 'Login fails for SSO users',
  'HR-1': 'Annual leave',
  // The tickets of the end-to-end tests' scheduled meetings.
  'OPS-12': 'Team ceremonies',
  'OPS-20': 'Architecture',
  'TRAIN-3': 'Training',
};

let worklogIdCounter = 10001;
let userIdCounter = 100;
let historyIdCounter = 20001;
let commentIdCounter = 30001;
const issueStore = new Map<string, MockIssue>();
const issueIds = new Map<string, string>();
const worklogStore = new Map<string, StoredWorklog[]>();
const usersByEmail = new Map<string, MockUser>();
const usersById = new Map<string, MockUser>();
// User properties by account id, then property key.
const userProperties = new Map<string, Map<string, unknown>>();
// What tests can inspect and arrange: the writes received, locked issues, failures to come.
const recordedWrites: RecordedWrite[] = [];
const lockedIssues = new Set<string>();
let plannedFailure: PlannedFailure | null = null;
let activeServer: Server | null = null;

function issueExists(issueKey: string): boolean {
  return issueIds.has(issueKey) || issueKey in ISSUE_SUMMARIES || issueStore.has(issueKey);
}

function summaryOf(issueKey: string): string {
  return issueStore.get(issueKey)?.summary ?? ISSUE_SUMMARIES[issueKey] ?? `Summary of ${issueKey}`;
}

function issueIdFor(issueKey: string): string {
  let issueId = issueIds.get(issueKey);
  if (issueId === undefined) {
    issueId = String(10000 + issueIds.size);
    issueIds.set(issueKey, issueId);
  }
  return issueId;
}

function registerUser(user: MockUser): MockUser {
  usersByEmail.set(user.emailAddress.toLowerCase(), user);
  usersById.set(user.accountId, user);
  return user;
}

function formatAtlassianDate(date: Date): string {
  const pad = (value: number, width = 2) => String(value).padStart(width, '0');
  return (
    `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}` +
    `T${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())}` +
    `.${pad(date.getUTCMilliseconds(), 3)}+0000`
  );
}

function timeSpentString(seconds: number): string {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const parts: string[] = [];
  if (hours > 0) {
    parts.push(`${hours}h`);
  }
  if (minutes > 0) {
    parts.push(`${minutes}m`);
  }
  if (parts.length === 0) {
    parts.push(`${seconds}s`);
  }
  return parts.join(' ');
}

function toAdf(text: string): object {
  return {
    type: 'doc',
    version: 1,
    content: text.split('\n').map((line) => ({
      type: 'paragraph',
      content: line === '' ? [] : [{ type: 'text', text: line }],
    })),
  };
}

function adfText(node: unknown): string {
  if (node === null || typeof node !== 'object') {
    return '';
  }
  const { type, text, content } = node as AdfNode;
  if (type === 'text') {
    return typeof text === 'string' ? text : '';
  }
  const children = Array.isArray(content) ? content.map(adfText) : [];
  return children.join(type === 'doc' ? '\n' : '');
}

function isAdfDocument(value: unknown): boolean {
  return (
    value !== null &&
    typeof value === 'object' &&
    (value as AdfNode).type === 'doc' &&
    Array.isArray((value as AdfNode).content)
  );
}

// Entity properties as Jira accepts them on a worklog: a list of { key, value } with a
// non-empty key of at most 255 characters and any JSON value.
function parseProperties(value: unknown): EntityProperty[] | null {
  if (!Array.isArray(value)) {
    return null;
  }
  const properties: EntityProperty[] = [];
  for (const item of value) {
    if (item === null || typeof item !== 'object') {
      return null;
    }
    const { key, value: propertyValue } = item as { key?: unknown; value?: unknown };
    if (
      typeof key !== 'string' ||
      key === '' ||
      key.length > MAX_PROPERTY_KEY_LENGTH ||
      propertyValue === undefined
    ) {
      return null;
    }
    properties.push({ key, value: propertyValue });
  }
  return properties;
}

function addWorklog(
  issueKey: string,
  author: MockUser,
  started: Date,
  timeSpentSeconds: number,
  comment?: string,
  properties: EntityProperty[] = [],
): StoredWorklog {
  issueIdFor(issueKey);
  const worklog: StoredWorklog = {
    id: String(worklogIdCounter++),
    issueKey,
    authorId: author.accountId,
    started,
    timeSpentSeconds,
    properties,
    created: new Date(),
    updated: new Date(),
  };
  if (comment !== undefined) {
    worklog.comment = comment;
  }
  const worklogs = worklogStore.get(issueKey) ?? [];
  worklogs.push(worklog);
  worklogStore.set(issueKey, worklogs);
  return worklog;
}

function statusById(statusId: string): MockStatus {
  return STATUSES.find((status) => status.id === statusId) ?? STATUSES[0];
}

function seedIssue(
  key: string,
  summary: string,
  created: Date,
  people: { assignee?: MockUser; tester?: MockUser } = {},
): MockIssue {
  const issue: MockIssue = {
    key,
    summary,
    statusId: TO_DO,
    created,
    statusCategoryChanged: created,
    histories: [],
    comments: [],
    ...(people.assignee === undefined ? {} : { assigneeId: people.assignee.accountId }),
    ...(people.tester === undefined ? {} : { testerId: people.tester.accountId }),
  };
  issueStore.set(key, issue);
  issueIdFor(key);
  return issue;
}

function addHistory(issue: MockIssue, author: MockUser, at: Date, items: ChangeItem[]): void {
  issue.histories.push({
    id: String(historyIdCounter++),
    authorId: author.accountId,
    created: at,
    items,
  });
}

/** Moves the issue to another status, as `author`, recording it in the changelog. */
function moveIssue(issue: MockIssue, author: MockUser, at: Date, statusId: string): void {
  const from = statusById(issue.statusId);
  const to = statusById(statusId);
  addHistory(issue, author, at, [
    {
      field: 'status',
      fieldId: 'status',
      fieldtype: 'jira',
      from: from.id,
      fromString: from.name,
      to: to.id,
      toString: to.name,
    },
  ]);
  if (from.category !== to.category) {
    issue.statusCategoryChanged = at;
  }
  issue.statusId = statusId;
}

function addComment(issue: MockIssue, author: MockUser, at: Date, body: string): void {
  issue.comments.push({
    id: String(commentIdCounter++),
    authorId: author.accountId,
    body,
    created: at,
  });
}

/** When anything last happened to the issue: Jira's `updated`. */
function lastUpdated(candidate: SearchCandidate): Date {
  const times = [
    ...candidate.worklogs.map((worklog) => worklog.updated.getTime()),
    ...(candidate.issue === undefined
      ? []
      : [
          candidate.issue.created.getTime(),
          ...candidate.issue.histories.map((history) => history.created.getTime()),
          ...candidate.issue.comments.map((comment) => comment.created.getTime()),
        ]),
  ];
  return new Date(Math.max(0, ...times));
}

// Issues with a workflow, around the seed week (Monday 28 September 2026), like the worklogs.
function seedIssues(): void {
  const cardList = seedIssue('WEB-142', 'Card list skeleton', new Date('2026-09-21T10:00:00Z'), {
    assignee: DEV_USER,
  });
  moveIssue(cardList, DEV_USER, new Date('2026-09-29T09:40:00Z'), IN_PROGRESS);
  addComment(
    cardList,
    DEV_USER,
    new Date('2026-09-30T10:35:00Z'),
    'Skeleton reads from the cache now.',
  );
  addComment(cardList, COLLEAGUE, new Date('2026-09-30T11:00:00Z'), 'Looks good on mobile.');

  // Started the week before and still going.
  const paging = seedIssue('WEB-150', 'Search results paging', new Date('2026-09-14T10:00:00Z'), {
    assignee: DEV_USER,
  });
  moveIssue(paging, DEV_USER, new Date('2026-09-24T16:40:00Z'), IN_PROGRESS);

  // Built by a colleague and tested by you: you are its Tester.
  const headers = seedIssue('API-87', 'Rate limit headers', new Date('2026-09-15T10:00:00Z'), {
    assignee: COLLEAGUE,
    tester: DEV_USER,
  });
  moveIssue(headers, COLLEAGUE, new Date('2026-09-22T09:00:00Z'), IN_PROGRESS);
  moveIssue(headers, COLLEAGUE, new Date('2026-09-28T14:00:00Z'), IN_TEST);
  addComment(
    headers,
    DEV_USER,
    new Date('2026-10-01T11:05:00Z'),
    'Headers present on every route.',
  );
  moveIssue(headers, DEV_USER, new Date('2026-10-01T11:20:00Z'), DONE);

  // Someone else's work only: not yours in any way.
  const alignment = seedIssue(
    'APP-9',
    'Export button alignment',
    new Date('2026-09-16T10:00:00Z'),
    {
      assignee: COLLEAGUE,
    },
  );
  moveIssue(alignment, COLLEAGUE, new Date('2026-09-29T13:00:00Z'), IN_PROGRESS);
  addComment(alignment, COLLEAGUE, new Date('2026-09-29T13:30:00Z'), 'Aligned with the grid.');
  moveIssue(alignment, COLLEAGUE, new Date('2026-09-30T16:00:00Z'), IN_REVIEW);

  // A long discussion: more comments and changes than fit on one page of 50.
  const notes = seedIssue('DOC-12', 'Release notes wording', new Date('2026-09-18T10:00:00Z'), {
    assignee: COLLEAGUE,
  });
  for (let index = 0; index < 60; index++) {
    const at = new Date(Date.UTC(2026, 8, 21, 9, index));
    addComment(notes, COLLEAGUE, at, `Wording suggestion ${index + 1}.`);
    addHistory(notes, COLLEAGUE, at, [
      {
        field: 'labels',
        fieldId: 'labels',
        fieldtype: 'jira',
        from: null,
        fromString: '',
        to: null,
        toString: `draft-${index + 1}`,
      },
    ]);
  }
  moveIssue(notes, DEV_USER, new Date('2026-10-02T09:00:00Z'), IN_PROGRESS);
  addComment(notes, DEV_USER, new Date('2026-10-02T10:00:00Z'), 'Final wording agreed.');
  moveIssue(notes, DEV_USER, new Date('2026-10-02T15:00:00Z'), IN_REVIEW);
}

function resetMockJira(): void {
  worklogIdCounter = 10001;
  userIdCounter = 100;
  historyIdCounter = 20001;
  commentIdCounter = 30001;
  issueIds.clear();
  issueStore.clear();
  worklogStore.clear();
  usersByEmail.clear();
  usersById.clear();
  userProperties.clear();
  recordedWrites.length = 0;
  lockedIssues.clear();
  plannedFailure = null;
  registerUser(DEV_USER);
  registerUser(COLLEAGUE);

  addWorklog('GWP-2070', DEV_USER, new Date('2026-09-28T09:00:00Z'), 5400, 'Work on feature');
  addWorklog('GWP-2070', DEV_USER, new Date('2026-09-29T09:00:00Z'), 7200, 'Code review');
  addWorklog(
    'GWP-2070',
    COLLEAGUE,
    new Date('2026-09-28T13:00:00Z'),
    10800,
    "Colleague's pairing session",
  );
  addWorklog('GWP-2080', DEV_USER, new Date('2026-09-30T14:00:00Z'), 3600, 'Support ticket');
  // What a Jira automation adds when an issue moves to Done: short, and in the user's name.
  addWorklog('GWP-2080', DEV_USER, new Date('2026-09-29T15:00:00Z'), 900, 'Logged on Done');
  addWorklog('GWP-2070', DEV_USER, new Date('2026-10-01T15:00:00Z'), 900, 'Logged on Done');
  // A morning of leave, logged by hand.
  addWorklog('HR-1', DEV_USER, new Date('2026-10-02T09:00:00Z'), 13500, 'Leave (morning)');
  seedIssues();
}

function renderUser(base: string, version: ApiVersion, user: MockUser): object {
  return {
    self: `${base}/rest/api/${version}/user?accountId=${user.accountId}`,
    accountId: user.accountId,
    emailAddress: user.emailAddress,
    avatarUrls: { '48x48': AVATAR, '24x24': AVATAR, '16x16': AVATAR, '32x32': AVATAR },
    displayName: user.displayName,
    active: true,
    timeZone: 'Etc/UTC',
    accountType: 'atlassian',
  };
}

// Jira leaves a worklog's properties out unless the request says `expand=properties`.
function renderWorklog(
  base: string,
  version: ApiVersion,
  worklog: StoredWorklog,
  expand: string[] = [],
): object {
  const issueId = issueIdFor(worklog.issueKey);
  const author = renderUser(base, version, usersById.get(worklog.authorId) ?? DEV_USER);
  return {
    self: `${base}/rest/api/${version}/issue/${issueId}/worklog/${worklog.id}`,
    author,
    updateAuthor: author,
    ...(worklog.comment === undefined
      ? {}
      : { comment: version === '3' ? toAdf(worklog.comment) : worklog.comment }),
    created: formatAtlassianDate(worklog.created),
    updated: formatAtlassianDate(worklog.updated),
    started: formatAtlassianDate(worklog.started),
    timeSpent: timeSpentString(worklog.timeSpentSeconds),
    timeSpentSeconds: worklog.timeSpentSeconds,
    id: worklog.id,
    issueId,
    ...(expand.includes('properties') ? { properties: worklog.properties } : {}),
  };
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

function sendErrors(
  res: ServerResponse,
  status: number,
  errorMessages: string[],
  errors: Record<string, string> = {},
): void {
  sendJson(res, status, { errorMessages, errors });
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk: string) => {
      data += chunk;
    });
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown> | null> {
  try {
    const body: unknown = JSON.parse(await readBody(req));
    return body !== null && typeof body === 'object' && !Array.isArray(body)
      ? (body as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function parseNonNegativeInt(value: string | null): number | undefined {
  if (value === null) {
    return undefined;
  }
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : undefined;
}

// Callers are identified by the email in their Basic credentials; any token is accepted and unknown
// emails become new users. Requests without credentials act as the dev user, so the app works before
// it's configured.
function authenticate(req: IncomingMessage): MockUser | null {
  const header = req.headers.authorization;
  if (header === undefined) {
    return DEV_USER;
  }
  const match = header.match(/^Basic\s+(\S+)$/i);
  if (match === null) {
    return null;
  }
  const decoded = Buffer.from(match[1], 'base64').toString('utf8');
  const separator = decoded.indexOf(':');
  if (separator <= 0 || separator === decoded.length - 1) {
    return null;
  }
  const email = decoded.slice(0, separator);
  return (
    usersByEmail.get(email.toLowerCase()) ??
    registerUser({
      accountId: `5d1f0f3c8e1a2b0c7a9d${String(userIdCounter++).padStart(4, '0')}`,
      emailAddress: email,
      displayName: email,
    })
  );
}

function utcDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

type Predicate = (candidate: SearchCandidate) => boolean;

function compareDays(operator: string, value: string, day: string): boolean {
  switch (operator) {
    case '>=':
      return value >= day;
    case '<=':
      return value <= day;
    case '>':
      return value > day;
    case '<':
      return value < day;
    default:
      return value === day;
  }
}

/** Matches one JQL clause at the start of `text`: its length and predicate, or null. */
function parseClause(text: string, me: MockUser): { length: number; predicate: Predicate } | null {
  const clauses: Array<[RegExp, (match: RegExpMatchArray) => Predicate | null]> = [
    [
      /^worklogAuthor\s*=\s*currentUser\(\)/i,
      () => (candidate) => candidate.worklogs.some((worklog) => worklog.authorId === me.accountId),
    ],
    [
      /^worklogDate\s*(>=|<=|>|<|=)\s*"?(\d{4}-\d{2}-\d{2})"?/i,
      ([, operator, day]) =>
        (candidate) =>
          candidate.worklogs.some((worklog) => compareDays(operator, utcDay(worklog.started), day)),
    ],
    [
      // The date arguments are ignored: any change or comment by the account counts.
      /^issue\s+in\s+updatedBy\(\s*"([^"]*)"(?:\s*,\s*"[^"]*")*\s*\)/i,
      ([, accountId]) =>
        (candidate) =>
          candidate.issue !== undefined &&
          (candidate.issue.histories.some((history) => history.authorId === accountId) ||
            candidate.issue.comments.some((comment) => comment.authorId === accountId)),
    ],
    [
      /^(?:cf\[(\d+)\]|customfield_(\d+))\s*=\s*currentUser\(\)/i,
      ([, cf, custom]) =>
        `customfield_${cf ?? custom}` === TESTER_FIELD_ID
          ? (candidate) => candidate.issue?.testerId === me.accountId
          : null,
    ],
    [
      /^updated\s*(>=|<=|>|<|=)\s*"?(\d{4}-\d{2}-\d{2})"?/i,
      ([, operator, day]) =>
        (candidate) =>
          compareDays(operator, utcDay(lastUpdated(candidate)), day),
    ],
    [
      /^assignee\s*=\s*currentUser\(\)/i,
      () => (candidate) => candidate.issue?.assigneeId === me.accountId,
    ],
    [
      /^statusCategory\s*=\s*(?:"([^"]*)"|(\w+))/i,
      ([, quoted, word]) => {
        const wanted = (quoted ?? word).toLowerCase();
        const key = (Object.keys(STATUS_CATEGORIES) as StatusCategoryKey[]).find(
          (category) =>
            category === wanted || STATUS_CATEGORIES[category].name.toLowerCase() === wanted,
        );
        return key === undefined
          ? null
          : (candidate) =>
              candidate.issue !== undefined &&
              statusById(candidate.issue.statusId).category === key;
      },
    ],
  ];
  for (const [pattern, build] of clauses) {
    const match = text.match(pattern);
    if (match !== null) {
      const predicate = build(match);
      return predicate === null ? null : { length: match[0].length, predicate };
    }
  }
  return null;
}

// The mock understands just the JQL the app sends: the clauses in parseClause, joined by AND and
// OR, with parentheses. Like Jira, each worklog clause is matched against any worklog on the
// issue, not necessarily the same one. Dates are compared in UTC.
function parseJql(jql: string, me: MockUser): Predicate | null {
  const text = jql.replace(/\s+ORDER\s+BY\s+.*$/i, '');
  let position = 0;
  const skipSpace = () => {
    while (/\s/.test(text[position] ?? '')) {
      position++;
    }
  };
  const keyword = (word: string): boolean => {
    skipSpace();
    const match = text.slice(position).match(new RegExp(`^${word}(?=[\\s(]|$)`, 'i'));
    if (match === null) {
      return false;
    }
    position += match[0].length;
    return true;
  };
  const parseOperand = (): Predicate | null => {
    skipSpace();
    if (text[position] === '(') {
      position++;
      const inner = parseOr();
      skipSpace();
      if (inner === null || text[position] !== ')') {
        return null;
      }
      position++;
      return inner;
    }
    const clause = parseClause(text.slice(position), me);
    if (clause === null) {
      return null;
    }
    position += clause.length;
    return clause.predicate;
  };
  const parseList = (join: string, parsePart: () => Predicate | null): Predicate[] | null => {
    const parts: Predicate[] = [];
    do {
      const part = parsePart();
      if (part === null) {
        return null;
      }
      parts.push(part);
    } while (keyword(join));
    return parts;
  };
  const parseAnd = (): Predicate | null => {
    const parts = parseList('AND', parseOperand);
    return parts === null ? null : (candidate) => parts.every((part) => part(candidate));
  };
  const parseOr = (): Predicate | null => {
    const parts = parseList('OR', parseAnd);
    return parts === null ? null : (candidate) => parts.some((part) => part(candidate));
  };
  const predicate = parseOr();
  skipSpace();
  return predicate !== null && position === text.length ? predicate : null;
}

function renderStatus(base: string, status: MockStatus): object {
  const category = STATUS_CATEGORIES[status.category];
  return {
    self: `${base}/rest/api/3/status/${status.id}`,
    description: '',
    iconUrl: `${base}/images/icons/statuses/generic.png`,
    name: status.name,
    untranslatedName: status.name,
    id: status.id,
    statusCategory: {
      self: `${base}/rest/api/3/statuscategory/${category.id}`,
      id: category.id,
      key: status.category,
      colorName: category.colorName,
      name: category.name,
    },
  };
}

function userOrNull(base: string, accountId: string | undefined): object | null {
  const user = accountId === undefined ? undefined : usersById.get(accountId);
  return user === undefined ? null : renderUser(base, '3', user);
}

// The fields asked for, as Jira renders them. Issues that only carry worklogs are in To Do.
function renderIssueFields(base: string, issueKey: string, fields: string[]): object {
  const issue = issueStore.get(issueKey);
  const worklogs = worklogStore.get(issueKey) ?? [];
  const created = issue?.created ?? new Date('2026-09-01T09:00:00Z');
  const values: Record<string, () => unknown> = {
    summary: () => summaryOf(issueKey),
    status: () => renderStatus(base, statusById(issue?.statusId ?? TO_DO)),
    assignee: () => userOrNull(base, issue?.assigneeId),
    created: () => formatAtlassianDate(created),
    updated: () => formatAtlassianDate(lastUpdated({ worklogs, issue })),
    statuscategorychangedate: () => formatAtlassianDate(issue?.statusCategoryChanged ?? created),
    [TESTER_FIELD_ID]: () => userOrNull(base, issue?.testerId),
  };
  return Object.fromEntries(
    fields.filter((field) => field in values).map((field) => [field, values[field]()]),
  );
}

async function handleSearch(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  base: string,
  me: MockUser,
): Promise<void> {
  let jql: unknown;
  let nextPageToken: unknown;
  let maxResults: unknown;
  let fields: unknown;
  if (req.method === 'POST') {
    const body = await readJsonBody(req);
    if (body === null) {
      sendErrors(res, 400, ['Request body must be a JSON object']);
      return;
    }
    ({ jql, nextPageToken, maxResults, fields } = body);
  } else {
    jql = url.searchParams.get('jql') ?? undefined;
    nextPageToken = url.searchParams.get('nextPageToken') ?? undefined;
    maxResults = parseNonNegativeInt(url.searchParams.get('maxResults'));
    fields = url.searchParams.getAll('fields').flatMap((value) => value.split(','));
  }

  const matches = typeof jql === 'string' ? parseJql(jql, me) : null;
  if (matches === null) {
    sendErrors(res, 400, [`The mock Jira server does not understand this JQL: ${String(jql)}`]);
    return;
  }
  const keys = [...new Set([...worklogStore.keys(), ...issueStore.keys()])]
    .filter((key) => matches({ worklogs: worklogStore.get(key) ?? [], issue: issueStore.get(key) }))
    .sort();
  const offset = typeof nextPageToken === 'string' ? Number(nextPageToken) || 0 : 0;
  const pageSize =
    typeof maxResults === 'number' && maxResults > 0 ? maxResults : DEFAULT_SEARCH_PAGE_SIZE;
  const page = keys.slice(offset, offset + pageSize);
  const isLast = offset + pageSize >= keys.length;
  const wanted = Array.isArray(fields) ? fields.filter((field) => typeof field === 'string') : [];
  sendJson(res, 200, {
    issues: page.map((key) => ({
      expand: '',
      id: issueIdFor(key),
      self: `${base}/rest/api/3/issue/${issueIdFor(key)}`,
      key,
      fields: renderIssueFields(base, key, wanted),
    })),
    isLast,
    ...(isLast ? {} : { nextPageToken: String(offset + pageSize) }),
  });
}

// An issue's changelog, oldest first, a page at a time.
function handleChangelog(res: ServerResponse, url: URL, base: string, issueKey: string): void {
  const histories = issueStore.get(issueKey)?.histories ?? [];
  const startAt = parseNonNegativeInt(url.searchParams.get('startAt')) ?? 0;
  const maxResults = Math.min(
    parseNonNegativeInt(url.searchParams.get('maxResults')) || MAX_CHANGELOG_PAGE_SIZE,
    MAX_CHANGELOG_PAGE_SIZE,
  );
  const page = histories.slice(startAt, startAt + maxResults);
  sendJson(res, 200, {
    self: `${base}/rest/api/3/issue/${issueKey}/changelog?maxResults=${maxResults}&startAt=${startAt}`,
    maxResults,
    startAt,
    total: histories.length,
    isLast: startAt + page.length >= histories.length,
    values: page.map((history) => ({
      id: history.id,
      author: renderUser(base, '3', usersById.get(history.authorId) ?? DEV_USER),
      created: formatAtlassianDate(history.created),
      items: history.items,
    })),
  });
}

// An issue's comments, oldest first, a page at a time, with Atlassian Document Format bodies.
function handleComments(res: ServerResponse, url: URL, base: string, issueKey: string): void {
  const comments = issueStore.get(issueKey)?.comments ?? [];
  const startAt = parseNonNegativeInt(url.searchParams.get('startAt')) ?? 0;
  const maxResults =
    parseNonNegativeInt(url.searchParams.get('maxResults')) || DEFAULT_COMMENT_PAGE_SIZE;
  const issueId = issueIdFor(issueKey);
  sendJson(res, 200, {
    startAt,
    maxResults,
    total: comments.length,
    comments: comments.slice(startAt, startAt + maxResults).map((comment) => {
      const author = renderUser(base, '3', usersById.get(comment.authorId) ?? DEV_USER);
      return {
        self: `${base}/rest/api/3/issue/${issueId}/comment/${comment.id}`,
        id: comment.id,
        author,
        body: toAdf(comment.body),
        updateAuthor: author,
        created: formatAtlassianDate(comment.created),
        updated: formatAtlassianDate(comment.created),
        jsdPublic: true,
      };
    }),
  });
}

interface WorklogFields {
  started?: Date;
  timeSpentSeconds?: number;
  comment?: string;
  properties?: EntityProperty[];
}

// A worklog body checked as Jira checks it. A create needs `started` and `timeSpentSeconds`; an
// update may leave anything out.
function parseWorklogFields(
  body: Record<string, unknown>,
  version: ApiVersion,
  isCreate: boolean,
): WorklogFields | { errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  const fields: WorklogFields = {};
  const { started, timeSpentSeconds, comment } = body;
  if (started !== undefined || isCreate) {
    if (
      typeof started !== 'string' ||
      !JIRA_DATE_TIME.test(started) ||
      Number.isNaN(Date.parse(started))
    ) {
      errors['started'] = "Expected yyyy-MM-dd'T'HH:mm:ss.SSSZ, e.g. 2026-09-28T09:00:00.000+0000";
    } else {
      fields.started = new Date(started);
    }
  }
  if (timeSpentSeconds !== undefined || isCreate) {
    if (
      typeof timeSpentSeconds !== 'number' ||
      !Number.isFinite(timeSpentSeconds) ||
      timeSpentSeconds <= 0
    ) {
      errors['timeSpentSeconds'] = 'Must be a positive number of seconds';
    } else {
      fields.timeSpentSeconds = timeSpentSeconds;
    }
  }
  if (comment !== undefined) {
    if (version === '2' && typeof comment === 'string') {
      fields.comment = comment;
    } else if (version === '3' && isAdfDocument(comment)) {
      fields.comment = adfText(comment);
    } else {
      errors['comment'] =
        version === '3' ? 'Must be an Atlassian Document Format document' : 'Must be a string';
    }
  }
  if (body['properties'] !== undefined) {
    const properties = parseProperties(body['properties']);
    if (properties === null) {
      errors['properties'] = 'Must be a list of properties, each with a key and a value';
    } else {
      fields.properties = properties;
    }
  }
  return Object.keys(errors).length > 0 ? { errors } : fields;
}

async function handleWorklogs(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  base: string,
  me: MockUser,
  version: ApiVersion,
  issueKey: string,
  worklogId: string | undefined,
): Promise<void> {
  const method = req.method ?? 'GET';
  const worklogs = worklogStore.get(issueKey) ?? [];
  const expand = url.searchParams
    .getAll('expand')
    .flatMap((value) => value.split(','))
    .map((value) => value.trim());

  if (method === 'GET' && worklogId === undefined) {
    const startedAfter = parseNonNegativeInt(url.searchParams.get('startedAfter'));
    const startedBefore = parseNonNegativeInt(url.searchParams.get('startedBefore'));
    const matching = worklogs.filter(
      (worklog) =>
        (startedAfter === undefined || worklog.started.getTime() >= startedAfter) &&
        (startedBefore === undefined || worklog.started.getTime() < startedBefore),
    );
    const startAt = parseNonNegativeInt(url.searchParams.get('startAt')) ?? 0;
    const maxResults =
      parseNonNegativeInt(url.searchParams.get('maxResults')) ?? DEFAULT_WORKLOG_PAGE_SIZE;
    sendJson(res, 200, {
      startAt,
      maxResults,
      total: matching.length,
      worklogs: matching
        .slice(startAt, startAt + maxResults)
        .map((worklog) => renderWorklog(base, version, worklog, expand)),
    });
    return;
  }

  if (method !== 'GET') {
    if (lockedIssues.has(issueKey)) {
      sendErrors(res, 400, [LOCKED_MESSAGE]);
      return;
    }
    const adjustEstimate = url.searchParams.get('adjustEstimate');
    if (adjustEstimate !== null && !ADJUST_ESTIMATE_VALUES.has(adjustEstimate)) {
      sendErrors(res, 400, [], {
        adjustEstimate: 'Must be one of new, leave, manual or auto',
      });
      return;
    }
  }

  if (method === 'POST' && worklogId === undefined) {
    const body = await readJsonBody(req);
    if (body === null) {
      sendErrors(res, 400, ['Request body must be a JSON object']);
      return;
    }
    const fields = parseWorklogFields(body, version, true);
    if ('errors' in fields) {
      sendErrors(res, 400, [], fields.errors);
      return;
    }
    const created = addWorklog(
      issueKey,
      me,
      fields.started as Date,
      fields.timeSpentSeconds as number,
      fields.comment,
      fields.properties ?? [],
    );
    sendJson(res, 201, renderWorklog(base, version, created, expand));
    return;
  }

  const index = worklogs.findIndex((worklog) => worklog.id === worklogId);
  if ((method === 'GET' || method === 'DELETE' || method === 'PUT') && index === -1) {
    sendErrors(res, 404, ['Worklog not found']);
    return;
  }

  if (method === 'GET') {
    sendJson(res, 200, renderWorklog(base, version, worklogs[index], expand));
    return;
  }

  if (method === 'PUT') {
    // Most users hold "Edit own worklogs" but not "Edit all worklogs".
    if (worklogs[index].authorId !== me.accountId) {
      sendErrors(res, 403, ['You do not have the permission to edit this worklog.']);
      return;
    }
    const body = await readJsonBody(req);
    if (body === null) {
      sendErrors(res, 400, ['Request body must be a JSON object']);
      return;
    }
    const fields = parseWorklogFields(body, version, false);
    if ('errors' in fields) {
      sendErrors(res, 400, [], fields.errors);
      return;
    }
    // Fields left out keep their values, as in Jira.
    const worklog = worklogs[index];
    worklog.started = fields.started ?? worklog.started;
    worklog.timeSpentSeconds = fields.timeSpentSeconds ?? worklog.timeSpentSeconds;
    worklog.comment = fields.comment ?? worklog.comment;
    worklog.properties = fields.properties ?? worklog.properties;
    worklog.updated = new Date();
    sendJson(res, 200, renderWorklog(base, version, worklog, expand));
    return;
  }

  if (method === 'DELETE') {
    // Most users hold "Delete own worklogs" but not "Delete all worklogs".
    if (worklogs[index].authorId !== me.accountId) {
      sendErrors(res, 403, ['You do not have the permission to delete this worklog.']);
      return;
    }
    worklogs.splice(index, 1);
    res.writeHead(204);
    res.end();
    return;
  }

  sendErrors(res, 404, ['Not found']);
}

// An issue with just the fields asked for; 404 for keys that don't exist, as Jira does.
function handleIssue(res: ServerResponse, url: URL, base: string, issueKey: string): void {
  if (!issueExists(issueKey)) {
    sendErrors(res, 404, ['Issue does not exist or you do not have permission to see it.']);
    return;
  }
  const fields = url.searchParams.getAll('fields').flatMap((value) => value.split(','));
  sendJson(res, 200, {
    expand: '',
    id: issueIdFor(issueKey),
    self: `${base}/rest/api/3/issue/${issueIdFor(issueKey)}`,
    key: issueKey,
    fields: renderIssueFields(base, issueKey, fields),
  });
}

// The keys of the caller's user properties.
function handleUserPropertyKeys(res: ServerResponse, url: URL, base: string, me: MockUser): void {
  const accountId = url.searchParams.get('accountId') ?? me.accountId;
  if (accountId !== me.accountId) {
    sendErrors(res, 403, ['You do not have permission to access this user property.']);
    return;
  }
  const keys = [...(userProperties.get(accountId)?.keys() ?? [])];
  sendJson(res, 200, {
    keys: keys.map((key) => ({
      key,
      self: `${base}/rest/api/3/user/properties/${encodeURIComponent(key)}?accountId=${accountId}`,
    })),
  });
}

// User properties: callers may read and write only their own.
async function handleUserProperty(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  me: MockUser,
  propertyKey: string,
): Promise<void> {
  const accountId = url.searchParams.get('accountId') ?? me.accountId;
  if (accountId !== me.accountId) {
    sendErrors(res, 403, ['You do not have permission to access this user property.']);
    return;
  }
  const properties = userProperties.get(accountId) ?? new Map<string, unknown>();
  userProperties.set(accountId, properties);
  if (req.method === 'GET') {
    if (!properties.has(propertyKey)) {
      sendErrors(res, 404, [`The property with key '${propertyKey}' does not exist.`]);
      return;
    }
    sendJson(res, 200, { key: propertyKey, value: properties.get(propertyKey) });
    return;
  }
  if (req.method === 'PUT') {
    let value: unknown;
    try {
      value = JSON.parse(await readBody(req));
    } catch {
      sendErrors(res, 400, ['The property value must be valid JSON.']);
      return;
    }
    const existed = properties.has(propertyKey);
    properties.set(propertyKey, value);
    res.writeHead(existed ? 200 : 201);
    res.end();
    return;
  }
  sendErrors(res, 404, ['Not found']);
}

async function handleRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const base = `http://${req.headers.host ?? 'localhost'}`;
  const url = new URL(req.url ?? '/', base);
  if (req.method !== 'GET' && req.method !== undefined) {
    recordedWrites.push({
      method: req.method,
      path: url.pathname,
      query: Object.fromEntries(url.searchParams),
    });
    if (plannedFailure !== null) {
      const { status, headers } = plannedFailure;
      plannedFailure.remaining -= 1;
      if (plannedFailure.remaining <= 0) {
        plannedFailure = null;
      }
      res.writeHead(status, { 'Content-Type': 'application/json', ...headers });
      res.end(
        JSON.stringify({
          errorMessages: [FAILURE_MESSAGES[status] ?? `Request failed with status ${status}`],
          errors: {},
        }),
      );
      return;
    }
  }
  const me = authenticate(req);
  if (me === null) {
    sendErrors(res, 401, ['Client must be authenticated to access this resource.']);
    return;
  }
  // Jira Cloud refuses a write whose user agent is a browser's, even with the no-check token.
  if (req.method !== 'GET' && /^Mozilla\//.test(req.headers['user-agent'] ?? '')) {
    res.writeHead(403, { 'Content-Type': 'text/plain' });
    res.end('XSRF check failed');
    return;
  }

  const myself = url.pathname.match(/^\/rest\/api\/([23])\/myself$/);
  if (myself !== null && req.method === 'GET') {
    sendJson(res, 200, { ...renderUser(base, myself[1] as ApiVersion, me), locale: 'en_GB' });
    return;
  }

  if (
    url.pathname === '/rest/api/3/search/jql' &&
    (req.method === 'GET' || req.method === 'POST')
  ) {
    await handleSearch(req, res, url, base, me);
    return;
  }

  const issue = url.pathname.match(/^\/rest\/api\/[23]\/issue\/([^/]+)$/);
  if (issue !== null && req.method === 'GET') {
    handleIssue(res, url, base, decodeURIComponent(issue[1]));
    return;
  }

  if (/^\/rest\/api\/[23]\/status$/.test(url.pathname) && req.method === 'GET') {
    sendJson(
      res,
      200,
      STATUSES.map((status) => renderStatus(base, status)),
    );
    return;
  }

  if (/^\/rest\/api\/[23]\/field$/.test(url.pathname) && req.method === 'GET') {
    sendJson(
      res,
      200,
      FIELDS.map((field) => ({
        ...field,
        key: field.id,
        orderable: true,
        navigable: true,
        searchable: true,
        clauseNames: field.custom ? [`cf[${field.schema.customId}]`, field.name] : [field.id],
        untranslatedName: field.name,
      })),
    );
    return;
  }

  const issueList = url.pathname.match(/^\/rest\/api\/3\/issue\/([^/]+)\/(changelog|comment)$/);
  if (issueList !== null && req.method === 'GET') {
    const issueKey = decodeURIComponent(issueList[1]);
    if (!issueExists(issueKey)) {
      sendErrors(res, 404, ['Issue does not exist or you do not have permission to see it.']);
    } else if (issueList[2] === 'changelog') {
      handleChangelog(res, url, base, issueKey);
    } else {
      handleComments(res, url, base, issueKey);
    }
    return;
  }

  if (/^\/rest\/api\/[23]\/user\/properties$/.test(url.pathname) && req.method === 'GET') {
    handleUserPropertyKeys(res, url, base, me);
    return;
  }

  const userProperty = url.pathname.match(/^\/rest\/api\/[23]\/user\/properties\/([^/]+)$/);
  if (userProperty !== null) {
    await handleUserProperty(req, res, url, me, decodeURIComponent(userProperty[1]));
    return;
  }

  const worklog = url.pathname.match(
    /^\/rest\/api\/([23])\/issue\/([^/]+)\/worklog(?:\/([^/]+))?$/,
  );
  if (worklog !== null) {
    const worklogId = worklog[3] === undefined ? undefined : decodeURIComponent(worklog[3]);
    await handleWorklogs(
      req,
      res,
      url,
      base,
      me,
      worklog[1] as ApiVersion,
      decodeURIComponent(worklog[2]),
      worklogId,
    );
    return;
  }

  sendErrors(res, 404, ['Not found']);
}

function resolvePort(port?: number): number {
  if (port !== undefined) {
    return port;
  }
  const envPort = Number(process.env['PORT']);
  return Number.isInteger(envPort) && envPort >= 0 ? envPort : DEFAULT_PORT;
}

function startServer(port?: number): Promise<Server> {
  const server = http.createServer((req, res) => {
    handleRequest(req, res).catch(() => {
      sendErrors(res, 500, ['Internal server error']);
    });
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

/** Every write received since the last reset: method, path and query parameters. */
function writes(): RecordedWrite[] {
  return recordedWrites.map((write) => ({ ...write, query: { ...write.query } }));
}

/** Makes every worklog write to `issueKey` fail with 400, as Jira does for a locked issue. */
function lockIssue(issueKey: string): void {
  lockedIssues.add(issueKey);
}

/** Lets worklog writes to `issueKey` through again. */
function unlockIssue(issueKey: string): void {
  lockedIssues.delete(issueKey);
}

/** Makes the next `count` writes fail with `status`, sending `headers` (e.g. Retry-After). */
function failNext(status: number, count = 1, headers: Record<string, string> = {}): void {
  plannedFailure = count > 0 ? { status, remaining: count, headers } : null;
}

resetMockJira();

if (typeof require !== 'undefined' && typeof module !== 'undefined' && require.main === module) {
  startServer().then((server) => {
    const address = server.address();
    const port = typeof address === 'object' && address !== null ? address.port : resolvePort();
    console.log(`Mock Jira server listening on http://localhost:${port}`);
  });
}

export = { startServer, stopServer, resetMockJira, writes, lockIssue, unlockIssue, failNext };
