import { TestBed } from '@angular/core/testing';
import { provideRouter, ActivatedRoute, Router } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import type * as http from 'node:http';
import mockServer from '../../mock-jira-server';
import { App } from './app';
import type { JiraCredentials } from './models/domain';
import { SettingsService } from './services/settings.service';
import { WeekCache } from './services/week-cache';
import { JiraIntegrationService } from './services/jira-integration.service';

const { startServer, stopServer, resetMockJira } = mockServer;

const WEEK = '2026-09-28';

describe('App (shell)', () => {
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
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    return fixture;
  }

  const root = (fixture: { nativeElement: unknown }) => fixture.nativeElement as HTMLElement;

  it('renders the header with brand, week-nav, Copy and gear', async () => {
    const fixture = await create();
    const header = root(fixture).querySelector('.app-header');
    expect(header).toBeTruthy();
    expect(header!.querySelector('.brand')).toBeTruthy();
    expect(header!.querySelector('app-week-nav')).toBeTruthy();
    expect(header!.querySelector('.header-actions')).toBeTruthy();
    expect(header!.textContent).toContain('Timesheets');
  });

  it('renders the router outlet', async () => {
    const fixture = await create();
    const outlet = root(fixture).querySelector('router-outlet');
    expect(outlet).toBeTruthy();
  });

  it('shows the week label in the header', async () => {
    const fixture = await create();
    const weekLabel = root(fixture).querySelector('.week-label');
    expect(weekLabel).toBeTruthy();
    expect(weekLabel!.textContent).toContain('Sep 28');
  });

  it('shows the progress bar while loading', async () => {
    const fixture = await create();
    // The progress bar should be visible while loading.
    const progress = root(fixture).querySelector('.progress');
    expect(progress).toBeTruthy();
  });

  it('saving new Jira credentials reloads the week', async () => {
    const fixture = await create();
    const weekCache = TestBed.inject(WeekCache);
    const settingsService = TestBed.inject(SettingsService);

    // Track loadWeek calls after the initial load.
    const loadWeekSpy = vi.spyOn(weekCache, 'loadWeek');
    loadWeekSpy.mockClear();

    // Saving new Jira credentials updates the credentials signal,
    // which triggers the effect that reloads the week.
    settingsService.setCredentials({
      email: 'new@example.com',
      apiToken: 'new-token',
      host: credentials.host,
    });
    fixture.detectChanges();

    expect(loadWeekSpy).toHaveBeenCalled();
  });

  it('‹ ‹ › lands on the right week', async () => {
    const fixture = await create();
    const router = TestBed.inject(Router);
    const navigateSpy = vi.spyOn(router, 'navigate');

    // Click previous week.
    const prev = root(fixture).querySelector(
      'button[aria-label="Previous week"]',
    ) as HTMLButtonElement;
    expect(prev).toBeTruthy();
    prev.click();
    fixture.detectChanges();
    expect(navigateSpy).toHaveBeenCalled();
    const prevCall = navigateSpy.mock.calls[navigateSpy.mock.calls.length - 1];
    expect(prevCall[0]).toEqual(['', { queryParams: { week: '2026-09-21' } }]);

    // Click next week (from the original week).
    navigateSpy.mockClear();
    const next = root(fixture).querySelector('button[aria-label="Next week"]') as HTMLButtonElement;
    expect(next).toBeTruthy();
    next.click();
    fixture.detectChanges();
    expect(navigateSpy).toHaveBeenCalled();
    const nextCall = navigateSpy.mock.calls[navigateSpy.mock.calls.length - 1];
    expect(nextCall[0]).toEqual(['', { queryParams: { week: '2026-10-05' } }]);
  });
});
