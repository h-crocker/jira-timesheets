import { TestBed } from '@angular/core/testing';
import type { Configuration } from '@azure/msal-browser';
import {
  GRAPH_SCOPES,
  MOCK_ACCOUNT,
  MSAL_LOADER,
  MicrosoftAuthService,
  isMockGraphUrl,
  type MsalModule,
} from './microsoft-auth.service';
import { SettingsService } from './settings.service';

const MOCK_GRAPH = {
  tenantId: '',
  clientId: '',
  graphUrl: 'http://localhost:3002/v1.0',
  accessToken: '',
  tokenUrl: '',
};
const REAL_GRAPH = {
  tenantId: '11111111-2222-4333-8444-555555555555',
  clientId: '66666666-7777-4888-9999-000000000000',
  graphUrl: 'https://graph.microsoft.com/v1.0',
  accessToken: '',
  tokenUrl: '',
};
const ACCOUNT = { name: 'Robin Example', username: 'robin@example.com' };

class InteractionRequiredAuthError extends Error {}

/** A stand-in for MSAL's PublicClientApplication that records what it was asked. */
class FakeApp {
  static last: FakeApp | null = null;
  readonly calls: string[] = [];
  accounts: (typeof ACCOUNT)[] = [];
  active: typeof ACCOUNT | null = null;
  silentFails = false;

  constructor(readonly config: Configuration) {
    FakeApp.last = this;
  }
  async initialize() {
    this.calls.push('initialize');
  }
  async loginPopup(request: { scopes: string[] }) {
    this.calls.push(`loginPopup ${request.scopes.join(' ')}`);
    this.accounts = [ACCOUNT];
    return { account: ACCOUNT };
  }
  setActiveAccount(account: typeof ACCOUNT | null) {
    this.active = account;
  }
  getActiveAccount() {
    return this.active;
  }
  getAllAccounts() {
    return this.accounts;
  }
  async acquireTokenSilent() {
    this.calls.push('acquireTokenSilent');
    if (this.silentFails) throw new InteractionRequiredAuthError('interaction_required');
    return { accessToken: 'silent-token' };
  }
  async acquireTokenPopup() {
    this.calls.push('acquireTokenPopup');
    return { accessToken: 'popup-token' };
  }
  async logoutPopup() {
    this.calls.push('logoutPopup');
    this.accounts = [];
    this.active = null;
  }
  async clearCache() {
    this.calls.push('clearCache');
    this.accounts = [];
    this.active = null;
  }
}

const FAKE_MSAL = {
  PublicClientApplication: FakeApp,
  InteractionRequiredAuthError,
  BrowserCacheLocation: { LocalStorage: 'localStorage' },
} as unknown as MsalModule;

describe('MicrosoftAuthService', () => {
  let loads: number;

  beforeEach(() => {
    localStorage.clear();
    loads = 0;
    FakeApp.last = null;
    TestBed.configureTestingModule({
      providers: [
        {
          provide: MSAL_LOADER,
          useValue: async () => {
            loads++;
            return FAKE_MSAL;
          },
        },
      ],
    });
  });

  function service(microsoft = REAL_GRAPH): MicrosoftAuthService {
    TestBed.inject(SettingsService).updateSettings({ microsoft });
    return TestBed.inject(MicrosoftAuthService);
  }

  it('treats a localhost Graph URL as the mock', () => {
    expect(isMockGraphUrl('http://localhost:3002/v1.0')).toBe(true);
    expect(isMockGraphUrl(' http://localhost:3020/v1.0 ')).toBe(true);
    expect(isMockGraphUrl('https://graph.microsoft.com/v1.0')).toBe(false);
  });

  it('skips MSAL entirely against the mock: signed in as Mock User with token "mock"', async () => {
    const auth = service(MOCK_GRAPH);
    expect(auth.account()).toEqual(MOCK_ACCOUNT);
    expect(MOCK_ACCOUNT.name).toBe('Mock User');
    expect(await auth.signIn()).toEqual(MOCK_ACCOUNT);
    expect(await auth.getToken()).toBe('mock');
    await auth.signOut();
    expect(auth.account()).toBeNull();
    await expect(auth.getToken()).rejects.toThrow('Sign in with Microsoft first');
    await auth.signIn();
    expect(auth.account()).toEqual(MOCK_ACCOUNT);
    expect(loads).toBe(0);
  });

  it('does not load MSAL until it is needed', () => {
    const auth = service();
    expect(auth.account()).toBeNull();
    expect(loads).toBe(0);
  });

  it('signs in with a popup for the delegated scopes, configured from settings', async () => {
    const auth = service();
    expect(await auth.signIn()).toEqual(ACCOUNT);
    expect(auth.account()).toEqual(ACCOUNT);
    const app = FakeApp.last!;
    expect(app.calls).toEqual(['initialize', `loginPopup ${GRAPH_SCOPES.join(' ')}`]);
    expect(GRAPH_SCOPES).toEqual(['User.Read', 'Calendars.Read', 'Chat.Read']);
    expect(app.config.auth.clientId).toBe(REAL_GRAPH.clientId);
    expect(app.config.auth.authority).toBe(
      `https://login.microsoftonline.com/${REAL_GRAPH.tenantId}`,
    );
    expect(app.config.auth.redirectUri).toBe(`${location.origin}/auth-redirect.html`);
    expect(app.config.cache?.cacheLocation).toBe('localStorage');
  });

  it('gets tokens silently, falling back to a popup when interaction is required', async () => {
    const auth = service();
    await auth.signIn();
    expect(await auth.getToken()).toBe('silent-token');
    FakeApp.last!.silentFails = true;
    expect(await auth.getToken()).toBe('popup-token');
    expect(FakeApp.last!.calls.slice(-3)).toEqual([
      'acquireTokenSilent',
      'acquireTokenSilent',
      'acquireTokenPopup',
    ]);
  });

  it('asks for the app registration before signing in', async () => {
    const auth = service({ ...REAL_GRAPH, clientId: '' });
    await expect(auth.signIn()).rejects.toThrow('Enter the tenant ID and application (client) ID');
  });

  it('restores a remembered account without a popup, and signs out with one', async () => {
    const auth = service();
    expect(await auth.restore()).toBeNull();
    FakeApp.last!.accounts = [ACCOUNT];
    expect(await auth.restore()).toEqual(ACCOUNT);
    await auth.signOut();
    expect(FakeApp.last!.calls).toContain('logoutPopup');
    expect(auth.account()).toBeNull();
  });

  it('forgets the previous account when the Graph URL changes, signing in to the mock', async () => {
    const auth = service();
    await auth.signIn();
    await auth.switchGraphUrl(REAL_GRAPH, MOCK_GRAPH);
    expect(FakeApp.last!.calls).toContain('clearCache');
    expect(auth.account()).toEqual(MOCK_ACCOUNT);

    await auth.switchGraphUrl(MOCK_GRAPH, REAL_GRAPH);
    expect(auth.account()).toBeNull();
  });

  describe('with a manual token (no app registration)', () => {
    const b64url = (value: unknown) =>
      btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const jwt = (claims: Record<string, unknown>) =>
      `${b64url({ alg: 'none' })}.${b64url(claims)}.`;
    const TOKEN = jwt({ name: 'Robin Example', preferred_username: 'robin@example.com' });

    afterEach(() => vi.restoreAllMocks());

    it('uses a pasted token, reads whose it is, and never loads MSAL', async () => {
      const auth = service({ ...REAL_GRAPH, tenantId: '', clientId: '', accessToken: TOKEN });
      expect(auth.account()).toEqual(ACCOUNT);
      expect(await auth.restore()).toEqual(ACCOUNT);
      expect(await auth.signIn()).toEqual(ACCOUNT);
      expect(await auth.getToken()).toBe(TOKEN);
      expect(loads).toBe(0);
    });

    it('falls back to a plain label for a token it cannot decode', async () => {
      const auth = service({ ...REAL_GRAPH, tenantId: '', clientId: '', accessToken: 'opaque' });
      expect(auth.account()).toEqual({ name: 'Microsoft 365', username: '' });
      expect(await auth.getToken()).toBe('opaque');
    });

    it('reads a fresh token from the token URL each time one is needed', async () => {
      const fetchSpy = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(new Response(`  ${TOKEN}  `))
        .mockResolvedValueOnce(new Response(JSON.stringify({ accessToken: 'from-json' })));
      const auth = service({
        ...REAL_GRAPH,
        tenantId: '',
        clientId: '',
        tokenUrl: 'http://localhost:4100/token',
      });
      // Marked connected on restore without reading the URL.
      expect(await auth.restore()).toEqual({ name: 'Microsoft 365', username: '' });
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(await auth.getToken()).toBe(TOKEN);
      expect(await auth.getToken()).toBe('from-json');
      expect(fetchSpy).toHaveBeenCalledTimes(2);
      expect(loads).toBe(0);
    });

    it('surfaces a token URL that fails', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('no', { status: 500 }));
      const auth = service({
        ...REAL_GRAPH,
        tenantId: '',
        clientId: '',
        tokenUrl: 'http://localhost:4100/token',
      });
      await expect(auth.getToken()).rejects.toThrow('answered 500');
    });
  });
});
