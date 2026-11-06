import { findIssueKeys } from '../services/activity-mapping';
import type {
  PullRequestAction,
  PullRequestActivity,
} from '../services/github-integration.service';
import type { Evidence, EvidenceKind } from './types';

/**
 * Your GitHub activity as evidence on each pull request's first valid ticket. Pull requests with
 * no valid key are returned in `unlinked`: their evidence comes later, through `evidenceForPull`,
 * once they are linked to a ticket or fall back to the general one.
 */
export function evidenceFromGithub(
  pulls: PullRequestActivity[],
  isValidKey: (key: string) => boolean,
): { evidence: Evidence[]; unlinked: PullRequestActivity[] } {
  const evidence: Evidence[] = [];
  const unlinked: PullRequestActivity[] = [];
  for (const pull of pulls) {
    const [issueKey] = findIssueKeys(pull, isValidKey);
    if (issueKey === undefined) {
      unlinked.push(pull);
    } else {
      evidence.push(...evidenceForPull(pull, issueKey));
    }
  }
  return { evidence, unlinked };
}

/** A pull request's actions as evidence on `issueKey`. */
export function evidenceForPull(pull: PullRequestActivity, issueKey: string): Evidence[] {
  const name = `${pull.repo}#${pull.number}`;
  return pull.actions.map((action) => {
    const kind = evidenceKind(action);
    return {
      id: evidenceId(name, action, kind),
      issueKey,
      at: action.at,
      kind,
      ...(action.startedAt === undefined ? {} : { startedAt: action.startedAt }),
      label: label(name, action),
      url: pull.url,
    };
  });
}

function evidenceKind(action: PullRequestAction): EvidenceKind {
  return action.kind === 'comment' ? 'pr-comment' : action.kind;
}

/**
 * `gh:<repo>#<n>:<kind>[:<key>]`, where the key is what the action's own id ends with (a sha,
 * event id, review id or comment id).
 */
function evidenceId(name: string, action: PullRequestAction, kind: EvidenceKind): string {
  const key = action.id.slice(`gh:${name}:${action.kind}`.length);
  return `gh:${name}:${kind}${key}`;
}

function label(name: string, action: PullRequestAction): string {
  switch (action.kind) {
    case 'commit': {
      const summary = (action.message ?? '').split('\n')[0].trim();
      return summary === '' ? 'Commit' : `Commit · ${summary}`;
    }
    case 'push':
      return `Pushed to ${action.branch ?? ''}`;
    case 'pr-opened':
      return `Opened ${name}`;
    case 'pr-merged':
      return `Merged ${name}`;
    case 'review':
      return `${action.state === 'APPROVED' ? 'Approved' : 'Reviewed'} ${name}`;
    case 'comment':
      return `Commented on ${name}`;
  }
}
