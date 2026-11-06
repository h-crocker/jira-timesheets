import type { PullRequestActivity } from '../services/github-integration.service';
import { evidenceForPull, evidenceFromGithub } from './evidence-from-github';

const VALID = new Set(['WEB-142', 'API-87', 'MOB-31']);
const isValidKey = (key: string) => VALID.has(key);

function at(hours: number, minutes = 0): Date {
  return new Date(2026, 5, 10, hours, minutes);
}

function pull(overrides: Partial<PullRequestActivity>): PullRequestActivity {
  return {
    repo: 'acme/web',
    number: 212,
    title: 'WEB-142 Saved cards',
    body: '',
    branch: 'web-142-saved-cards',
    url: 'https://github.com/acme/web/pull/212',
    actions: [],
    ...overrides,
  };
}

describe('evidenceFromGithub', () => {
  it('turns every kind of action into evidence on the first key, with labels and ids', () => {
    const web = pull({
      title: 'WEB-142 Saved cards (see API-87)',
      actions: [
        {
          id: 'gh:acme/web#212:commit:abc123',
          kind: 'commit',
          at: at(10, 40),
          message: 'Card list skeleton\n\nWith empty state.',
        },
        {
          id: 'gh:acme/web#212:push:9001',
          kind: 'push',
          at: at(12, 20),
          branch: 'web-142-saved-cards',
          eventId: '9001',
        },
        { id: 'gh:acme/web#212:pr-opened', kind: 'pr-opened', at: at(11, 30) },
        { id: 'gh:acme/web#212:pr-merged', kind: 'pr-merged', at: at(16) },
        {
          id: 'gh:acme/web#212:review:77',
          kind: 'review',
          at: at(14),
          startedAt: at(13, 20),
          state: 'COMMENTED',
        },
        { id: 'gh:acme/web#212:comment:55', kind: 'comment', at: at(15) },
      ],
    });
    const { evidence, unlinked } = evidenceFromGithub([web], isValidKey);
    expect(unlinked).toEqual([]);
    const url = 'https://github.com/acme/web/pull/212';
    expect(evidence).toEqual([
      {
        id: 'gh:acme/web#212:commit:abc123',
        issueKey: 'WEB-142',
        at: at(10, 40),
        kind: 'commit',
        label: 'Commit · Card list skeleton',
        url,
      },
      {
        id: 'gh:acme/web#212:push:9001',
        issueKey: 'WEB-142',
        at: at(12, 20),
        kind: 'push',
        label: 'Pushed to web-142-saved-cards',
        url,
      },
      {
        id: 'gh:acme/web#212:pr-opened',
        issueKey: 'WEB-142',
        at: at(11, 30),
        kind: 'pr-opened',
        label: 'Opened acme/web#212',
        url,
      },
      {
        id: 'gh:acme/web#212:pr-merged',
        issueKey: 'WEB-142',
        at: at(16),
        kind: 'pr-merged',
        label: 'Merged acme/web#212',
        url,
      },
      {
        id: 'gh:acme/web#212:review:77',
        issueKey: 'WEB-142',
        at: at(14),
        kind: 'review',
        startedAt: at(13, 20),
        label: 'Reviewed acme/web#212',
        url,
      },
      {
        id: 'gh:acme/web#212:pr-comment:55',
        issueKey: 'WEB-142',
        at: at(15),
        kind: 'pr-comment',
        label: 'Commented on acme/web#212',
        url,
      },
    ]);
  });

  it('labels an approval as approved, and a review with no comments has no startedAt', () => {
    const api = pull({
      repo: 'acme/api',
      number: 88,
      title: 'API-87 Rate limits',
      url: 'https://github.com/acme/api/pull/88',
      actions: [{ id: 'gh:acme/api#88:review:5', kind: 'review', at: at(9), state: 'APPROVED' }],
    });
    const [review] = evidenceFromGithub([api], isValidKey).evidence;
    expect(review.label).toBe('Approved acme/api#88');
    expect(review).not.toHaveProperty('startedAt');
  });

  it('maps pull requests in two repositories to tickets in two projects', () => {
    const web = pull({
      actions: [{ id: 'gh:acme/web#212:pr-opened', kind: 'pr-opened', at: at(9) }],
    });
    const mobile = pull({
      repo: 'globex/mobile',
      number: 9,
      title: 'Offline mode',
      branch: 'feature/mob-31-offline',
      url: 'https://github.com/globex/mobile/pull/9',
      actions: [{ id: 'gh:globex/mobile#9:pr-merged', kind: 'pr-merged', at: at(10) }],
    });
    const { evidence } = evidenceFromGithub([web, mobile], isValidKey);
    expect(evidence.map((item) => `${item.id} → ${item.issueKey}`)).toEqual([
      'gh:acme/web#212:pr-opened → WEB-142',
      'gh:globex/mobile#9:pr-merged → MOB-31',
    ]);
  });

  it('puts a pull request without a valid key in unlinked, with no evidence yet', () => {
    const noKey = pull({
      title: 'Tidy CI config',
      branch: 'chore/ci-tidy',
      actions: [{ id: 'gh:acme/web#212:pr-opened', kind: 'pr-opened', at: at(9) }],
    });
    const unknownKey = pull({
      number: 213,
      title: 'GEN-999 Not a ticket Jira knows',
      branch: 'gen-999',
      actions: [{ id: 'gh:acme/web#213:pr-opened', kind: 'pr-opened', at: at(9) }],
    });
    const result = evidenceFromGithub([noKey, unknownKey], isValidKey);
    expect(result.evidence).toEqual([]);
    expect(result.unlinked).toEqual([noKey, unknownKey]);
  });

  it('labels a commit with no message as a plain commit', () => {
    const web = pull({
      actions: [{ id: 'gh:acme/web#212:commit:def', kind: 'commit', at: at(9) }],
    });
    expect(evidenceFromGithub([web], isValidKey).evidence[0].label).toBe('Commit');
  });
});

describe('evidenceForPull', () => {
  it("builds a pull request's evidence on the ticket it is given", () => {
    const noKey = pull({
      title: 'Tidy CI config',
      actions: [
        { id: 'gh:acme/web#212:comment:3', kind: 'comment', at: at(9) },
        { id: 'gh:acme/web#212:pr-opened', kind: 'pr-opened', at: at(10) },
      ],
    });
    expect(
      evidenceForPull(noKey, 'GEN-1').map((item) => `${item.id} ${item.issueKey} ${item.kind}`),
    ).toEqual([
      'gh:acme/web#212:pr-comment:3 GEN-1 pr-comment',
      'gh:acme/web#212:pr-opened GEN-1 pr-opened',
    ]);
  });
});
