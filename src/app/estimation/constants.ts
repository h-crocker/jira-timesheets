export const SLOT_MINUTES = 15;

/** How strongly each class of evidence pulls time before and after it (lower pulls harder). */
export const BEFORE_WEIGHT = { start: 2, work: 1, finish: 1 } as const;
export const AFTER_WEIGHT = { start: 1, work: 2, finish: 4 } as const;

/** How many slots a span's first anchor reaches back, and its last anchor reaches forward. */
export const BEFORE_CAP = { start: 16, work: 16, finish: 16 } as const;
export const AFTER_CAP = { start: 30, work: 8, finish: 2 } as const;

/** Reviews: default length with no comments, and limits. */
export const REVIEW_DEFAULT_MINUTES = 30;
export const REVIEW_MIN_MINUTES = 15;
export const REVIEW_MAX_MINUTES = 90;

/**
 * A status in Jira's In Progress category whose name contains one of these (case-insensitive)
 * means waiting or handed over, not started.
 */
export const NOT_STARTED_WORDS = [
  'review',
  'test',
  'qa',
  'verif',
  'block',
  'wait',
  'hold',
  'ready',
  'done',
  'deploy',
  'release',
] as const;

/** Days of evidence context either side of the week. */
export const CONTEXT_DAYS = 7;
