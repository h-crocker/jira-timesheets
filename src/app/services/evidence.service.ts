import { Injectable, type Signal, type WritableSignal, inject, signal } from '@angular/core';
import { CONTEXT_DAYS } from '../estimation/constants';
import { evidenceFromGithub } from '../estimation/evidence-from-github';
import type { Evidence } from '../estimation/types';
import type {
  CalendarEventInfo,
  InProgressIssue,
  JiraWorklog,
  SentMessage,
} from '../models/domain';
import { candidateIssueKeys } from './activity-mapping';
import { GithubIntegrationService, type PullRequestActivity } from './github-integration.service';
import { GraphService } from './graph.service';
import { JiraIntegrationService } from './jira-integration.service';
import { MicrosoftAuthService } from './microsoft-auth.service';
import { addDays, weekKey } from './schedule-time';
import { SettingsService } from './settings.service';

/** The places evidence comes from, as the wizard's loading checklist names them. */
export type EvidenceSource = 'jira' | 'github' | 'outlook' | 'teams';

export const EVIDENCE_SOURCES: readonly EvidenceSource[] = ['jira', 'github', 'outlook', 'teams'];

export type SourceStatus =
  | { state: 'not-connected' }
  | { state: 'loading' }
  | { state: 'done' }
  | { state: 'error'; message: string };

/** Everything the wizard reads about one week, as far as it has arrived. */
export interface WeekEvidence {
  /** The week's worklogs in Jira; null until they have arrived. */
  worklogs: JiraWorklog[] | null;
  /** Summaries of the tickets the week's worklogs are on, by key. */
  summaries: ReadonlyMap<string, string>;
  jiraEvidence: Evidence[];
  inProgress: InProgressIssue[];
  githubEvidence: Evidence[];
  /** Pull requests that name no ticket Jira knows. */
  unlinkedPulls: PullRequestActivity[];
  /** The titles of every pull request read, by "owner/repo#123", for worklog comments (D24). */
  pullTitles: ReadonlyMap<string, string>;
  /** Outlook events in the week. */
  events: CalendarEventInfo[];
  /** Teams messages you sent over the timeline. */
  messages: SentMessage[];
  /** The keys named in those messages that Jira knows: the messages that name a ticket. */
  messageKeys: ReadonlySet<string>;
  status: Record<EvidenceSource, SourceStatus>;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Unexpected error';
}

function emptyEvidence(): WeekEvidence {
  const loading: SourceStatus = { state: 'loading' };
  return {
    worklogs: null,
    summaries: new Map(),
    jiraEvidence: [],
    inProgress: [],
    githubEvidence: [],
    unlinkedPulls: [],
    pullTitles: new Map(),
    events: [],
    messages: [],
    messageKeys: new Set(),
    status: { jira: loading, github: loading, outlook: loading, teams: loading },
  };
}

/**
 * Loads what the wizard needs for a week, every source in parallel, each with its own status,
 * and keeps it in memory per week for the session.
 */
@Injectable({ providedIn: 'root' })
export class EvidenceService {
  private readonly jira = inject(JiraIntegrationService);
  private readonly github = inject(GithubIntegrationService);
  private readonly graph = inject(GraphService);
  private readonly microsoftAuth = inject(MicrosoftAuthService);
  private readonly settingsService = inject(SettingsService);

  private readonly weeks = new Map<string, WritableSignal<WeekEvidence>>();
  /** The latest load of each week's source, so an older load finishing late is ignored. */
  private readonly runs = new Map<string, number>();

  /** The week's evidence, loading it the first time it is asked for. */
  week(weekStart: Date): Signal<WeekEvidence> {
    const key = weekKey(weekStart);
    let state = this.weeks.get(key);
    if (state === undefined) {
      state = signal(emptyEvidence());
      this.weeks.set(key, state);
      void this.loadAll(weekStart);
    }
    return state.asReadonly();
  }

  /**
   * Reads everything for the week again. `worklogTickets` are read for worklogs even if Jira's
   * search doesn't list them yet, as it may not just after a save.
   */
  reload(weekStart: Date, worklogTickets: string[] = []): Promise<void> {
    this.week(weekStart);
    return this.loadAll(weekStart, worklogTickets);
  }

  /** Reads one source for the week again. */
  retry(weekStart: Date, source: EvidenceSource): Promise<void> {
    this.week(weekStart);
    switch (source) {
      case 'jira':
        return this.loadJira(weekStart);
      case 'github':
        return this.loadGithub(weekStart);
      case 'outlook':
        return this.loadOutlook(weekStart);
      case 'teams':
        return this.loadTeams(weekStart);
    }
  }

  private async loadAll(weekStart: Date, worklogTickets: string[] = []): Promise<void> {
    await Promise.all([
      this.loadJira(weekStart, worklogTickets),
      this.loadGithub(weekStart),
      this.loadOutlook(weekStart),
      this.loadTeams(weekStart),
    ]);
  }

  private async loadJira(weekStart: Date, worklogTickets: string[] = []): Promise<void> {
    if (this.settingsService.credentials() === null) {
      this.update(weekStart, { worklogs: [] }, 'jira', { state: 'not-connected' });
      return;
    }
    await this.run(weekStart, 'jira', async (current) => {
      const { from, to } = timeline(weekStart);
      const worklogsRead = this.jira
        .fetchMyWorklogs(weekStart, addDays(weekStart, 7), worklogTickets)
        .then(async (worklogs) => {
          // The preview shows the week's worklogs as soon as they arrive.
          if (current()) this.update(weekStart, { worklogs });
          const keys = [...new Set(worklogs.map((worklog) => worklog.issueKey))];
          const summaries =
            keys.length === 0 ? new Map() : await this.jira.fetchIssueSummaries(keys);
          if (current()) this.update(weekStart, { summaries });
        });
      const [jiraEvidence, inProgress] = await Promise.all([
        this.jira.fetchJiraEvidence(from, to),
        this.jira.fetchInProgressAssigned(),
        worklogsRead,
      ]);
      return { jiraEvidence, inProgress };
    });
  }

  private async loadGithub(weekStart: Date): Promise<void> {
    if (this.settingsService.githubCredentials() === null) {
      this.update(weekStart, {}, 'github', { state: 'not-connected' });
      return;
    }
    await this.run(weekStart, 'github', async () => {
      const { from, to } = timeline(weekStart);
      const pulls = await this.github.fetchMyPullRequestActivity(from, to);
      const valid = await this.knownKeys(pulls.flatMap((pull) => candidateIssueKeys(pull)));
      const { evidence, unlinked } = evidenceFromGithub(pulls, (key) => valid.has(key));
      const pullTitles = new Map(pulls.map((pull) => [`${pull.repo}#${pull.number}`, pull.title]));
      return { githubEvidence: evidence, unlinkedPulls: unlinked, pullTitles };
    });
  }

  private async loadOutlook(weekStart: Date): Promise<void> {
    if (!(await this.microsoftConnected(weekStart, 'outlook'))) return;
    await this.run(weekStart, 'outlook', async () => ({
      events: await this.graph.fetchEvents(weekStart, addDays(weekStart, 7)),
    }));
  }

  private async loadTeams(weekStart: Date): Promise<void> {
    if (!(await this.microsoftConnected(weekStart, 'teams'))) return;
    await this.run(weekStart, 'teams', async () => {
      const { from, to } = timeline(weekStart);
      const messages = await this.graph.fetchSentMessages(from, to);
      // Checked here, as GitHub's are, so step 3 shows its bursts once, not before and after.
      const messageKeys = await this.knownKeys([
        ...new Set(messages.flatMap((message) => message.issueKeys)),
      ]);
      return { messages, messageKeys };
    });
  }

  /** Whether you are signed in to Microsoft; if not, marks the source as not connected. */
  private async microsoftConnected(weekStart: Date, source: EvidenceSource): Promise<boolean> {
    try {
      const account = this.microsoftAuth.account() ?? (await this.microsoftAuth.restore());
      if (account !== null) return true;
      this.update(weekStart, {}, source, { state: 'not-connected' });
    } catch (error) {
      this.update(weekStart, {}, source, { state: 'error', message: errorMessage(error) });
    }
    return false;
  }

  /** The keys Jira knows, of those asked about. Without Jira, none. */
  private async knownKeys(keys: string[]): Promise<Set<string>> {
    if (keys.length === 0 || this.settingsService.credentials() === null) return new Set();
    return new Set((await this.jira.fetchIssueSummaries(keys)).keys());
  }

  /**
   * Loads one source: marks it loading, then done with what `read` found, or failed. `current`
   * tells `read` whether it is still the latest load of that source.
   */
  private async run(
    weekStart: Date,
    source: EvidenceSource,
    read: (current: () => boolean) => Promise<Partial<WeekEvidence>>,
  ): Promise<void> {
    const runKey = `${weekKey(weekStart)}:${source}`;
    const id = (this.runs.get(runKey) ?? 0) + 1;
    this.runs.set(runKey, id);
    const current = () => this.runs.get(runKey) === id;
    this.update(weekStart, {}, source, { state: 'loading' });
    try {
      const found = await read(current);
      if (current()) this.update(weekStart, found, source, { state: 'done' });
    } catch (error) {
      if (current()) {
        this.update(weekStart, {}, source, { state: 'error', message: errorMessage(error) });
      }
    }
  }

  private update(
    weekStart: Date,
    changes: Partial<WeekEvidence>,
    source?: EvidenceSource,
    status?: SourceStatus,
  ): void {
    const state = this.weeks.get(weekKey(weekStart));
    state?.update((evidence) => ({
      ...evidence,
      ...changes,
      status:
        source === undefined || status === undefined
          ? evidence.status
          : { ...evidence.status, [source]: status },
    }));
  }
}

/** The estimate's timeline: the week and a week either side. */
function timeline(weekStart: Date): { from: Date; to: Date } {
  return { from: addDays(weekStart, -CONTEXT_DAYS), to: addDays(weekStart, 7 + CONTEXT_DAYS) };
}
