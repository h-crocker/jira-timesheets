import { TestBed } from '@angular/core/testing';
import { provideRouter, ActivatedRoute } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import type * as http from 'node:http';
import mockServer from '../../../../mock-jira-server';
import { HomePage } from './home-page';
import type { JiraCredentials } from '../../models/domain';
import { JiraIntegrationService } from '../../services/jira-integration.service';
import { parseDateKey } from '../../services/schedule-time';
import { SettingsService } from '../../services/settings.service';
import { WeekCache } from '../../services/week-cache';

const { startServer, stopServer, resetMockJira } = mockServer;

const WEEK = '2026-09-28';

describe('HomePage', () => {
  let server: http.Server;
  let credentials: JiraCredentials;

  beforeAll(async () => {
    server = await startServer(0);
    const address = server.address();
    if (address === null || typeof address !== 'object') {
      throw new Error('mock server has no address');
    }
    credentials = {
      email: 'dev@example.com',
      apiToken: 'test-token',
      host: `http://localhost:${address.port}`,
    };
  });

  afterAll(async () => {
    await stopServer(server);
  });

  beforeEach(() => {
    localStorage.clear();
    resetMockJira();
    const paramMap = {
      get: (key: string) => (key === 'week' ? WEEK : null),
      getAll: () => [] as string[],
      has: (key: string) => key === 'week',
      keys: ['week'],
    };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: { queryParamMap: paramMap },
            queryParamMap: new BehaviorSubject(paramMap),
          },
        },
      ],
    });
  });

  async function create(seed?: (settings: SettingsService) => void) {
    const settings = TestBed.inject(SettingsService);
    settings.setCredentials(credentials);
    seed?.(settings);
    const fixture = TestBed.createComponent(HomePage);
    fixture.detectChanges();
    // Simulate the App shell's effect that loads the week's worklogs.
    const weekCache = TestBed.inject(WeekCache);
    const jira = TestBed.inject(JiraIntegrationService);
    const weekStart = parseDateKey(WEEK);
    if (weekStart !== null) {
      void weekCache.loadWeek(weekStart, jira, credentials);
    }
    return fixture;
  }

  const root = (fixture: { nativeElement: unknown }) => fixture.nativeElement as HTMLElement;

  async function settle(fixture: Awaited<ReturnType<typeof create>>) {
    for (let i = 0; i < 40; i++) {
      await new Promise((resolve) => setTimeout(resolve, 25));
      fixture.detectChanges();
      if (!fixture.componentInstance.loading()) {
        break;
      }
    }
    await fixture.whenStable();
    fixture.detectChanges();
  }

  it('renders the worklogs in the calendar', async () => {
    const fixture = await create();
    await settle(fixture);
    const calendar = root(fixture).querySelector('app-week-calendar');
    expect(calendar).toBeTruthy();
    // The calendar should have items.
    const items = root(fixture).querySelectorAll('.cal-event');
    expect(items.length).toBeGreaterThan(0);
  });

  it('shows the empty state when there are no credentials', () => {
    const settings = TestBed.inject(SettingsService);
    settings.clearCredentials();
    const fixture = TestBed.createComponent(HomePage);
    fixture.detectChanges();
    expect(root(fixture).querySelector('.empty-state')).toBeTruthy();
    expect(root(fixture).textContent).toContain('Connect to Jira to see your week');
  });

  it('shows the week summary', async () => {
    const fixture = await create();
    await settle(fixture);
    const summary = root(fixture).querySelector('app-week-summary');
    expect(summary).toBeTruthy();
  });

  it('shows the legend', async () => {
    const fixture = await create();
    await settle(fixture);
    const legend = root(fixture).querySelector('.legend');
    expect(legend).toBeTruthy();
    expect(legend!.textContent).toContain('Logged in Jira');
  });

  it('a cached week renders before its refresh resolves', async () => {
    // First load: populates the cache.
    const fixture1 = await create();
    await settle(fixture1);
    const items1 = root(fixture1).querySelectorAll('.cal-event');
    expect(items1.length).toBeGreaterThan(0);

    // Second load of the same week: the cached data should show at once,
    // before the background refresh resolves.
    const fixture2 = TestBed.createComponent(HomePage);
    fixture2.detectChanges();
    // The cached week should render immediately (no loading state).
    expect(fixture2.componentInstance.loading()).toBe(false);
    const items2 = root(fixture2).querySelectorAll('.cal-event');
    expect(items2.length).toBeGreaterThan(0);
  });
});
