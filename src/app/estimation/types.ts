export type EvidenceKind =
  | 'commit' // GitHub: a commit you authored on a pull request (author date)
  | 'push' // GitHub: you pushed to a pull request's branch (includes rebases and merges)
  | 'pr-opened' // GitHub: you opened the pull request
  | 'pr-merged' // GitHub: you merged the pull request
  | 'review' // GitHub: you submitted a review (any state); see startedAt
  | 'pr-comment' // GitHub: a comment of yours that isn't part of a review you submitted
  | 'jira-comment' // Jira: a comment you wrote
  | 'jira-transition' // Jira: a status change you made; see transition
  | 'teams-message'; // Teams: a message you sent that names this ticket

export interface Evidence {
  id: string; // unique and stable, e.g. "gh:acme/web#212:commit:<sha>"
  issueKey: string; // never empty: callers map unlinked pull requests first
  at: Date;
  kind: EvidenceKind;
  /** review only: your first comment in that review, if any. */
  startedAt?: Date;
  /** jira-transition only. */
  transition?: {
    toStatusName: string;
    toStatusCategory: 'new' | 'indeterminate' | 'done';
    /** You were the ticket's Tester (the Tester field is you). */
    asTester: boolean;
  };
  label: string; // for the UI, e.g. "Commit · card list skeleton"
  url?: string;
}

export interface TimeBlock {
  start: Date;
  end: Date;
}

export interface EstimateInput {
  /** Monday 00:00 local time of the week being filled. */
  weekStart: Date;
  settings: {
    startTime: string; // "HH:mm", a multiple of 15 minutes
    hoursPerDay: number; // a multiple of 0.25
    lunchMinutes: number; // a multiple of 15
    workDays: number[]; // ISO weekdays, 1 = Monday
    generalIssueKey: string; // may be ''
  };
  /** Evidence from the timeline (see below); evidence outside it is allowed. */
  evidence: Evidence[];
  /** Everything already decided: existing worklogs, leave, meetings, general work, pinned blocks. */
  fixed: TimeBlock[];
  /** Tickets the user unticked in the Ticket work step; their evidence is ignored. */
  excludedIssueKeys: string[];
}

export interface EstimatedBlock {
  issueKey: string;
  start: Date;
  end: Date;
  confidence: 'evidence' | 'estimated' | 'none';
  /** Ids of evidence whose own slot or claimed slots fall inside this block. */
  evidenceIds: string[];
}
