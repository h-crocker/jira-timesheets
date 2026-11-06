import type * as http from 'node:http';
import { TestBed } from '@angular/core/testing';
import mockGithub from '../../../mock-github-server';
import { GithubIntegrationService } from './github-integration.service';
import { SettingsService } from './settings.service';

const { startServer, stopServer, resetMockGithub } = mockGithub;

const MONDAY = new Date(2026, 8, 28);
const NEXT_MONDAY = new Date(2026, 9, 5);

describe('GithubIntegrationService', () => {
  let server: http.Server;
  let apiUrl: string;

  beforeAll(async () => {
    server = await startServer(0);
    const address = server.address();
    if (address === null || typeof address !== 'object') {
      throw new Error('mock server has no address');
    }
    apiUrl = `http://localhost:${address.port}`;
  });

  afterAll(async () => {
    await stopServer(server);
  });

  beforeEach(() => {
    localStorage.clear();
    resetMockGithub();
  });

  function service(orgs: string[] = []): GithubIntegrationService {
    const settings = TestBed.inject(SettingsService);
    settings.setGithubCredentials({ token: 'token', apiUrl });
    settings.updateSettings({ githubOrgs: orgs });
    return TestBed.inject(GithubIntegrationService);
  }

  const describePulls = (
    pulls: Awaited<ReturnType<GithubIntegrationService['fetchMyPullRequestActivity']>>,
  ) =>
    Object.fromEntries(
      pulls.map((pull) => [
        `${pull.repo}#${pull.number}`,
        pull.actions.map((action) => `${action.kind} ${action.at.toISOString()}`),
      ]),
    );

  it("finds what you did on pull requests during the week, and nothing of anyone else's", async () => {
    const pulls = await service().fetchMyPullRequestActivity(MONDAY, NEXT_MONDAY);
    const found = describePulls(pulls);

    expect(Object.keys(found).sort()).toEqual([
      'acme/api#41',
      'acme/tools#7',
      'acme/web#52',
      'acme/web#60',
      'personal/dotfiles#3',
    ]);
    expect(found['acme/api#41']).toEqual([
      'pr-opened 2026-09-28T10:00:00.000Z',
      'commit 2026-09-28T11:00:00.000Z',
      'commit 2026-09-28T14:00:00.000Z',
      'commit 2026-09-29T10:30:00.000Z',
      'commit 2026-10-01T09:30:00.000Z',
      'pr-merged 2026-10-01T15:00:00.000Z',
    ]);
    expect(found['acme/web#52']).toEqual([
      'comment 2026-09-29T08:35:00.000Z',
      'review 2026-09-29T08:40:00.000Z',
    ]);
    const api = pulls.find((pull) => pull.number === 41)!;
    expect(api).toMatchObject({
      title: 'GWP-2070 Add rate limiting',
      branch: 'feature/gwp-2070-rate-limit',
      url: 'https://github.com/acme/api/pull/41',
    });
    expect(api.body).toContain('/browse/GWP-2070');
  });

  it('keeps pull requests you only commented on, as comments', async () => {
    const pulls = await service().fetchMyPullRequestActivity(MONDAY, NEXT_MONDAY);
    expect(describePulls(pulls)['acme/web#60']).toEqual([
      'comment 2026-09-30T16:00:00.000Z',
      'review 2026-10-01T11:00:00.000Z',
    ]);
  });

  it('counts a review with no verdict as a review', async () => {
    const realFetch = globalThis.fetch;
    // devuser's approval on acme/web#52, turned into a review left only as comments.
    const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const response = await realFetch(input, init);
      if (!String(input).includes('/pulls/52/reviews')) {
        return response;
      }
      const reviews = (await response.json()) as Array<{ state: string }>;
      return new Response(
        JSON.stringify(reviews.map((review) => ({ ...review, state: 'COMMENTED' }))),
        { headers: response.headers },
      );
    });
    try {
      const pulls = await service().fetchMyPullRequestActivity(MONDAY, NEXT_MONDAY);
      expect(describePulls(pulls)['acme/web#52']).toContain('review 2026-09-29T08:40:00.000Z');
    } finally {
      spy.mockRestore();
    }
  });

  it('keeps your own pull request even when you only commented on it that week', async () => {
    const pulls = await service().fetchMyPullRequestActivity(
      new Date(Date.UTC(2026, 8, 30, 13, 15)),
      new Date(Date.UTC(2026, 8, 30, 14)),
    );
    expect(Object.keys(describePulls(pulls))).toEqual(['acme/tools#7']);
    expect(pulls[0].actions.map((action) => action.kind)).toEqual(['comment']);
  });

  it('leaves out actions outside the week', async () => {
    const pulls = await service().fetchMyPullRequestActivity(
      new Date(2026, 8, 30),
      new Date(2026, 9, 1),
    );
    // acme/web#60 is a pull request you only commented on (D10); its comment is on 30 Sep.
    expect(Object.keys(describePulls(pulls))).toEqual(['acme/tools#7', 'acme/web#60']);
    expect(describePulls(pulls)['acme/web#60']).toEqual(['comment 2026-09-30T16:00:00.000Z']);
  });

  it('keeps to the organisations in settings', async () => {
    const pulls = await service(['acme']).fetchMyPullRequestActivity(MONDAY, NEXT_MONDAY);
    expect(pulls.map((pull) => pull.repo)).not.toContain('personal/dotfiles');
  });

  it("turns a push to a pull request's branch into a push, and ignores other branches", async () => {
    const pulls = await service().fetchMyPullRequestActivity(MONDAY, NEXT_MONDAY);
    const tools = pulls.find((pull) => pull.repo === 'acme/tools')!;
    expect(tools.actions.filter((action) => action.kind === 'push')).toEqual([
      {
        id: 'gh:acme/tools#7:push:50000006',
        kind: 'push',
        at: new Date('2026-09-30T13:05:00Z'),
        branch: 'chore/ci-tidy',
        eventId: '50000006',
      },
    ]);
    const branches = pulls.flatMap((pull) => pull.actions.map((action) => action.branch));
    expect(branches).not.toContain('spike/new-header');
  });

  it('times a review from its earliest inline comment, and leaves an approval without any untimed', async () => {
    const pulls = await service().fetchMyPullRequestActivity(MONDAY, NEXT_MONDAY);
    const actionsOf = (name: string) =>
      pulls.find((pull) => `${pull.repo}#${pull.number}` === name)!.actions;

    const commented = actionsOf('acme/web#60').find((action) => action.kind === 'review');
    expect(commented).toEqual({
      id: 'gh:acme/web#60:review:6001',
      kind: 'review',
      at: new Date('2026-10-01T11:00:00Z'),
      startedAt: new Date('2026-10-01T10:40:00Z'),
      state: 'COMMENTED',
    });
    // The review's own comments are part of the review, not separate comments.
    expect(actionsOf('acme/web#60').map((action) => action.id)).not.toContain(
      'gh:acme/web#60:comment:6002',
    );

    const approval = actionsOf('acme/web#52').find((action) => action.kind === 'review')!;
    expect(approval.state).toBe('APPROVED');
    expect(approval.startedAt).toBeUndefined();
    expect(actionsOf('acme/web#52').map((action) => action.id)).toContain(
      'gh:acme/web#52:comment:5202',
    );
  });

  it('keeps the commit message on a commit', async () => {
    const pulls = await service().fetchMyPullRequestActivity(MONDAY, NEXT_MONDAY);
    const api = pulls.find((pull) => pull.repo === 'acme/api')!;
    expect(api.actions.find((action) => action.kind === 'commit')).toMatchObject({
      id: 'gh:acme/api#41:commit:a41c0001',
      message: 'Add a token bucket limiter\n\nOne bucket per API key.',
    });
  });

  it('counts a merge only when you merged it', async () => {
    const pulls = await service().fetchMyPullRequestActivity(
      new Date(2026, 8, 14),
      new Date(2026, 8, 21),
    );
    const found = describePulls(pulls);
    expect(Object.keys(found).sort()).toEqual(['acme/api#12', 'globex/mobile#9']);
    // Your own pull request, merged by a colleague.
    expect(found['acme/api#12']).toEqual([
      'pr-opened 2026-09-14T10:00:00.000Z',
      'commit 2026-09-14T10:00:00.000Z',
      'push 2026-09-14T10:05:00.000Z',
    ]);
    // A colleague's pull request in another organisation, merged by you.
    expect(found['globex/mobile#9']).toEqual([
      'review 2026-09-16T11:00:00.000Z',
      'commit 2026-09-16T14:00:00.000Z',
      'push 2026-09-16T14:05:00.000Z',
      'pr-merged 2026-09-17T10:00:00.000Z',
    ]);
    expect(pulls.find((pull) => pull.repo === 'globex/mobile')!.actions[0].startedAt).toEqual(
      new Date('2026-09-16T10:20:00Z'),
    );
  });

  it('searches with one org: qualifier per organisation in settings', async () => {
    const realFetch = globalThis.fetch;
    const searches: string[] = [];
    const spy = vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
      const url = new URL(String(input));
      if (url.pathname === '/search/issues') {
        searches.push(url.searchParams.get('q') ?? '');
      }
      return realFetch(input, init);
    });
    let pulls: Awaited<ReturnType<GithubIntegrationService['fetchMyPullRequestActivity']>>;
    try {
      pulls = await service(['acme', 'globex']).fetchMyPullRequestActivity(
        new Date(2026, 8, 14),
        new Date(2026, 8, 21),
      );
    } finally {
      spy.mockRestore();
    }
    expect(searches).toHaveLength(3);
    for (const query of searches) {
      expect(query.split(' ').filter((term) => term.startsWith('org:'))).toEqual([
        'org:acme',
        'org:globex',
      ]);
    }
    expect(pulls.map((pull) => pull.repo).sort()).toEqual(['acme/api', 'globex/mobile']);
  });

  it('reads one page of events when it already reaches back before the week', async () => {
    const realFetch = globalThis.fetch;
    const eventCalls: string[] = [];
    const spy = vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
      if (String(input).includes('/events')) {
        eventCalls.push(String(input));
      }
      return realFetch(input, init);
    });
    try {
      await service().fetchMyPullRequestActivity(MONDAY, NEXT_MONDAY);
    } finally {
      spy.mockRestore();
    }
    expect(eventCalls).toEqual([`${apiUrl}/users/devuser/events?per_page=100`]);
  });

  it('carries on without pushes when the events call fails', async () => {
    const realFetch = globalThis.fetch;
    const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      if (String(input).includes('/events')) {
        return new Response(JSON.stringify({ message: 'Server Error' }), { status: 500 });
      }
      return realFetch(input, init);
    });
    let pulls: Awaited<ReturnType<GithubIntegrationService['fetchMyPullRequestActivity']>>;
    try {
      pulls = await service().fetchMyPullRequestActivity(MONDAY, NEXT_MONDAY);
    } finally {
      spy.mockRestore();
    }
    const found = describePulls(pulls);
    expect(found['acme/tools#7']).toEqual([
      'pr-opened 2026-09-30T13:00:00.000Z',
      'commit 2026-09-30T13:00:00.000Z',
      'comment 2026-09-30T13:30:00.000Z',
    ]);
    expect(found['acme/api#41']).toHaveLength(6);
  });

  it('follows pagination and sends the token', async () => {
    const realFetch = globalThis.fetch;
    const requests: Array<{ url: string; auth: string | null }> = [];
    const spy = vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
      requests.push({
        url: String(input),
        auth: new Headers(init?.headers).get('Authorization'),
      });
      return realFetch(input, init);
    });
    try {
      await service().fetchMyPullRequestActivity(MONDAY, NEXT_MONDAY);
    } finally {
      spy.mockRestore();
    }
    expect(requests.every((request) => request.auth === 'Bearer token')).toBe(true);
    expect(requests.some((request) => request.url.includes('/search/issues'))).toBe(true);
  });

  it('reports GitHub errors with their message', async () => {
    TestBed.inject(SettingsService).setGithubCredentials({
      token: 'token',
      apiUrl: `${apiUrl}/nope`,
    });
    await expect(
      TestBed.inject(GithubIntegrationService).fetchMyPullRequestActivity(MONDAY, NEXT_MONDAY),
    ).rejects.toThrow('GitHub request failed: 404 Not Found');
  });

  describe('fetchUser', () => {
    it('reads the login of the saved credentials from /user', async () => {
      await expect(service().fetchUser()).resolves.toEqual({ login: 'devuser' });
    });

    it('uses the credentials it is given instead of the saved ones', async () => {
      const github = TestBed.inject(GithubIntegrationService);
      const realFetch = globalThis.fetch;
      const requests: Array<{ url: string; auth: string | null }> = [];
      const spy = vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
        requests.push({
          url: String(input),
          auth: new Headers(init?.headers).get('Authorization'),
        });
        return realFetch(input, init);
      });
      try {
        // Nothing is saved: only the given credentials can reach the mock.
        await expect(github.fetchUser({ token: 'typed', apiUrl: `${apiUrl}/` })).resolves.toEqual({
          login: 'devuser',
        });
      } finally {
        spy.mockRestore();
      }
      expect(requests).toEqual([{ url: `${apiUrl}/user`, auth: 'Bearer typed' }]);
      expect(TestBed.inject(SettingsService).githubCredentials()).toBeNull();
    });

    it('reports a failed check with its message', async () => {
      await expect(
        TestBed.inject(GithubIntegrationService).fetchUser({
          token: 'typed',
          apiUrl: `${apiUrl}/nope`,
        }),
      ).rejects.toThrow('GitHub request failed: 404 Not Found');
    });

    it('says when GitHub is not set up', async () => {
      await expect(TestBed.inject(GithubIntegrationService).fetchUser()).rejects.toThrow(
        'GitHub is not set up',
      );
    });
  });
});
