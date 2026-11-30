import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The SPA's transport is the kit's `createApiClient` (bookmark round trip and error decoding are the kit's, with its own
 * suite); what is pinned here is the repo's wiring of it: the paths it calls, the envelope it decodes and that a failed
 * call is a `ServiceError` a component can branch on.
 */
describe('apiClient', () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  const freshApi = async (): Promise<typeof import('~/lib/api')> => {
    vi.resetModules();
    return import('~/lib/api');
  };

  beforeEach(() => {
    fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('round-trips the D1 bookmark on /user requests', async () => {
    const { apiClient } = await freshApi();
    fetchMock.mockResolvedValueOnce(Response.json({}, { headers: { 'x-d1-bookmark': 'bookmark-1' } }));
    fetchMock.mockResolvedValueOnce(Response.json({}));

    await apiClient.get('/user/me');
    await apiClient.get('/user/applications');

    const second = fetchMock.mock.calls[1]?.[1] as RequestInit;
    expect(new Headers(second.headers).get('x-d1-bookmark')).toBe('bookmark-1');
  });

  it('decodes the family error envelope into a ServiceError with the status and message', async () => {
    const { api } = await freshApi();
    fetchMock.mockResolvedValueOnce(
      Response.json({ Exception: { Type: 'BadRequest', Message: 'applicationId is required.' } }, { status: 400 }),
    );

    await expect(api.listCalendars({ query: { applicationId: 'x' } })).rejects.toMatchObject({
      status: 400,
      message: 'applicationId is required.',
    });
  });

  it('turns a non-API answer (an Access login page) into a status-only error rather than a parse crash', async () => {
    const { apiClient } = await freshApi();
    fetchMock.mockResolvedValueOnce(new Response('<html>login</html>', { status: 502 }));

    await expect(apiClient.get('/user/me')).rejects.toMatchObject({ status: 502 });
  });
});
