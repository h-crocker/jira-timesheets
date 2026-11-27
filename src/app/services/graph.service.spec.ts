import type * as http from 'node:http';
import { TestBed } from '@angular/core/testing';
import mockGraph from '../../../mock-graph-server';
import { GraphError, GraphService, plainText, utcDate } from './graph.service';
import { MSAL_LOADER } from './microsoft-auth.service';
import { SettingsService } from './settings.service';

const { startServer, stopServer, resetMockGraph, setPageLimit, throttleNext } = mockGraph;

// The seed week: Monday 28 September 2026 (UTC) to the next Monday.
const NOW = new Date('2026-09-30T12:00:00Z');
const MONDAY = new Date('2026-09-28T00:00:00Z');
const NEXT_MONDAY = new Date('2026-10-05T00:00:00Z');

describe('plainText', () => {
  it('turns tags into spaces and decodes entities', () => {
    expect(plainText('<p>API-87&nbsp;done &amp; <b>WEB-1</b>&#33;</p>')).toBe(
      ' API-87 done &  WEB-1 ! ',
    );
  });
});

describe('GraphService', () => {
  let server: http.Server;
  let graphUrl: string;
  let sleeps: number[];

  beforeAll(async () => {
    server = await startServer(0);
    const address = server.address();
    if (address === null || typeof address !== 'object') {
      throw new Error('mock server has no address');
    }
    graphUrl = `http://localhost:${address.port}/v1.0`;
  });

  afterAll(async () => {
    await stopServer(server);
  });

  beforeEach(() => {
    localStorage.clear();
    resetMockGraph(NOW);
    sleeps = [];
    TestBed.configureTestingModule({
      providers: [
        {
          provide: MSAL_LOADER,
          useValue: () => Promise.reject(new Error('MSAL must not load against the mock')),
        },
      ],
    });
  });

  function service(): GraphService {
    TestBed.inject(SettingsService).updateSettings({
      microsoft: { tenantId: '', clientId: '', graphUrl, accessToken: '', tokenUrl: '' },
    });
    const graph = TestBed.inject(GraphService);
    graph.sleep = async (ms) => {
      sleeps.push(ms);
    };
    return graph;
  }

  it('reads who you are', async () => {
    expect(await service().fetchMe()).toEqual({ id: mockGraph.ME_ID, displayName: 'Mock User' });
  });

  it('maps the week of events, with how you answered each', async () => {
    const events = await service().fetchEvents(MONDAY, NEXT_MONDAY);
    const byId = Object.fromEntries(events.map((event) => [event.id, event]));

    expect(events).toHaveLength(13);
    expect(byId['evt-standup-0']).toEqual({
      id: 'evt-standup-0',
      subject: 'Daily stand-up',
      start: new Date('2026-09-28T09:30:00Z'),
      end: new Date('2026-09-28T09:45:00Z'),
      isAllDay: false,
      isCancelled: false,
      showAs: 'busy',
      response: 'accepted',
      seriesId: 'series-standup',
      organizerName: 'Sam Rivera',
    });
    const responses = Object.fromEntries(events.map((event) => [event.id, event.response]));
    expect(responses).toMatchObject({
      'evt-planning-0': 'accepted',
      'evt-design-review': 'organizer',
      'evt-lunch-talk': 'tentativelyAccepted',
      'evt-town-hall': 'declined',
      'evt-architecture': 'notResponded',
      'evt-out-of-office': 'organizer',
    });
    expect(byId['evt-design-review'].seriesId).toBeUndefined();
    expect(byId['evt-design-review'].organizerName).toBe('Mock User');
    expect(byId['evt-cancelled'].isCancelled).toBe(true);
    expect(byId['evt-hack-day']).toMatchObject({
      isAllDay: true,
      start: new Date('2026-09-30T00:00:00Z'),
      end: new Date('2026-10-01T00:00:00Z'),
    });
    expect(byId['evt-out-of-office'].showAs).toBe('oof');
    expect(byId['evt-last-week']).toBeUndefined();
  });

  it('follows @odata.nextLink through every page', async () => {
    setPageLimit(2);
    const graph = service();
    expect(await graph.fetchEvents(MONDAY, NEXT_MONDAY)).toHaveLength(13);
    const messages = await graph.fetchSentMessages(MONDAY, NEXT_MONDAY);
    expect(messages).toHaveLength(11);
  });

  it('returns only messages you sent in the range, with the ticket keys they name', async () => {
    const messages = await service().fetchSentMessages(MONDAY, NEXT_MONDAY);
    expect(
      messages.map((message) => [message.at.toISOString(), message.chatId, message.issueKeys]),
    ).toEqual([
      ['2026-09-28T10:05:00.000Z', '19:web-team@thread.v2', ['WEB-142']],
      ['2026-09-29T11:20:00.000Z', '19:web-team@thread.v2', ['WEB-150']],
      ['2026-09-29T11:46:00.000Z', '19:lunch@thread.v2', []],
      ['2026-09-30T14:02:00.000Z', '19:web-team@thread.v2', []],
      ['2026-09-30T14:03:00.000Z', '19:web-team@thread.v2', []],
      ['2026-09-30T14:05:00.000Z', '19:web-team@thread.v2', []],
      ['2026-09-30T14:06:00.000Z', '19:web-team@thread.v2', []],
      ['2026-09-30T14:08:00.000Z', '19:web-team@thread.v2', []],
      ['2026-09-30T14:11:00.000Z', '19:web-team@thread.v2', []],
      ['2026-10-01T11:10:00.000Z', '19:mock-user_sam-rivera@unq.gbl.spaces', ['API-87', 'DOC-12']],
      ['2026-10-01T11:12:00.000Z', '19:mock-user_sam-rivera@unq.gbl.spaces', []],
    ]);
  });

  it('keeps nothing of the message text', async () => {
    const messages = await service().fetchSentMessages(MONDAY, NEXT_MONDAY);
    for (const message of messages) {
      expect(Object.keys(message).sort()).toEqual(['at', 'chatId', 'id', 'issueKeys']);
    }
    expect(JSON.stringify(messages)).not.toMatch(/Picked up|headers look right|Checking the build/);
  });

  it('honours both ends of the range', async () => {
    const messages = await service().fetchSentMessages(
      new Date('2026-09-29T11:20:00Z'),
      new Date('2026-09-30T14:05:00Z'),
    );
    expect(messages.map((message) => message.at.toISOString())).toEqual([
      '2026-09-29T11:20:00.000Z',
      '2026-09-29T11:46:00.000Z',
      '2026-09-30T14:02:00.000Z',
      '2026-09-30T14:03:00.000Z',
    ]);
  });

  it('waits for Retry-After and tries again when throttled', async () => {
    throttleNext(2);
    const graph = service();
    expect((await graph.fetchMe()).displayName).toBe('Mock User');
    expect(sleeps).toEqual([0, 0]);
  });

  it('gives up after three throttled retries', async () => {
    throttleNext(4);
    const error = await service()
      .fetchMe()
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(GraphError);
    expect((error as GraphError).status).toBe(429);
    expect(sleeps).toEqual([0, 0, 0]);
  });

  it('retries a network error once, then reports it', async () => {
    TestBed.inject(SettingsService).updateSettings({
      microsoft: {
        tenantId: '',
        clientId: '',
        graphUrl: 'http://localhost:9/v1.0',
        accessToken: '',
        tokenUrl: '',
      },
    });
    const graph = TestBed.inject(GraphService);
    graph.sleep = async (ms) => {
      sleeps.push(ms);
    };
    await expect(graph.fetchMe()).rejects.toThrow('Could not reach Microsoft Graph');
    expect(sleeps).toEqual([1000]);
  });

  it('reads Graph times with seven fractional digits as UTC', () => {
    expect(
      utcDate({ dateTime: '2026-09-28T09:30:00.1234567', timeZone: 'UTC' }).toISOString(),
    ).toBe('2026-09-28T09:30:00.123Z');
    expect(utcDate({ dateTime: '2026-09-28T09:30:00', timeZone: 'UTC' }).toISOString()).toBe(
      '2026-09-28T09:30:00.000Z',
    );
  });
});
