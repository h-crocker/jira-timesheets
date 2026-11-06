import { Injectable, InjectionToken, inject, signal } from '@angular/core';
import type { IPublicClientApplication } from '@azure/msal-browser';
import type { MicrosoftSettings } from '../models/domain';
import { SettingsService } from './settings.service';

export type MsalModule = typeof import('@azure/msal-browser');

/**
 * Loads MSAL. A dynamic import, so MSAL is in its own chunk and only downloaded when someone
 * signs in with a real Microsoft account. Tests provide their own.
 */
export const MSAL_LOADER = new InjectionToken<() => Promise<MsalModule>>('MSAL_LOADER', {
  providedIn: 'root',
  factory: () => () => import('@azure/msal-browser'),
});

export interface MicrosoftAccount {
  name: string;
  username: string;
}

/** Delegated permissions (D6). */
export const GRAPH_SCOPES = ['User.Read', 'Calendars.Read', 'Chat.Read'];

/** Who you are signed in as against the mock Graph server. */
export const MOCK_ACCOUNT: MicrosoftAccount = {
  name: 'Mock User',
  username: 'mock.user@example.com',
};
const MOCK_TOKEN = 'mock';

/** A Graph URL on localhost is the mock server: no MSAL, no real sign-in. */
export function isMockGraphUrl(graphUrl: string): boolean {
  return graphUrl.trim().startsWith('http://localhost');
}

function hasAppRegistration(microsoft: MicrosoftSettings): boolean {
  return microsoft.tenantId.trim() !== '' && microsoft.clientId.trim() !== '';
}

/** Signs in to Microsoft 365 in the browser with MSAL and hands out Graph tokens. */
@Injectable({ providedIn: 'root' })
export class MicrosoftAuthService {
  private readonly settingsService = inject(SettingsService);
  private readonly loadMsal = inject(MSAL_LOADER);

  private readonly signedIn = signal<MicrosoftAccount | null>(
    isMockGraphUrl(this.microsoft().graphUrl) ? MOCK_ACCOUNT : null,
  );
  /** Who you are signed in as, or null. */
  readonly account = this.signedIn.asReadonly();

  /** One MSAL client per app registration (tenant and client id). */
  private client: { key: string; app: Promise<IPublicClientApplication> } | null = null;

  /** Signs in with `microsoft` (the saved settings when left out), in a popup. */
  async signIn(microsoft: MicrosoftSettings = this.microsoft()): Promise<MicrosoftAccount> {
    if (isMockGraphUrl(microsoft.graphUrl)) {
      this.signedIn.set(MOCK_ACCOUNT);
      return MOCK_ACCOUNT;
    }
    const app = await this.app(microsoft);
    const result = await app.loginPopup({ scopes: GRAPH_SCOPES });
    app.setActiveAccount(result.account);
    const account = { name: result.account.name ?? '', username: result.account.username };
    this.signedIn.set(account);
    return account;
  }

  /** Picks up an account MSAL remembers from an earlier visit. Never opens a popup. */
  async restore(): Promise<MicrosoftAccount | null> {
    const microsoft = this.microsoft();
    if (isMockGraphUrl(microsoft.graphUrl) || !hasAppRegistration(microsoft)) {
      return this.signedIn();
    }
    const app = await this.app(microsoft);
    const found = app.getActiveAccount() ?? app.getAllAccounts()[0] ?? null;
    const account = found === null ? null : { name: found.name ?? '', username: found.username };
    this.signedIn.set(account);
    return account;
  }

  /** A Graph access token for the saved settings, silently when possible. */
  async getToken(): Promise<string> {
    const microsoft = this.microsoft();
    if (isMockGraphUrl(microsoft.graphUrl)) {
      if (this.signedIn() === null) {
        throw new Error('Sign in with Microsoft first');
      }
      return MOCK_TOKEN;
    }
    const msal = await this.loadMsal();
    const app = await this.app(microsoft);
    const account = app.getActiveAccount() ?? app.getAllAccounts()[0];
    if (account === undefined) {
      throw new Error('Sign in with Microsoft first');
    }
    try {
      return (await app.acquireTokenSilent({ scopes: GRAPH_SCOPES, account })).accessToken;
    } catch (error) {
      if (error instanceof msal.InteractionRequiredAuthError) {
        return (await app.acquireTokenPopup({ scopes: GRAPH_SCOPES, account })).accessToken;
      }
      throw error;
    }
  }

  /** Signs out in a popup, so the next sign-in can pick another account. */
  async signOut(): Promise<void> {
    const microsoft = this.microsoft();
    if (!isMockGraphUrl(microsoft.graphUrl) && hasAppRegistration(microsoft)) {
      const app = await this.app(microsoft);
      const account = app.getActiveAccount() ?? app.getAllAccounts()[0];
      if (account !== undefined) {
        await app.logoutPopup({ account });
      }
    }
    this.signedIn.set(null);
  }

  /**
   * Forgets the account signed in with `previous` without a popup, then signs in to the mock
   * straight away when `next` points at it. Used when the Graph API URL changes.
   */
  async switchGraphUrl(previous: MicrosoftSettings, next: MicrosoftSettings): Promise<void> {
    this.signedIn.set(isMockGraphUrl(next.graphUrl) ? MOCK_ACCOUNT : null);
    if (!isMockGraphUrl(previous.graphUrl) && hasAppRegistration(previous)) {
      const app = await this.app(previous);
      await app.clearCache();
    }
  }

  private microsoft(): MicrosoftSettings {
    return this.settingsService.settings().microsoft;
  }

  private app(microsoft: MicrosoftSettings): Promise<IPublicClientApplication> {
    if (!hasAppRegistration(microsoft)) {
      return Promise.reject(
        new Error('Enter the tenant ID and application (client) ID to sign in'),
      );
    }
    const tenantId = microsoft.tenantId.trim();
    const clientId = microsoft.clientId.trim();
    const key = `${tenantId}/${clientId}`;
    if (this.client?.key !== key) {
      const app = this.createApp(tenantId, clientId);
      // A failed start (say, the chunk didn't load) shouldn't stick; try again next time.
      app.catch(() => {
        if (this.client?.app === app) this.client = null;
      });
      this.client = { key, app };
    }
    return this.client.app;
  }

  private async createApp(tenantId: string, clientId: string): Promise<IPublicClientApplication> {
    const msal = await this.loadMsal();
    const app = new msal.PublicClientApplication({
      auth: {
        clientId,
        authority: `https://login.microsoftonline.com/${tenantId}`,
        redirectUri: `${location.origin}/auth-redirect.html`,
      },
      cache: { cacheLocation: msal.BrowserCacheLocation.LocalStorage },
    });
    await app.initialize();
    return app;
  }
}
