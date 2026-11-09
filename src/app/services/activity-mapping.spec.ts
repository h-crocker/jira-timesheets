import { candidateIssueKeys, findIssueKeys, issueKeysIn, plainTitle } from './activity-mapping';
import type { PullRequestActivity } from './github-integration.service';

function pull(overrides: Partial<PullRequestActivity> = {}): PullRequestActivity {
  return {
    repo: 'acme/api',
    number: 41,
    title: 'Add rate limiting',
    body: '',
    branch: 'main-work',
    url: 'https://github.com/acme/api/pull/41',
    actions: [],
    ...overrides,
  };
}

describe('findIssueKeys', () => {
  it('takes the key the title starts with, in any of the usual forms', () => {
    for (const title of [
      'GWP-2070 Add rate limiting',
      'GWP-2070: Add',
      '[GWP-2070] Add',
      'GWP-2070 - Add',
    ]) {
      expect(findIssueKeys(pull({ title, body: 'See GWP-1999' })), title).toEqual(['GWP-2070']);
    }
  });

  it('prefers the title over the description, and links over bare keys in the description', () => {
    expect(findIssueKeys(pull({ title: 'Add limits (GWP-1 GWP-2)', body: 'GWP-3' }))).toEqual([
      'GWP-1',
      'GWP-2',
    ]);
    expect(
      findIssueKeys(
        pull({
          body: 'Follows on from GWP-1999.\nJira: https://example.atlassian.net/browse/GWP-2070',
        }),
      ),
    ).toEqual(['GWP-2070']);
    expect(findIssueKeys(pull({ body: 'Follows on from GWP-1999.' }))).toEqual(['GWP-1999']);
  });

  it('falls back to the branch name, whatever its case', () => {
    expect(findIssueKeys(pull({ branch: 'feature/gwp-2070-rate-limit' }))).toEqual(['GWP-2070']);
    expect(findIssueKeys(pull())).toEqual([]);
  });

  it('skips keys that are not valid and looks further', () => {
    const valid = (key: string) => key.startsWith('GWP-');
    expect(findIssueKeys(pull({ title: 'UTF-8 names', body: 'GWP-7' }), valid)).toEqual(['GWP-7']);
    expect(findIssueKeys(pull({ title: 'UTF-8 for GWP-1' }), valid)).toEqual(['GWP-1']);
  });

  it('lists every key mentioned anywhere as a candidate', () => {
    expect(
      candidateIssueKeys(
        pull({ title: 'GWP-1 Add', body: 'See GWP-2 and /browse/GWP-3', branch: 'gwp-4' }),
      ),
    ).toEqual(['GWP-1', 'GWP-3', 'GWP-2', 'GWP-4']);
  });

  it('does not read a key out of a longer word', () => {
    expect(findIssueKeys(pull({ title: 'GWP-2070abc tidy' }))).toEqual([]);
  });
});

describe('issueKeysIn', () => {
  it('finds every key in plain text once, in order', () => {
    expect(issueKeysIn('WEB-142 then API-87, and WEB-142 again')).toEqual(['WEB-142', 'API-87']);
    expect(issueKeysIn('no keys, not even web-1 or X-1')).toEqual([]);
  });
});

describe('plainTitle', () => {
  it('drops the leading key', () => {
    expect(plainTitle('GWP-2070: Add rate limiting')).toBe('Add rate limiting');
    expect(plainTitle('[GWP-2070] Add')).toBe('Add');
    expect(plainTitle('GWP-2070')).toBe('GWP-2070');
    expect(plainTitle('Tidy CI')).toBe('Tidy CI');
  });
});
