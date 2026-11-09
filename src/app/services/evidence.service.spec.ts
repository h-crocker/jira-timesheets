import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import type { CalendarEventInfo, JiraWorklog } from '../models/domain';
import { EvidenceService } from './evidence.service';
import { GithubIntegrationService, type PullRequestActivity } from './github-integration.service';
import { GraphService } from './graph.service';
import { JiraIntegrationService } from './jira-integration.service';
import { MicrosoftAuthService, type MicrosoftAccount } from './microsoft-auth.service';
import { SettingsService } from './settings.service';

const WEEK = new Date(2026, 10, 2);

const worklog: JiraWorklog = {
  id: '10001',
  issueKey: 'WEB-142',
  started: new Date(2026, 10, 2, 9),
  timeSpentSeconds: 3600,
  generated: false,
};

const pull: PullRequestActivity = {
  repo: 'acme/web',
  number: 212,
  title: 'WEB-142 Card list skeleton',
  url: 'https://github.example.com/acme/web/pull/212',
  body: '',
  branch: 'feature/card-list',
  actions: [{ id: 'gh:acme/web#212:pr-opened', kind: 'pr-opened', at: new Date(2026, 10, 3, 11) }],
};

const event = { id: 'evt-1', showAs: 'oof' } as CalendarEventInfo;

function setup(options: { jira?: boolean; github?: boolean; account?: MicrosoftAccount | null }) {
  const jira = {
    fetchMyWorklogs: vi.fn().mockResolvedValue([worklog]),
    fetchIssueSummaries: vi
      .fn()
      .mockImplementation(
        async (keys: string[]) =>
          new Map(keys.filter((k) => k === 'WEB-142').map((k) => [k, 'Checkout'])),
      ),
    fetchJiraEvidence: vi.fn().mockResolvedValue([]),
    fetchInProgressAssigned: vi.fn().mockResolvedValue([]),
  };
  const github = { fetchMyPullRequestActivity: vi.fn().mockResolvedValue([pull]) };
  const graph = {
    fetchEvents: vi.fn().mockResolvedValue([event]),
    fetchSentMessages: vi.fn().mockResolvedValue([]),
  };
  const account =
    options.account === undefined ? { name: 'Mock User', username: 'm' } : options.account;
  const auth = { account: signal(account), restore: vi.fn().mockResolvedValue(account) };
  const settings = {
    credentials: signal(options.jira === false ? null : { host: 'h', email: 'e', apiToken: 't' }),
    githubCredentials: signal(options.github === false ? null : { token: 't', apiUrl: 'u' }),
  };
  TestBed.configureTestingModule({
    providers: [
      { provide: JiraIntegrationService, useValue: jira },
      { provide: GithubIntegrationService, useValue: github },
      { provide: GraphService, useValue: graph },
      { provide: MicrosoftAuthService, useValue: auth },
      { provide: SettingsService, useValue: settings },
    ],
  });
  return { service: TestBed.inject(EvidenceService), jira, github, graph };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('EvidenceService', () => {
  it('loads every source in parallel and marks each done', async () => {
    const { service, jira, github, graph } = setup({});
    const week = service.week(WEEK);
    expect(week().status.jira).toEqual({ state: 'loading' });
    await settle();

    const loaded = week();
    expect(loaded.status).toEqual({
      jira: { state: 'done' },
      github: { state: 'done' },
      outlook: { state: 'done' },
      teams: { state: 'done' },
    });
    expect(loaded.worklogs).toEqual([worklog]);
    expect(loaded.summaries.get('WEB-142')).toBe('Checkout');
    expect(loaded.githubEvidence.map((e) => e.issueKey)).toEqual(['WEB-142']);
    expect(loaded.events).toEqual([event]);
    // The timeline: a week either side.
    expect(jira.fetchJiraEvidence).toHaveBeenCalledWith(
      new Date(2026, 9, 26),
      new Date(2026, 10, 16),
    );
    expect(github.fetchMyPullRequestActivity).toHaveBeenCalledWith(
      new Date(2026, 9, 26),
      new Date(2026, 10, 16),
    );
    expect(graph.fetchEvents).toHaveBeenCalledWith(WEEK, new Date(2026, 10, 9));
  });

  it('keeps the title of every pull request for worklog comments', async () => {
    const { service } = setup({});
    const week = service.week(WEEK);
    await settle();
    expect([...week().pullTitles]).toEqual([['acme/web#212', 'WEB-142 Card list skeleton']]);
  });

  it('checks the keys Teams messages name against Jira', async () => {
    const { service, graph, jira } = setup({});
    const messages = [
      { id: 'm1', chatId: 'c', at: new Date(2026, 10, 3, 10), issueKeys: ['WEB-142', 'NOPE-1'] },
      { id: 'm2', chatId: 'c', at: new Date(2026, 10, 3, 11), issueKeys: ['WEB-142'] },
    ];
    graph.fetchSentMessages.mockResolvedValue(messages);
    const week = service.week(WEEK);
    await settle();

    expect(week().messages).toEqual(messages);
    expect([...week().messageKeys]).toEqual(['WEB-142']);
    expect(jira.fetchIssueSummaries).toHaveBeenCalledWith(['WEB-142', 'NOPE-1']);
  });

  it('caches a week for the session and reloads on request', async () => {
    const { service, jira } = setup({});
    service.week(WEEK);
    await settle();
    service.week(WEEK);
    await settle();
    expect(jira.fetchMyWorklogs).toHaveBeenCalledTimes(1);

    await service.reload(WEEK);
    expect(jira.fetchMyWorklogs).toHaveBeenCalledTimes(2);
  });

  it('reads the given tickets too on a reload, for worklogs search has not caught up with', async () => {
    const { service, jira } = setup({});
    service.week(WEEK);
    await settle();
    await service.reload(WEEK, ['WEB-142']);
    expect(jira.fetchMyWorklogs.mock.lastCall?.[2]).toEqual(['WEB-142']);
  });

  it('marks sources that are not set up as not connected', async () => {
    const { service, github, graph } = setup({ github: false, account: null });
    const week = service.week(WEEK);
    await settle();

    expect(week().status.github).toEqual({ state: 'not-connected' });
    expect(week().status.outlook).toEqual({ state: 'not-connected' });
    expect(week().status.teams).toEqual({ state: 'not-connected' });
    expect(week().status.jira).toEqual({ state: 'done' });
    expect(github.fetchMyPullRequestActivity).not.toHaveBeenCalled();
    expect(graph.fetchEvents).not.toHaveBeenCalled();
  });

  it('records a failure with its message, and a retry reads that source again', async () => {
    const { service, graph } = setup({});
    graph.fetchEvents.mockRejectedValueOnce(new Error('Graph is down'));
    const week = service.week(WEEK);
    await settle();
    expect(week().status.outlook).toEqual({ state: 'error', message: 'Graph is down' });
    expect(week().status.teams).toEqual({ state: 'done' });

    await service.retry(WEEK, 'outlook');
    expect(week().status.outlook).toEqual({ state: 'done' });
    expect(week().events).toEqual([event]);
  });

  it('shows the worklogs before the rest of Jira has arrived', async () => {
    const { service, jira } = setup({});
    let finish: (value: unknown[]) => void = () => undefined;
    jira.fetchJiraEvidence.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const week = service.week(WEEK);
    await settle();
    expect(week().worklogs).toEqual([worklog]);
    expect(week().status.jira).toEqual({ state: 'loading' });

    finish([]);
    await settle();
    expect(week().status.jira).toEqual({ state: 'done' });
  });
});
