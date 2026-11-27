import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { HomePage } from './home-page';
import type { JiraCredentials, JiraWorklog } from '../../models/domain';
import { JiraIntegrationService } from '../../services/jira-integration.service';
import { weekKey } from '../../services/schedule-time';
import { SettingsService } from '../../services/settings.service';

// jsdom has no <dialog> methods.
if (typeof HTMLDialogElement.prototype.showModal !== 'function') {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
}
if (typeof HTMLDialogElement.prototype.close !== 'function') {
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
}

@Component({ template: '' })
class Elsewhere {}

const CREDENTIALS: JiraCredentials = {
  host: 'https://example.atlassian.net',
  email: 'dev@example.com',
  apiToken: 'test-token',
};

const SUMMARIES: Record<string, string> = {
  'WEB-142': 'Checkout address validation',
  'API-87': 'Rate limiting',
};

function worklog(id: string, issueKey: string, started: Date, minutes: number): JiraWorklog {
  return {
    id,
    issueKey,
    started,
    timeSpentSeconds: minutes * 60,
    comment: `Worked on ${issueKey}`,
    generated: false,
  };
}

interface PendingFetch {
  week: string;
  resolve(worklogs: JiraWorklog[]): void;
  reject(error: unknown): void;
}

/** A Jira service whose worklog reads stay open until the test answers them. */
class StubJira {
  readonly fetches: PendingFetch[] = [];
  readonly fetchMyWorklogs = vi.fn(
    (from: Date) =>
      new Promise<JiraWorklog[]>((resolve, reject) => {
        this.fetches.push({ week: weekKey(from), resolve, reject });
      }),
  );
  readonly fetchIssueSummaries = vi.fn(
    async (keys: string[]) => new Map(keys.map((key) => [key, SUMMARIES[key] ?? key])),
  );
  readonly getCurrentUserTimeZone = vi.fn(
    async () => Intl.DateTimeFormat().resolvedOptions().timeZone,
  );

  last(): PendingFetch {
    const pending = this.fetches.at(-1);
    if (pending === undefined) {
      throw new Error('no worklog read was made');
    }
    return pending;
  }
}

const MONDAY_WORKLOGS = [worklog('1', 'WEB-142', new Date(2026, 8, 28, 9, 0), 90)];

describe('HomePage', () => {
  let jira: StubJira;

  beforeEach(() => {
    localStorage.clear();
    jira = new StubJira();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: '', component: HomePage },
          { path: 'schedule', component: Elsewhere },
        ]),
        { provide: JiraIntegrationService, useValue: jira },
      ],
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  async function open(url: string, credentials: JiraCredentials | null = CREDENTIALS) {
    const settings = TestBed.inject(SettingsService);
    if (credentials === null) {
      settings.clearCredentials();
    } else {
      settings.setCredentials(credentials);
    }
    const harness = await RouterTestingHarness.create(url);
    return harness;
  }

  async function settle(harness: RouterTestingHarness): Promise<void> {
    for (let i = 0; i < 3; i++) {
      await harness.fixture.whenStable();
      await new Promise((resolve) => setTimeout(resolve));
      harness.fixture.detectChanges();
    }
  }

  const page = (harness: RouterTestingHarness) => harness.routeNativeElement as HTMLElement;
  const label = (harness: RouterTestingHarness) =>
    page(harness).querySelector('.week-label')?.textContent?.trim();
  const items = (harness: RouterTestingHarness) =>
    Array.from(page(harness).querySelectorAll<HTMLElement>('[data-testid="cal-event"]'));

  it('renders the worklogs in the calendar as "KEY Summary"', async () => {
    const harness = await open('/?week=2026-09-28');
    jira.last().resolve(MONDAY_WORKLOGS);
    await settle(harness);

    expect(jira.last().week).toBe('2026-09-28');
    expect(items(harness)).toHaveLength(1);
    expect(items(harness)[0].getAttribute('aria-label')).toContain(
      'WEB-142 Checkout address validation',
    );
  });

  it('opens the Schedule page for the week on show', async () => {
    const harness = await open('/?week=2026-11-02');
    const button = page(harness).querySelector<HTMLButtonElement>(
      '.header-actions [aria-label="Schedule"]',
    )!;
    expect(button.querySelector('.header-label')?.textContent).toBe('Schedule');
    button.click();
    await settle(harness);
    expect(TestBed.inject(Router).url).toBe('/schedule?week=2026-11-02');
  });

  it('shows the week label day first, with the year', async () => {
    const harness = await open('/?week=2026-11-02');
    expect(label(harness)).toBe('2 – 6 Nov 2026');
  });

  it('‹ ‹ › lands on the right week', async () => {
    const harness = await open('/?week=2026-09-28');
    const button = (name: string) =>
      page(harness).querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`)!;

    // Clicked without waiting for the navigations in between.
    // Clicked without waiting for the navigations in between; the page renders between clicks
    // as a browser would.
    button('Previous week').click();
    harness.fixture.detectChanges();
    button('Previous week').click();
    harness.fixture.detectChanges();
    button('Next week').click();
    await settle(harness);

    expect(TestBed.inject(Router).url).toBe('/?week=2026-09-21');
    expect(label(harness)).toBe('21 – 25 Sep 2026');
    expect(jira.last().week).toBe('2026-09-21');
  });

  it('a cached week renders before its refresh resolves', async () => {
    const harness = await open('/?week=2026-09-28');
    jira.last().resolve(MONDAY_WORKLOGS);
    await settle(harness);

    await harness.navigateByUrl('/?week=2026-10-05');
    jira.last().resolve([]);
    await settle(harness);
    expect(items(harness)).toHaveLength(0);

    // Back to the first week: its refresh is held open.
    await harness.navigateByUrl('/?week=2026-09-28');
    await settle(harness);
    const refresh = jira.last();
    expect(refresh.week).toBe('2026-09-28');
    expect(items(harness)).toHaveLength(1);
    expect(page(harness).querySelector('.progress.indeterminate')).toBeNull();

    // The refresh replaces the cached worklogs when it arrives.
    refresh.resolve([...MONDAY_WORKLOGS, worklog('2', 'API-87', new Date(2026, 8, 29, 13, 0), 60)]);
    await settle(harness);
    expect(items(harness)).toHaveLength(2);
  });

  it('shows the progress bar in the header while a week loads', async () => {
    const harness = await open('/?week=2026-09-28');
    await settle(harness);
    expect(page(harness).querySelector('.app-header .progress')).not.toBeNull();

    jira.last().resolve(MONDAY_WORKLOGS);
    await settle(harness);
    expect(page(harness).querySelector('.progress.indeterminate')).toBeNull();
  });

  it("measures the week summary against the week's hours", async () => {
    const harness = await open('/?week=2026-09-28');
    jira.last().resolve(MONDAY_WORKLOGS);
    await settle(harness);
    const summary = page(harness).querySelector('app-week-summary')!;
    expect(summary.textContent).toContain('1h 30m of 37h 30m logged');
    expect(summary.textContent).toContain('Mon 6h to go');
  });

  it('shows an error banner with Retry above the calendar, inside the page', async () => {
    const harness = await open('/?week=2026-09-28');
    jira.last().reject(new Error('Jira is down'));
    await settle(harness);

    const banner = page(harness).querySelector('main.page > .banner-error');
    expect(banner).not.toBeNull();
    expect(banner!.textContent).toContain('Jira is down');
    const calendarCard = page(harness).querySelector('main.page > .cal-card')!;
    expect(
      banner!.compareDocumentPosition(calendarCard) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    const before = jira.fetchMyWorklogs.mock.calls.length;
    banner!.querySelector<HTMLButtonElement>('button')!.click();
    await settle(harness);
    expect(jira.fetchMyWorklogs.mock.calls.length).toBe(before + 1);
  });

  it('opens the details of a clicked worklog', async () => {
    const harness = await open('/?week=2026-09-28');
    jira.last().resolve(MONDAY_WORKLOGS);
    await settle(harness);

    items(harness)[0].click();
    await settle(harness);

    const dialog = page(harness).querySelector('dialog.dialog-sm')!;
    expect(dialog.querySelector('h2')!.textContent).toContain('WEB-142');
    const body = dialog.querySelector('.dialog-body')!;
    expect(body.textContent).toContain('Checkout address validation');
    expect(body.textContent).toContain('Mon 28 Sep, 09:00–10:30');
    expect(body.textContent).toContain('1h 30m');
    expect(body.textContent).toContain('Worked on WEB-142');
    const link = dialog.querySelector<HTMLAnchorElement>('.dialog-footer a')!;
    expect(link.textContent).toContain('Open in Jira');
    expect(link.getAttribute('href')).toBe('https://example.atlassian.net/browse/WEB-142');
  });

  it('shows the empty state, and reads nothing, without credentials', async () => {
    const harness = await open('/', null);
    await settle(harness);
    expect(page(harness).querySelector('.empty-state')!.textContent).toContain(
      'Connect to Jira to see your week',
    );
    expect(page(harness).querySelector('.app-header')).not.toBeNull();
    expect(jira.fetchMyWorklogs).not.toHaveBeenCalled();
  });

  it('reloads the week when new Jira credentials are saved', async () => {
    const harness = await open('/?week=2026-09-28');
    jira.last().resolve(MONDAY_WORKLOGS);
    await settle(harness);
    const before = jira.fetchMyWorklogs.mock.calls.length;

    TestBed.inject(SettingsService).setCredentials({ ...CREDENTIALS, apiToken: 'new-token' });
    await settle(harness);
    expect(jira.fetchMyWorklogs.mock.calls.length).toBe(before + 1);
  });

  it('moves "today" on as time passes, and stops when the page goes', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
    vi.setSystemTime(new Date(2026, 10, 6, 23, 59, 30));
    const harness = await open('/');
    const home = harness.routeDebugElement!.componentInstance as HomePage;
    expect(home.today().getDate()).toBe(6);

    vi.advanceTimersByTime(60_000);
    expect(home.today().getDate()).toBe(7);

    harness.fixture.destroy();
    expect(vi.getTimerCount()).toBe(0);
  });
});
