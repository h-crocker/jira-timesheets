import { validateSettings } from './settings-validation';
import type { UserSettings } from '../models/domain';

function settings(overrides: Partial<UserSettings> = {}): UserSettings {
  return {
    startTime: '09:00',
    hoursPerDay: 7.5,
    lunchMinutes: 60,
    workDays: [1, 2, 3, 4, 5],
    leaveIssueKey: '',
    githubOrgs: [],
    teamsIssueKey: '',
    generalIssueKey: '',
    testerFieldName: 'Tester',
    meetingMappings: [],
    microsoft: {
      tenantId: '',
      clientId: '',
      graphUrl: 'https://graph.microsoft.com/v1.0',
      accessToken: '',
      tokenUrl: '',
    },
    theme: 'system',
    ...overrides,
  };
}

describe('validateSettings', () => {
  it('returns no errors for valid settings', () => {
    expect(validateSettings(settings())).toEqual({});
  });

  describe('startTime', () => {
    it('accepts a time on the quarter hour', () => {
      expect(validateSettings(settings({ startTime: '09:00' }))).toEqual({});
      expect(validateSettings(settings({ startTime: '23:45' }))).toEqual({});
    });

    it('rejects a time that is not on the quarter hour', () => {
      for (const time of ['09:10', '9:00', '24:00', '09:60', '09', '9:0']) {
        expect(validateSettings(settings({ startTime: time }))).toEqual({
          startTime: 'Use a time on the quarter hour, like 09:00',
        });
      }
    });
  });

  describe('hoursPerDay', () => {
    it('accepts whole quarter hours between 0 and 24', () => {
      expect(validateSettings(settings({ hoursPerDay: 7.5 }))).toEqual({});
      expect(validateSettings(settings({ hoursPerDay: 8 }))).toEqual({});
      expect(validateSettings(settings({ hoursPerDay: 24 }))).toEqual({});
    });

    it('rejects values that are not quarter hours, zero, or over 24', () => {
      for (const hoursPerDay of [7.6, 0, -1, 24.5, 25]) {
        expect(validateSettings(settings({ hoursPerDay }))).toEqual({
          hoursPerDay: 'Enter hours a day in quarter hours, between 0 and 24',
        });
      }
    });
  });

  describe('lunchMinutes', () => {
    it('accepts a multiple of 15 from 0 to 180', () => {
      expect(validateSettings(settings({ lunchMinutes: 0 }))).toEqual({});
      expect(validateSettings(settings({ lunchMinutes: 45 }))).toEqual({});
      expect(validateSettings(settings({ lunchMinutes: 180 }))).toEqual({});
    });

    it('rejects values that are not a multiple of 15 or out of range', () => {
      for (const lunchMinutes of [20, -15, 195]) {
        expect(validateSettings(settings({ lunchMinutes }))).toEqual({
          lunchMinutes: 'Enter lunch in 15-minute steps, from 0 to 180 minutes',
        });
      }
    });
  });

  describe('workDays', () => {
    it('accepts a week with at least one day', () => {
      expect(validateSettings(settings({ workDays: [1] }))).toEqual({});
    });

    it('rejects an empty week', () => {
      expect(validateSettings(settings({ workDays: [] }))).toEqual({
        workDays: 'Pick at least one working day',
      });
    });
  });

  describe('leaveIssueKey and generalIssueKey', () => {
    it('accepts a blank key or one shaped like ABC-123', () => {
      expect(validateSettings(settings({ leaveIssueKey: '', generalIssueKey: 'WEB-142' }))).toEqual(
        {},
      );
    });

    it('rejects a key that is not blank and not shaped like ABC-123', () => {
      expect(validateSettings(settings({ leaveIssueKey: 'nope' }))).toEqual({
        leaveIssueKey: 'Leave blank or enter a key like ABC-123',
      });
      expect(validateSettings(settings({ teamsIssueKey: 'nope' }))).toEqual({
        teamsIssueKey: 'Leave blank or enter a key like ABC-123',
      });
      expect(validateSettings(settings({ generalIssueKey: 'ABC' }))).toEqual({
        generalIssueKey: 'Leave blank or enter a key like ABC-123',
      });
      expect(validateSettings(settings({ generalIssueKey: '123' }))).toEqual({
        generalIssueKey: 'Leave blank or enter a key like ABC-123',
      });
    });
  });

  it('accepts a Teams chats ticket shaped like ABC-123', () => {
    expect(validateSettings(settings({ teamsIssueKey: 'CHAT-1' }))).toEqual({});
  });

  describe('testerFieldName', () => {
    it('accepts a field name', () => {
      expect(validateSettings(settings({ testerFieldName: 'Tester' }))).toEqual({});
    });

    it('rejects an empty field name', () => {
      for (const testerFieldName of ['', '   ']) {
        expect(validateSettings(settings({ testerFieldName }))).toEqual({
          testerFieldName: 'Enter a field name',
        });
      }
    });
  });

  describe('microsoft', () => {
    it('accepts blank ids, a GUID, and an http(s) graph URL', () => {
      expect(
        validateSettings(
          settings({
            microsoft: {
              tenantId: '',
              clientId: '123e4567-e89b-12d3-a456-426614174000',
              graphUrl: 'http://graph.example.com/v1.0',
              accessToken: '',
              tokenUrl: '',
            },
          }),
        ),
      ).toEqual({});
    });

    it('rejects ids that are not blank and not GUIDs', () => {
      expect(
        validateSettings(
          settings({
            microsoft: {
              tenantId: 'nope',
              clientId: '',
              graphUrl: 'https://graph.microsoft.com/v1.0',
              accessToken: '',
              tokenUrl: '',
            },
          }),
        ),
      ).toEqual({ 'microsoft.tenantId': 'Leave blank or enter a GUID' });
      expect(
        validateSettings(
          settings({
            microsoft: {
              tenantId: '',
              clientId: '123',
              graphUrl: 'https://graph.microsoft.com/v1.0',
              accessToken: '',
              tokenUrl: '',
            },
          }),
        ),
      ).toEqual({ 'microsoft.clientId': 'Leave blank or enter a GUID' });
    });

    it('rejects a graph URL that is not http(s)', () => {
      for (const graphUrl of ['ftp://example.com', 'not a url', '']) {
        expect(
          validateSettings(
            settings({
              microsoft: { tenantId: '', clientId: '', graphUrl, accessToken: '', tokenUrl: '' },
            }),
          ),
        ).toEqual({ 'microsoft.graphUrl': 'Enter a http(s) URL' });
      }
    });

    it('accepts a blank or http(s) token URL and rejects anything else', () => {
      const base = { tenantId: '', clientId: '', graphUrl: 'https://graph.microsoft.com/v1.0' };
      for (const tokenUrl of ['', 'http://localhost:4100/token', 'https://host/t']) {
        const errors = validateSettings(
          settings({ microsoft: { ...base, accessToken: '', tokenUrl } }),
        );
        expect(errors['microsoft.tokenUrl']).toBeUndefined();
      }
      const errors = validateSettings(
        settings({ microsoft: { ...base, accessToken: '', tokenUrl: 'not a url' } }),
      );
      expect(errors['microsoft.tokenUrl']).toBe('Leave blank or enter a http(s) URL');
    });
  });
});
