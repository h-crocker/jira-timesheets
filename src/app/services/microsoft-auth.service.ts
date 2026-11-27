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

/**
 * A token pasted into settings, or a URL a local helper keeps a fresh token at, is used instead of
 * MSAL. It's the way in when your tenant won't grant the app its own client ID.
 */
function hasManualToken(microsoft: MicrosoftSettings): boolean {
  return microsoft.accessToken.trim() !== '' || microsoft.tokenUrl.trim() !== '';
}

/** Best-effort claims from a JWT access token, for the display name only; null if it won't decode. */
function decodeJwtClaims(token: string): Record<string, unknown> | null {
  const payload = token.split('.')[1];
  if (payload === undefined) {
    return null;
  }
  try {
    const base64 = payload.replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
    const bytes = Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function textClaim(claims: Record<string, unknown> | null, key: string): string {
  const value = claims?.[key];
  return typeof value === 'string' ? value : '';
}

/** The account a manual token stands for: a name from the token's claims, or a plain label. */
function accountFromToken(token: string): MicrosoftAccount {
  const claims = decodeJwtClaims(token);
  const username = textClaim(claims, 'preferred_username') || textClaim(claims, 'upn');
  return { name: textClaim(claims, 'name') || 'Microsoft 365', username };
}

/** Who the saved settings mean you are signed in as before any network call: mock, token, or none. */
function initialAccount(microsoft: MicrosoftSettings): MicrosoftAccount | null {
  if (isMockGraphUrl(microsoft.graphUrl)) {
    return MOCK_ACCOUNT;
  }
  if (microsoft.accessToken.trim() !== '') {
    return accountFromToken(microsoft.accessToken.trim());
  }
  // A token URL is only read when a token is actually needed, so there are no claims to decode yet.
  if (microsoft.tokenUrl.trim() !== '') {
    return { name: 'Microsoft 365', username: '' };
  }
  return null;
}

/** Signs in to Microsoft 365 in the browser with MSAL and hands out Graph tokens. */
@Injectable({ providedIn: 'root' })
export class MicrosoftAuthService {
  private readonly settingsService = inject(SettingsService);
  private readonly loadMsal = inject(MSAL_LOADER);

  private readonly signedIn = signal<MicrosoftAccount | null>(initialAccount(this.microsoft()));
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
    if (hasManualToken(microsoft)) {
      // No popup: read the token (which checks a token URL works) and show whose it is.
      const account = accountFromToken(await this.manualToken(microsoft));
      this.signedIn.set(account);
      return account;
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
    if (isMockGraphUrl(microsoft.graphUrl)) {
      return this.signedIn();
    }
    if (hasManualToken(microsoft)) {
      // Don't read a token URL on start-up; show the pasted token's name, or a plain label.
      const account = initialAccount(microsoft);
      this.signedIn.set(account);
      return account;
    }
    if (!hasAppRegistration(microsoft)) {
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
    if (hasManualToken(microsoft)) {
      return this.manualToken(microsoft);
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
    if (
      !isMockGraphUrl(microsoft.graphUrl) &&
      !hasManualToken(microsoft) &&
      hasAppRegistration(microsoft)
    ) {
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
    this.signedIn.set(initialAccount(next));
    if (
      !isMockGraphUrl(previous.graphUrl) &&
      !hasManualToken(previous) &&
      hasAppRegistration(previous)
    ) {
      const app = await this.app(previous);
      await app.clearCache();
    }
  }

  private microsoft(): MicrosoftSettings {
    return this.settingsService.settings().microsoft;
  }

  /**
   * The token to send Graph: fetched from the token URL if set (a local helper keeps it fresh),
   * else the one pasted into settings. `az account get-access-token` prints JSON, so a URL may
   * return either that or the bare token.
   */
  private async manualToken(microsoft: MicrosoftSettings): Promise<string> {
    const url = microsoft.tokenUrl.trim();
    if (url === '') {
      return microsoft.accessToken.trim();
    }
    let response: Response;
    try {
      response = await fetch(url, { cache: 'no-store' });
    } catch {
      throw new Error(`Couldn't reach the token URL (${url})`);
    }
    if (!response.ok) {
      throw new Error(`The token URL answered ${response.status}`);
    }
    const body = (await response.text()).trim();
    if (body.startsWith('{')) {
      let data: { accessToken?: unknown; access_token?: unknown };
      try {
        data = JSON.parse(body) as typeof data;
      } catch {
        throw new Error("The token URL returned JSON the app couldn't read");
      }
      const token = data.accessToken ?? data.access_token;
      if (typeof token !== 'string' || token === '') {
        throw new Error('The token URL returned JSON without an accessToken');
      }
      return token;
    }
    if (body === '') {
      throw new Error('The token URL returned nothing');
    }
    return body;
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
