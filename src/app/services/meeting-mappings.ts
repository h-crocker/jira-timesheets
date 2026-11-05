import type { MeetingMapping } from '../models/domain';

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** The identity of a mapping: its series id, else its title (case-insensitive, trimmed). */
function identity(mapping: { seriesId?: string; subject: string }): string {
  if (mapping.seriesId !== undefined && mapping.seriesId !== '') {
    return `series:${mapping.seriesId}`;
  }
  return `subject:${mapping.subject.trim().toLowerCase()}`;
}

/** Find a remembered mapping: by its series id first, else by its title. */
export function findMapping(
  mappings: MeetingMapping[],
  query: { seriesId?: string; subject: string },
): MeetingMapping | undefined {
  const seriesId =
    query.seriesId !== undefined && query.seriesId !== '' ? query.seriesId : undefined;
  if (seriesId !== undefined) {
    const bySeries = mappings.find((mapping) => mapping.seriesId === seriesId);
    if (bySeries !== undefined) {
      return bySeries;
    }
  }
  const subject = query.subject.trim().toLowerCase();
  return mappings.find((mapping) => mapping.subject.trim().toLowerCase() === subject);
}

/**
 * Add a mapping, or replace the one remembered for the same series (or the same title when there
 * is no series). Returns a new array, leaving `mappings` untouched.
 */
export function rememberMapping(
  mappings: MeetingMapping[],
  entry: { seriesId?: string; subject: string; issueKey: string },
  now: string,
): MeetingMapping[] {
  const seriesId =
    entry.seriesId !== undefined && entry.seriesId !== '' ? entry.seriesId : undefined;
  const existing = findMapping(mappings, { seriesId, subject: entry.subject });
  const updated: MeetingMapping = {
    id: existing?.id ?? identity({ seriesId, subject: entry.subject }),
    seriesId,
    subject: entry.subject,
    issueKey: entry.issueKey,
    updatedAt: now,
  };
  if (existing === undefined) {
    return [...mappings, updated];
  }
  return mappings.map((mapping) => (mapping.id === existing.id ? updated : mapping));
}

/** Remove the mapping with the given id. Returns a new array, leaving `mappings` untouched. */
export function forgetMapping(mappings: MeetingMapping[], id: string): MeetingMapping[] {
  return mappings.filter((mapping) => mapping.id !== id);
}

/** The mappings as pretty JSON, for saving to a file. */
export function exportMappings(mappings: MeetingMapping[]): string {
  return JSON.stringify(mappings, null, 2);
}

/** A rejected import entry, with enough of it to show which one failed and why. */
export interface RejectedMapping {
  label: string;
  reason: string;
}

/** The result of an import: the merged mappings and what was added, replaced or rejected. */
export interface ImportResult {
  mappings: MeetingMapping[];
  added: MeetingMapping[];
  replaced: MeetingMapping[];
  rejected: RejectedMapping[];
}

interface ParsedEntry {
  mapping?: MeetingMapping;
  rejected?: RejectedMapping;
}

/**
 * Import mappings from exported JSON and merge them into `existing`. Where an imported mapping
 * matches an existing one by series or title, the imported values win.
 */
export function importMappings(text: string, existing: MeetingMapping[]): ImportResult {
  const added: MeetingMapping[] = [];
  const replaced: MeetingMapping[] = [];
  const rejected: RejectedMapping[] = [];
  const result: MeetingMapping[] = [...existing];

  for (const entry of parseImported(text)) {
    if (entry.mapping === undefined) {
      rejected.push(entry.rejected as RejectedMapping);
      continue;
    }
    const imported = entry.mapping;
    const match = result.find((mapping) => identity(mapping) === identity(imported));
    if (match === undefined) {
      result.push(imported);
      added.push(imported);
    } else {
      // Keep the existing id so the mapping stays the same record, with the imported values.
      const updated = { ...imported, id: match.id };
      result[result.indexOf(match)] = updated;
      replaced.push(updated);
    }
  }

  return { mappings: result, added, replaced, rejected };
}

function parseImported(text: string): ParsedEntry[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) {
    return [];
  }
  return parsed.map((raw, index) => parseEntry(raw, index));
}

function parseEntry(raw: unknown, index: number): ParsedEntry {
  if (!isRecord(raw)) {
    return { rejected: { label: `entry ${index + 1}`, reason: 'not an object' } };
  }
  const subject =
    typeof raw['subject'] === 'string' && raw['subject'].trim() !== '' ? raw['subject'] : undefined;
  const label = subject ?? `entry ${index + 1}`;
  const id = typeof raw['id'] === 'string' && raw['id'].trim() !== '' ? raw['id'] : undefined;
  const issueKey =
    typeof raw['issueKey'] === 'string' && raw['issueKey'].trim() !== ''
      ? raw['issueKey']
      : undefined;
  if (id === undefined) {
    return { rejected: { label, reason: 'needs an id' } };
  }
  if (subject === undefined) {
    return { rejected: { label, reason: 'needs a title' } };
  }
  if (issueKey === undefined) {
    return { rejected: { label: subject, reason: 'needs an issue key' } };
  }
  const seriesId =
    typeof raw['seriesId'] === 'string' && raw['seriesId'].trim() !== ''
      ? raw['seriesId']
      : undefined;
  const updatedAt = typeof raw['updatedAt'] === 'string' ? raw['updatedAt'] : '';
  return { mapping: { id, seriesId, subject, issueKey, updatedAt } };
}
