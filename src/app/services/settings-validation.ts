import type { UserSettings } from '../models/domain';

/** A Jira issue key: one or more uppercase letters, a hyphen, one or more digits, e.g. WEB-142. */
const ISSUE_KEY = /^[A-Z]+-\d+$/;
/** A GUID, e.g. 123e4567-e89b-12d3-a456-426614174000. */
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Every problem with `settings`, keyed by the field that has it, with a short message for each.
 * Empty when the settings are all valid.
 */
export function validateSettings(settings: UserSettings): Record<string, string> {
  const errors: Record<string, string> = {};

  if (!isQuarterHour(settings.startTime)) {
    errors['startTime'] = 'Use a time on the quarter hour, like 09:00';
  }
  if (
    settings.hoursPerDay <= 0 ||
    settings.hoursPerDay > 24 ||
    !isMultipleOf(settings.hoursPerDay, 0.25)
  ) {
    errors['hoursPerDay'] = 'Enter hours a day in quarter hours, between 0 and 24';
  }
  if (
    settings.lunchMinutes < 0 ||
    settings.lunchMinutes > 180 ||
    !isMultipleOf(settings.lunchMinutes, 15)
  ) {
    errors['lunchMinutes'] = 'Enter lunch in 15-minute steps, from 0 to 180 minutes';
  }
  if (settings.workDays.length === 0) {
    errors['workDays'] = 'Pick at least one working day';
  }
  if (!isIssueKey(settings.leaveIssueKey)) {
    errors['leaveIssueKey'] = 'Leave blank or enter a key like ABC-123';
  }
  if (!isIssueKey(settings.teamsIssueKey)) {
    errors['teamsIssueKey'] = 'Leave blank or enter a key like ABC-123';
  }
  if (!isIssueKey(settings.generalIssueKey)) {
    errors['generalIssueKey'] = 'Leave blank or enter a key like ABC-123';
  }
  if (settings.testerFieldName.trim() === '') {
    errors['testerFieldName'] = 'Enter a field name';
  }
  if (!isGuidOrEmpty(settings.microsoft.tenantId)) {
    errors['microsoft.tenantId'] = 'Leave blank or enter a GUID';
  }
  if (!isGuidOrEmpty(settings.microsoft.clientId)) {
    errors['microsoft.clientId'] = 'Leave blank or enter a GUID';
  }
  if (!isHttpUrl(settings.microsoft.graphUrl)) {
    errors['microsoft.graphUrl'] = 'Enter a http(s) URL';
  }
  if (settings.microsoft.tokenUrl.trim() !== '' && !isHttpUrl(settings.microsoft.tokenUrl)) {
    errors['microsoft.tokenUrl'] = 'Leave blank or enter a http(s) URL';
  }

  return errors;
}

function isQuarterHour(time: string): boolean {
  const match = /^(\d{2}):(\d{2})$/.exec(time);
  if (match === null) {
    return false;
  }
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  return hours <= 23 && minutes <= 59 && minutes % 15 === 0;
}

function isMultipleOf(value: number, step: number): boolean {
  const quotient = value / step;
  return Math.abs(quotient - Math.round(quotient)) < 1e-9;
}

/** Empty counts as valid; otherwise it must be shaped like ABC-123. */
function isIssueKey(value: string): boolean {
  const key = value.trim();
  return key === '' || ISSUE_KEY.test(key);
}

/** Empty counts as valid; otherwise it must be a GUID. */
function isGuidOrEmpty(value: string): boolean {
  const guid = value.trim();
  return guid === '' || GUID.test(guid);
}

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}
