import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Each service is a thin wrapper over one endpoint, so what is worth pinning down
 * is the request it builds -- the method, the path, the body -- and how it
 * unwraps the response. A wrong path or a missing `connectionMethod` fails at
 * the API with a validation error, which is slow to diagnose from the UI.
 */
const fetchMock = vi.hoisted(() => vi.fn());

/**
 * Each service module is loaded through a dynamic import, because they are
 * mocked per test file and a static import would capture the real ones. The
 * parameter is the module's real signature rather than `never[]`, so a call is
 * checked against it.
 */
const service = async <TModule>(name: string): Promise<TModule> => (await import(`~/services/${name}`)) as TModule;

type ApplicationService = typeof import('~/services/applicationService');
type CalendarService = typeof import('~/services/calendarService');
type CredentialService = typeof import('~/services/credentialService');
type OAuthService = typeof import('~/services/oauthService');

const APPLICATION = {
  applicationId: 'app-1',
  displayName: 'Primary',
  providerId: 'google-calendar',
  connectionMethod: 'oauth2',
  status: 'connected',
};

function jsonResponse(value: unknown, status = 200): Response {
  return Response.json(value, { status, headers: { 'Content-Type': 'application/json' } });
}

/**
The request a service made: method, path (with query) and parsed JSON body.
*/
function lastRequest(call = 0): { method: string; path: string; body: unknown } {
  const [input, init] = fetchMock.mock.calls[call] as [string, RequestInit | undefined];
  const body = init?.body;
  return { method: init?.method ?? 'GET', path: input, body: typeof body === 'string' ? JSON.parse(body) : undefined };
}

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
  vi.resetModules();
});

afterEach(() => {
  fetchMock.mockReset();
  vi.unstubAllGlobals();
});

describe('applicationService', () => {
  it('lists applications from the collection route', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ applications: [APPLICATION] }));
    const { listApplications } = await service<ApplicationService>('applicationService');

    await expect(listApplications()).resolves.toEqual([APPLICATION]);

    expect(lastRequest()).toMatchObject({ method: 'GET', path: '/user/applications' });
  });

  it('sends connectionMethod on create, which the API requires', async () => {
    // The API's schema pins `connectionMethod` to the literal 'oauth2', so omitting it is a 400 rather than a defaulted field.
    fetchMock.mockResolvedValue(jsonResponse({ application: APPLICATION }));
    const { createApplication } = await service<ApplicationService>('applicationService');

    await createApplication({ displayName: 'Primary', providerId: 'google-calendar', clientId: 'id', clientSecret: 'secret' });

    expect(lastRequest()).toEqual({
      method: 'POST',
      path: '/user/application',
      body: { displayName: 'Primary', providerId: 'google-calendar', clientId: 'id', clientSecret: 'secret', connectionMethod: 'oauth2' },
    });
  });
});

describe('calendarService', () => {
  it('encodes the application id into the query string', async () => {
    // A raw id would split the query at its separator and silently request a different calendar.
    fetchMock.mockResolvedValue(jsonResponse({ calendars: [] }));
    const { listCalendars } = await service<CalendarService>('calendarService');

    await listCalendars('app with spaces&more');

    expect(lastRequest().path).toBe('/user/application/calendars?applicationId=app+with+spaces%26more');
  });
});

describe('credentialService', () => {
  it('lists credentials for an application', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ credentials: [] }));
    const { listCredentials } = await service<CredentialService>('credentialService');

    await listCredentials('app-1');

    expect(lastRequest().path).toBe('/user/application/caldav-credentials?applicationId=app-1');
  });

  it('creates a credential with the supplied expiry', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ password: 'cb_secret', metadata: { credentialId: 'cred-1' } }));
    const { createCredential } = await service<CredentialService>('credentialService');

    await createCredential('app-1', 'Laptop', 30);

    expect(lastRequest()).toEqual({
      method: 'POST',
      path: '/user/application/caldav-credential',
      body: { applicationId: 'app-1', name: 'Laptop', expiresInDays: 30 },
    });
  });

  it('omits an unset expiry rather than sending undefined', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ password: 'cb_secret', metadata: { credentialId: 'cred-1' } }));
    const { createCredential } = await service<CredentialService>('credentialService');

    await createCredential('app-1', 'Laptop');

    expect(lastRequest().body).toEqual({ applicationId: 'app-1', name: 'Laptop' });
  });

  it('deletes a credential by id', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ success: true }));
    const { deleteCredential } = await service<CredentialService>('credentialService');

    await deleteCredential('app-1', 'cred-1');

    expect(lastRequest()).toEqual({
      method: 'DELETE',
      path: '/user/application/caldav-credential',
      body: { applicationId: 'app-1', credentialId: 'cred-1' },
    });
  });
});

describe('oauthService', () => {
  it('asks for an authorization URL and returns the redirect target', async () => {
    // The answer is a payload, not a redirect to follow: the browser has to leave for the provider.
    fetchMock.mockResolvedValue(jsonResponse({ authorizationUrl: 'https://provider.test/oauth?state=abc' }));
    const { authorizeOAuth2 } = await service<OAuthService>('oauthService');

    await expect(authorizeOAuth2('app-1')).resolves.toBe('https://provider.test/oauth?state=abc');
    expect(lastRequest()).toMatchObject({ method: 'POST', path: '/user/application/oauth2/authorize', body: { applicationId: 'app-1' } });
  });
});
