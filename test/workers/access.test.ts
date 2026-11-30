import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { accessJwksFetch, forgeAccessRequest } from '@rexezuge/testing';
import { createCalDavBridgeApp } from '@/workers';
import { testContext, testEnv } from '../helpers/worker';

/**
 * Authentication on `/user/*`, through the kit's `accessAuth` with really signed Access tokens (RS256, the JWKS served
 * through `fetch`), so the production verifier runs end to end instead of being mocked.
 */

const TEAM = 'https://team.example.com';
const AUD = 'aud-123';
const ORIGIN = 'https://bridge.example.test';
const app = createCalDavBridgeApp();

function production(overrides: Record<string, unknown> = {}): Env {
  return testEnv({ TEAM_DOMAIN: TEAM, POLICY_AUD: AUD, ...overrides }).env;
}

beforeEach(() => {
  vi.stubGlobal('fetch', accessJwksFetch(TEAM));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Cloudflare Access verification', () => {
  it('authenticates a verified token, provisions the account and reports its id and address', async () => {
    const request = await forgeAccessRequest(`${ORIGIN}/user/me`, { email: 'Alice@Example.com', aud: AUD, teamDomain: TEAM });
    const response = await app.fetch(request, production(), testContext());

    expect(response.status).toBe(200);
    const me = await response.json<{ userId: string; email: string; limits: { maxApplicationsPerUser: number } }>();
    expect(me.email).toBe('alice@example.com');
    expect(me.userId).toMatch(/^usr_[0-9a-f]{32}$/);
    expect(me.limits.maxApplicationsPerUser).toBe(99);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
  });

  it('reports the account key, not the address, so the same account answers the same id', async () => {
    const env = production();
    const first = await app.fetch(
      await forgeAccessRequest(`${ORIGIN}/user/me`, { email: 'a@example.com', aud: AUD, teamDomain: TEAM }),
      env,
      testContext(),
    );
    const second = await app.fetch(
      await forgeAccessRequest(`${ORIGIN}/user/me`, { email: 'a@example.com', aud: AUD, teamDomain: TEAM }),
      env,
      testContext(),
    );
    expect((await first.json<{ userId: string }>()).userId).toBe((await second.json<{ userId: string }>()).userId);
  });

  it('refuses a token whose email_verified is false', async () => {
    const request = await forgeAccessRequest(`${ORIGIN}/user/me`, {
      email: 'a@example.com',
      aud: AUD,
      teamDomain: TEAM,
      emailVerified: false,
    });
    expect((await app.fetch(request, production(), testContext())).status).toBe(401);
  });

  it('refuses a token minted for another audience and a request with no token', async () => {
    const wrongAudience = await forgeAccessRequest(`${ORIGIN}/user/me`, { email: 'a@example.com', aud: 'other', teamDomain: TEAM });
    expect((await app.fetch(wrongAudience, production(), testContext())).status).toBe(401);
    expect((await app.fetch(new Request(`${ORIGIN}/user/me`), production(), testContext())).status).toBe(401);
  });

  it('answers the 401 in the family envelope', async () => {
    const response = await app.fetch(new Request(`${ORIGIN}/user/me`), production(), testContext());
    await expect(response.json()).resolves.toMatchObject({ Exception: { Type: 'Unauthorized' } });
  });
});

describe('the local bypass', () => {
  it.each([undefined, 'production', 'staging', 'prodcution'])('ignores DEV_AUTH_EMAIL when ENVIRONMENT is %s', async (environment) => {
    const response = await app.fetch(
      new Request(`${ORIGIN}/user/me`),
      production({ ENVIRONMENT: environment, DEV_AUTH_EMAIL: 'dev@example.com' }),
      testContext(),
    );
    expect(response.status).toBe(401);
  });

  it('honours DEV_AUTH_EMAIL in a local environment', async () => {
    const response = await app.fetch(
      new Request(`${ORIGIN}/user/me`),
      production({ ENVIRONMENT: 'development', DEV_AUTH_EMAIL: 'dev@example.com' }),
      testContext(),
    );
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ email: 'dev@example.com' });
  });
});

describe('the OpenAPI surface', () => {
  it.each(['/docs', '/openapi.json'])('%s needs a session', async (path) => {
    expect((await app.fetch(new Request(`${ORIGIN}${path}`), production(), testContext())).status).toBe(401);
  });

  it('serves the document to a signed-in caller, describing the contract endpoints', async () => {
    const request = await forgeAccessRequest(`${ORIGIN}/openapi.json`, { email: 'a@example.com', aud: AUD, teamDomain: TEAM });
    const response = await app.fetch(request, production(), testContext());
    expect(response.status).toBe(200);
    const document = await response.json<{ paths: Record<string, unknown> }>();
    expect(Object.keys(document.paths)).toEqual(expect.arrayContaining(['/user/me', '/user/applications', '/user/application']));
  });
});
