import {
  exportMappings,
  findMapping,
  forgetMapping,
  importMappings,
  rememberMapping,
} from './meeting-mappings';
import type { MeetingMapping } from '../models/domain';

const NOW = '2026-11-05T09:00:00.000Z';

function mapping(overrides: Partial<MeetingMapping> = {}): MeetingMapping {
  return {
    id: 'm1',
    subject: 'Standup',
    issueKey: 'WEB-142',
    updatedAt: NOW,
    ...overrides,
  };
}

describe('findMapping', () => {
  it('matches by series id first, even when a subject also matches', () => {
    const mappings = [
      mapping({ id: 'one', seriesId: 'S1', subject: 'Standup' }),
      mapping({ id: 'two', subject: 'standup' }),
    ];
    expect(findMapping(mappings, { seriesId: 'S1', subject: 'standup' })?.id).toBe('one');
  });

  it('matches by subject when there is no series id, ignoring case and end spaces', () => {
    const mappings = [mapping({ subject: '  Standup  ' })];
    expect(findMapping(mappings, { subject: 'standup' })?.id).toBe('m1');
    expect(findMapping(mappings, { seriesId: undefined, subject: '  STANDUP' })?.id).toBe('m1');
  });

  it('returns undefined when nothing matches', () => {
    const mappings = [mapping()];
    expect(findMapping(mappings, { subject: 'Deploy' })).toBeUndefined();
  });
});

describe('rememberMapping', () => {
  it('adds a new mapping, deriving its id from its subject', () => {
    const result = rememberMapping([], { subject: 'Deploy', issueKey: 'API-87' }, NOW);
    expect(result).toEqual([
      {
        id: 'subject:deploy',
        seriesId: undefined,
        subject: 'Deploy',
        issueKey: 'API-87',
        updatedAt: NOW,
      },
    ]);
  });

  it('replaces the mapping for the same series id, keeping its id', () => {
    const existing = [mapping({ id: 'one', seriesId: 'S1', issueKey: 'WEB-1' })];
    const result = rememberMapping(
      existing,
      { seriesId: 'S1', subject: 'Standup', issueKey: 'WEB-2' },
      NOW,
    );
    expect(result).toEqual([
      { id: 'one', seriesId: 'S1', subject: 'Standup', issueKey: 'WEB-2', updatedAt: NOW },
    ]);
  });

  it('replaces the mapping for the same subject when there is no series id', () => {
    const existing = [mapping({ subject: 'Standup', issueKey: 'WEB-1' })];
    const result = rememberMapping(existing, { subject: 'standup', issueKey: 'WEB-2' }, NOW);
    expect(result).toEqual([
      { id: 'm1', seriesId: undefined, subject: 'standup', issueKey: 'WEB-2', updatedAt: NOW },
    ]);
  });

  it('leaves the original array untouched', () => {
    const existing = [mapping()];
    rememberMapping(existing, { subject: 'Deploy', issueKey: 'API-87' }, NOW);
    expect(existing).toHaveLength(1);
  });
});

describe('forgetMapping', () => {
  it('removes the mapping with the given id, leaving the others', () => {
    const mappings = [mapping({ id: 'a' }), mapping({ id: 'b' })];
    expect(forgetMapping(mappings, 'a')).toEqual([mapping({ id: 'b' })]);
  });

  it('returns the same mappings when the id is not there', () => {
    const mappings = [mapping()];
    expect(forgetMapping(mappings, 'missing')).toEqual(mappings);
  });
});

describe('exportMappings', () => {
  it('returns the mappings as pretty JSON', () => {
    const mappings = [mapping()];
    expect(exportMappings(mappings)).toBe(JSON.stringify(mappings, null, 2));
  });
});

describe('importMappings', () => {
  it('adds imported mappings that are not already there', () => {
    const imported = exportMappings([
      mapping({ id: 'new', subject: 'Deploy', issueKey: 'API-87' }),
    ]);
    const result = importMappings(imported, []);
    expect(result.added).toHaveLength(1);
    expect(result.replaced).toHaveLength(0);
    expect(result.rejected).toHaveLength(0);
    expect(result.mappings).toEqual([
      mapping({ id: 'new', subject: 'Deploy', issueKey: 'API-87' }),
    ]);
  });

  it('lets the imported values win over the existing ones, keeping the existing id', () => {
    const existing = [mapping({ id: 'one', subject: 'Standup', issueKey: 'WEB-1' })];
    const imported = exportMappings([
      mapping({ id: 'other', subject: 'Standup', issueKey: 'WEB-2' }),
    ]);
    const result = importMappings(imported, existing);
    expect(result.added).toHaveLength(0);
    expect(result.replaced).toHaveLength(1);
    expect(result.mappings).toEqual([
      { id: 'one', seriesId: undefined, subject: 'Standup', issueKey: 'WEB-2', updatedAt: NOW },
    ]);
  });

  it('rejects entries without an issue key', () => {
    const result = importMappings(JSON.stringify([{ id: 'a', subject: 'Deploy' }]), []);
    expect(result.mappings).toEqual([]);
    expect(result.added).toHaveLength(0);
    expect(result.rejected).toHaveLength(1);
    expect(result.rejected[0]).toEqual({ label: 'Deploy', reason: 'needs an issue key' });
  });

  it('rejects entries without an id or a subject', () => {
    const text = JSON.stringify([
      { subject: 'Deploy', issueKey: 'API-87' },
      { id: 'a', issueKey: 'API-87' },
    ]);
    const result = importMappings(text, []);
    expect(result.mappings).toEqual([]);
    expect(result.rejected).toHaveLength(2);
    expect(result.rejected[0].reason).toBe('needs an id');
    expect(result.rejected[1].reason).toBe('needs a title');
  });

  it('keeps the existing mappings when the text is not a list', () => {
    const existing = [mapping()];
    const result = importMappings('not json at all', existing);
    expect(result.mappings).toEqual(existing);
    expect(result.added).toEqual([]);
    expect(result.replaced).toEqual([]);
    expect(result.rejected).toEqual([]);
  });
});
