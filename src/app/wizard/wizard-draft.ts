/** How a working day is spent in step 1. */
export type TimeOffChoice = 'working' | 'morning' | 'afternoon' | 'day';

export type LeaveComment = 'Annual leave' | 'Sick leave' | 'Other leave';

export const LEAVE_COMMENTS: readonly LeaveComment[] = [
  'Annual leave',
  'Sick leave',
  'Other leave',
];

export type WizardStep = 1 | 2 | 3 | 4 | 5;

export interface WizardDraft {
  version: 1;
  weekKey: string; // Monday, yyyy-mm-dd
  step: WizardStep;
  visited: number[];
  timeOff: Record<string, TimeOffChoice>; // by yyyy-mm-dd
  leaveComment: LeaveComment;
  meetings: Record<string, { attended: boolean; issueKey: string; remember: boolean }>; // by event id
  bursts: Record<string, { include: boolean; issueKey: string }>; // by burst id
  otherWork: {
    id: string;
    kind: 'Training' | 'Support' | 'Admin' | 'Other';
    issueKey: string;
    start: string;
    end: string;
    description: string;
  }[]; // ISO times
  excludedIssueKeys: string[];
  prLinks: Record<string, string>; // "owner/repo#123" → issue key
  pinned: {
    id: string;
    issueKey: string;
    start: string;
    end: string;
    kind: 'ticket' | 'review' | 'general';
    comment: string;
  }[];
  cleared: { start: string; end: string }[]; // time you emptied; never saved, never estimated
  overrides: Record<string, { start: string; end: string } | 'deleted'>; // leave/meeting/general item ids
  existingEdits: Record<string, { start: string; end: string } | 'deleted'>; // by worklog id
  unticked: string[]; // change ids unticked in step 5
  /** Worklogs this draft has created, as `createPrint`s, so saving again can't repeat them. */
  saved: string[];
}

const STORAGE_PREFIX = 'jira-timesheets:wizard:';

export function draftStorageKey(weekKey: string): string {
  return `${STORAGE_PREFIX}${weekKey}`;
}

/** A draft with nothing answered yet, on step 1. */
export function freshDraft(weekKey: string): WizardDraft {
  return {
    version: 1,
    weekKey,
    step: 1,
    visited: [1],
    timeOff: {},
    leaveComment: 'Annual leave',
    meetings: {},
    bursts: {},
    otherWork: [],
    excludedIssueKeys: [],
    prLinks: {},
    pinned: [],
    cleared: [],
    overrides: {},
    existingEdits: {},
    unticked: [],
    saved: [],
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Whether a parsed value has the draft's shape for this week. Only the top level is checked:
 * a draft is only ever written by `saveDraft`, so a wrong shape means another version or damage.
 */
function isDraft(value: unknown, weekKey: string): value is WizardDraft {
  if (!isRecord(value)) return false;
  const records = ['timeOff', 'meetings', 'bursts', 'prLinks', 'overrides', 'existingEdits'];
  const arrays = ['visited', 'otherWork', 'excludedIssueKeys', 'pinned', 'cleared', 'unticked'];
  return (
    value['version'] === 1 &&
    value['weekKey'] === weekKey &&
    [1, 2, 3, 4, 5].includes(value['step'] as number) &&
    LEAVE_COMMENTS.includes(value['leaveComment'] as LeaveComment) &&
    records.every((name) => isRecord(value[name])) &&
    arrays.every((name) => Array.isArray(value[name])) &&
    (value['saved'] === undefined || Array.isArray(value['saved']))
  );
}

/** The saved draft for the week; a fresh one when it is missing, corrupt or another version. */
export function loadDraft(weekKey: string): WizardDraft {
  return storedDraft(weekKey) ?? freshDraft(weekKey);
}

/** The saved draft for the week, or null when there is none (or none this version can read). */
export function storedDraft(weekKey: string): WizardDraft | null {
  try {
    const raw = localStorage.getItem(draftStorageKey(weekKey));
    if (raw === null) return null;
    const parsed: unknown = JSON.parse(raw);
    // Drafts stored before anything recorded what was saved have no `saved` list.
    return isDraft(parsed, weekKey) ? { ...parsed, saved: parsed.saved ?? [] } : null;
  } catch {
    return null;
  }
}

export function saveDraft(draft: WizardDraft): void {
  localStorage.setItem(draftStorageKey(draft.weekKey), JSON.stringify(draft));
}

export function clearDraft(weekKey: string): void {
  localStorage.removeItem(draftStorageKey(weekKey));
}
