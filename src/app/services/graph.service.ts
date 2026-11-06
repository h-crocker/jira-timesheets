import { Injectable, inject } from '@angular/core';
import type { CalendarEventInfo, MeetingResponse, SentMessage } from '../models/domain';
import { issueKeysIn } from './activity-mapping';
import { mapLimited } from './map-limited';
import { MicrosoftAuthService } from './microsoft-auth.service';
import { SettingsService } from './settings.service';

/** What a failed Graph request throws. `status` is null for a network error. */
export class GraphError extends Error {
  constructor(
    message: string,
    readonly status: number | null,
  ) {
    super(message);
    this.name = 'GraphError';
  }
}

interface GraphPage<T> {
  value: T[];
  '@odata.nextLink'?: string;
}

interface GraphDateTime {
  dateTime: string;
  timeZone: string;
}

interface GraphEvent {
  id: string;
  subject: string | null;
  start: GraphDateTime;
  end: GraphDateTime;
  isAllDay: boolean;
  isCancelled: boolean;
  showAs: string;
  responseStatus: { response: string } | null;
  seriesMasterId: string | null;
  type: string;
  organizer: { emailAddress: { name: string } } | null;
  isOrganizer: boolean;
}

interface GraphChat {
  id: string;
  lastMessagePreview?: { createdDateTime: string } | null;
}

interface GraphMessage {
  id: string;
  messageType: string;
  createdDateTime: string;
  from: { user: { id: string } | null } | null;
  body: { content: string } | null;
}

const EVENT_FIELDS =
  'id,subject,start,end,isAllDay,isCancelled,showAs,responseStatus,seriesMasterId,type,organizer,isOrganizer';
const RESPONSES: ReadonlySet<string> = new Set([
  'accepted',
  'tentativelyAccepted',
  'declined',
  'notResponded',
  'none',
]);

// Like saving (D23): four requests at a time; a 429 waits for Retry-After (or 1, 2, 4 seconds)
// up to 3 times; a 5xx or network error is retried once after a second.
const CONCURRENCY = 4;
const RATE_LIMIT_RETRIES = 3;
const SERVER_RETRY_MS = 1000;

const realSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** A Graph dateTimeTimeZone asked for in UTC ("2026-09-28T09:30:00.0000000"). */
/** Graph sends seven fractional digits; the ECMAScript date format only promises three. */
export function utcDate({ dateTime }: GraphDateTime): Date {
  const trimmed = dateTime.replace(/(\.\d{3})\d+/, '$1');
  return new Date(/(Z|[+-]\d{2}:\d{2})$/.test(trimmed) ? trimmed : `${trimmed}Z`);
}

function toEvent(event: GraphEvent): CalendarEventInfo {
  const answer = event.responseStatus?.response ?? 'none';
  const response: MeetingResponse = event.isOrganizer
    ? 'organizer'
    : RESPONSES.has(answer)
      ? (answer as MeetingResponse)
      : 'none';
  return {
    id: event.id,
    subject: event.subject ?? '',
    start: utcDate(event.start),
    end: utcDate(event.end),
    isAllDay: event.isAllDay,
    isCancelled: event.isCancelled,
    showAs: event.showAs,
    response,
    ...(event.seriesMasterId ? { seriesId: event.seriesMasterId } : {}),
    organizerName: event.organizer?.emailAddress.name ?? '',
  };
}

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

/** The text of a message body: tags become spaces and the common entities are decoded. */
export function plainText(html: string): string {
  return html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(#\d+|[a-z]+);/gi, (entity, name: string) =>
      name.startsWith('#')
        ? String.fromCharCode(Number(name.slice(1)))
        : (ENTITIES[name.toLowerCase()] ?? entity),
    );
}

/** Reads your Outlook calendar and Teams chats through Microsoft Graph. */
@Injectable({ providedIn: 'root' })
export class GraphService {
  private readonly settingsService = inject(SettingsService);
  private readonly auth = inject(MicrosoftAuthService);
  /** Waits between retries; tests replace it. */
  sleep = realSleep;

  private running = 0;
  private readonly waiting: Array<() => void> = [];

  async fetchMe(): Promise<{ id: string; displayName: string }> {
    const { id, displayName } = await this.get<{ id: string; displayName: string }>('/me');
    return { id, displayName };
  }

  /** Calendar events overlapping [from, to). */
  async fetchEvents(from: Date, to: Date): Promise<CalendarEventInfo[]> {
    const query = [
      `startDateTime=${from.toISOString()}`,
      `endDateTime=${to.toISOString()}`,
      '$top=100',
      `$select=${EVENT_FIELDS}`,
    ].join('&');
    const events = await this.getAll<GraphEvent>(`/me/calendarView?${query}`, {
      Prefer: 'outlook.timezone="UTC"',
    });
    return events.map(toEvent);
  }

  /**
   * Chat messages you sent in [from, to): only their time, chat and the ticket keys they name.
   * The text is scanned here and dropped (D7).
   */
  async fetchSentMessages(from: Date, to: Date): Promise<SentMessage[]> {
    const me = await this.fetchMe();
    const chatIds = await this.chatsActiveSince(from);
    const perChat = await mapLimited(chatIds, CONCURRENCY, (chatId) =>
      this.sentInChat(chatId, me.id, from, to),
    );
    return perChat.flat().sort((a, b) => a.at.getTime() - b.at.getTime());
  }

  /** Chats with a message since `from`; they come newest first, so stop at the first older. */
  private async chatsActiveSince(from: Date): Promise<string[]> {
    const ids: string[] = [];
    let url: string | undefined =
      '/me/chats?$expand=lastMessagePreview&$orderby=lastMessagePreview/createdDateTime desc&$top=50';
    while (url !== undefined) {
      const page: GraphPage<GraphChat> = await this.get<GraphPage<GraphChat>>(url);
      for (const chat of page.value) {
        const last = chat.lastMessagePreview?.createdDateTime;
        if (last === undefined) {
          continue; // No messages at all.
        }
        if (new Date(last) < from) {
          return ids;
        }
        ids.push(chat.id);
      }
      url = page['@odata.nextLink'];
    }
    return ids;
  }

  private async sentInChat(
    chatId: string,
    myId: string,
    from: Date,
    to: Date,
  ): Promise<SentMessage[]> {
    const sent: SentMessage[] = [];
    let url: string | undefined =
      `/me/chats/${encodeURIComponent(chatId)}/messages?$top=50&$orderby=createdDateTime desc` +
      `&$filter=createdDateTime lt ${to.toISOString()}`;
    while (url !== undefined) {
      const page: GraphPage<GraphMessage> = await this.get<GraphPage<GraphMessage>>(url);
      for (const message of page.value) {
        const at = new Date(message.createdDateTime);
        if (at < from) {
          return sent;
        }
        if (message.messageType === 'message' && message.from?.user?.id === myId && at < to) {
          sent.push({
            id: message.id,
            chatId,
            at,
            issueKeys: issueKeysIn(plainText(message.body?.content ?? '')),
          });
        }
      }
      url = page['@odata.nextLink'];
    }
    return sent;
  }

  private async getAll<T>(path: string, headers: Record<string, string> = {}): Promise<T[]> {
    const items: T[] = [];
    let url: string | undefined = path;
    while (url !== undefined) {
      const page: GraphPage<T> = await this.get<GraphPage<T>>(url, headers);
      items.push(...page.value);
      url = page['@odata.nextLink'];
    }
    return items;
  }

  private async get<T>(pathOrUrl: string, headers: Record<string, string> = {}): Promise<T> {
    await this.acquire();
    try {
      return (await (await this.fetchWithRetries(pathOrUrl, headers)).json()) as T;
    } finally {
      this.release();
    }
  }

  private async fetchWithRetries(
    pathOrUrl: string,
    headers: Record<string, string>,
  ): Promise<Response> {
    const base = this.settingsService.settings().microsoft.graphUrl.trim().replace(/\/+$/, '');
    const url = /^https?:\/\//.test(pathOrUrl) ? pathOrUrl : `${base}${pathOrUrl}`;
    let rateLimitRetries = 0;
    let retriedFailure = false;
    for (;;) {
      const token = await this.auth.getToken();
      let response: Response | null = null;
      try {
        response = await fetch(url, {
          headers: { ...headers, Authorization: `Bearer ${token}` },
        });
      } catch {
        // A network error: retried once below.
      }
      if (response?.ok) {
        return response;
      }
      const status = response?.status ?? null;
      if (status === 429 && rateLimitRetries < RATE_LIMIT_RETRIES) {
        const retryAfter = Number(response?.headers.get('Retry-After') ?? NaN);
        const seconds = Number.isFinite(retryAfter) ? retryAfter : 2 ** rateLimitRetries;
        rateLimitRetries++;
        await this.sleep(seconds * 1000);
        continue;
      }
      if ((status === null || status >= 500) && !retriedFailure) {
        retriedFailure = true;
        await this.sleep(SERVER_RETRY_MS);
        continue;
      }
      throw await this.failure(response);
    }
  }

  private async failure(response: Response | null): Promise<GraphError> {
    if (response === null) {
      return new GraphError('Could not reach Microsoft Graph', null);
    }
    if (response.status === 401) {
      return new GraphError('Microsoft rejected the sign-in; sign in again', 401);
    }
    let message = response.statusText;
    try {
      const body = (await response.json()) as { error?: { message?: string } };
      message = body.error?.message ?? message;
    } catch {
      // Not JSON; keep the status text.
    }
    return new GraphError(
      `Microsoft Graph request failed: ${response.status} ${message}`,
      response.status,
    );
  }

  /** At most four requests in flight across every read. */
  private acquire(): Promise<void> {
    if (this.running < CONCURRENCY) {
      this.running++;
      return Promise.resolve();
    }
    return new Promise((resolve) => this.waiting.push(resolve));
  }

  private release(): void {
    const next = this.waiting.shift();
    if (next === undefined) {
      this.running--;
    } else {
      next();
    }
  }
}
