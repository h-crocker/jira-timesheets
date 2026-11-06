import { TestBed } from '@angular/core/testing';
import type * as http from 'node:http';
import mockServer from '../../../mock-jira-server';
import { JiraConnection } from './jira-connection';
import { SettingsService } from './settings.service';

const { startServer, stopServer, resetMockJira } = mockServer;

describe('JiraConnection', () => {
  let server: http.Server;
  let host: string;

  beforeAll(async () => {
    server = await startServer(0);
    const address = server.address();
    if (address === null || typeof address !== 'object') {
      throw new Error('mock server has no address');
    }
    host = `http://localhost:${address.port}`;
  });

  afterAll(async () => {
    await stopServer(server);
  });

  beforeEach(() => {
    localStorage.clear();
    resetMockJira();
  });

  it('reads the display name for the credentials it is given, without saving them', async () => {
    const settings = TestBed.inject(SettingsService);
    const display = await TestBed.inject(JiraConnection).displayName({
      host,
      email: 'dev@example.com',
      apiToken: 'typed-token',
    });
    expect(display).toBe('Developer');
    expect(settings.credentials()).toBeNull();
  });

  it('tests the given credentials, not the saved ones', async () => {
    TestBed.inject(SettingsService).setCredentials({
      host: 'http://localhost:1',
      email: 'dev@example.com',
      apiToken: 'saved-token',
    });
    await expect(
      TestBed.inject(JiraConnection).displayName({
        host,
        email: 'dev@example.com',
        apiToken: 'typed-token',
      }),
    ).resolves.toBe('Developer');
  });

  it('rejects when the site cannot be reached', async () => {
    await expect(
      TestBed.inject(JiraConnection).displayName({
        host: 'http://localhost:1',
        email: 'dev@example.com',
        apiToken: 'typed-token',
      }),
    ).rejects.toBeTruthy();
  });
});
