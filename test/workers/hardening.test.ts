import { afterEach, describe, expect, it, vi } from 'vitest';
import { createCalDavBridgeApp } from '@/workers';
import { DAV_PASSWORD, DAV_APPLICATION_ID, davBasic, seedDavCredential, testContext, testEnv } from '../helpers/worker';
import { DAV_REQUEST_BODY_MAX_BYTES, DAV_RESOURCE_MAX_BYTES } from '@caldav-bridge/shared/constants';

/**
 * The kit's guards as this worker configures them: the DAV verbs behind the guards, the `Allow` list, cross-origin
 * mutations on `/user`, the body ceilings, and what the logs may contain.
 */
const ORIGIN = 'https://bridge.example.test';
const app = createCalDavBridgeApp();
const DEV = { ENVIRONMENT: 'test', DEV_AUTH_EMAIL: 'dev@example.test' };
const APPLICATION = {
  displayName: 'Work',
  providerId: 'google-calendar',
  connectionMethod: 'oauth2',
  clientId: 'client-id',
  clientSecret: 'client-secret',
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the CalDAV verbs behind the kit', () => {
  it('answers PROPFIND on the DAV root for an authenticated client, with an XML body and no Content-Type guard', async () => {
    const { env, database } = testEnv();
    await seedDavCredential(database);

    const response = await app.fetch(
      new Request(`${ORIGIN}/dav/`, {
        method: 'PROPFIND',
        headers: { Authorization: davBasic(), 'Content-Type': 'application/xml', Depth: '0' },
        body: '<?xml version="1.0"?><propfind xmlns="DAV:"><prop><current-user-principal/></prop></propfind>',
      }),
      env,
      testContext(),
    );

    expect(response.status).toBe(207);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    await expect(response.text()).resolves.toContain('multistatus');
  });

  it('answers REPORT through the same path (a malformed report is refused by the parser, not by a guard)', async () => {
    const { env, database } = testEnv();
    await seedDavCredential(database);

    const response = await app.fetch(
      new Request(`${ORIGIN}/dav/calendars/${DAV_APPLICATION_ID}/primary/`, {
        method: 'REPORT',
        headers: { Authorization: davBasic(), 'Content-Type': 'text/xml' },
        body: '<not-a-report/>',
      }),
      env,
      testContext(),
    );

    expect([400, 501]).toContain(response.status);
    await expect(response.text()).resolves.toContain('error');
  });

  it('challenges an unauthenticated PROPFIND with a Basic realm', async () => {
    const response = await app.fetch(new Request(`${ORIGIN}/dav/`, { method: 'PROPFIND' }), testEnv().env, testContext());
    expect(response.status).toBe(401);
    expect(response.headers.get('WWW-Authenticate')).toContain('Basic');
  });

  it('refuses a WebDAV verb the bridge does not implement with a 405 that lists the allowed methods', async () => {
    const response = await app.fetch(new Request(`${ORIGIN}/dav/`, { method: 'MKCOL' }), testEnv().env, testContext());
    expect(response.status).toBe(405);
    const allow = (response.headers.get('Allow') ?? '').split(/,\s*/);
    expect(allow).toEqual(expect.arrayContaining(['PROPFIND', 'REPORT', 'GET', 'PUT', 'DELETE', 'OPTIONS']));
    expect(allow).not.toContain('MKCOL');
  });
});

describe('/user is guarded', () => {
  it('rejects a cross-origin mutation with 403', async () => {
    const response = await app.fetch(
      new Request(`${ORIGIN}/user/application`, {
        method: 'POST',
        headers: { Origin: 'https://evil.example.test', 'Content-Type': 'application/json' },
        body: JSON.stringify(APPLICATION),
      }),
      testEnv(DEV).env,
      testContext(),
    );
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({ Exception: { Type: 'Forbidden' } });
  });

  it('rejects a mutation that carries neither Origin nor Referer', async () => {
    const response = await app.fetch(
      new Request(`${ORIGIN}/user/application`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(APPLICATION),
      }),
      testEnv(DEV).env,
      testContext(),
    );
    expect(response.status).toBe(403);
  });

  it('accepts the same mutation from its own origin', async () => {
    const response = await app.fetch(
      new Request(`${ORIGIN}/user/application`, {
        method: 'POST',
        headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
        body: JSON.stringify(APPLICATION),
      }),
      testEnv({ ...DEV }).env,
      testContext(),
    );
    expect(response.status).toBe(200);
    const created = await response.json<{ application: { displayName: string; credentials?: unknown } }>();
    expect(created.application.displayName).toBe('Work');
    // The OAuth2 client secret never leaves the server.
    expect(JSON.stringify(created)).not.toContain('client-secret');
  });

  it('answers 415 to an XML body on a JSON surface', async () => {
    const response = await app.fetch(
      new Request(`${ORIGIN}/user/application`, {
        method: 'POST',
        headers: { Origin: ORIGIN, 'Content-Type': 'application/xml' },
        body: '<x/>',
      }),
      testEnv(DEV).env,
      testContext(),
    );
    expect(response.status).toBe(415);
  });

  it('answers a validation failure as a 400 envelope', async () => {
    const response = await app.fetch(
      new Request(`${ORIGIN}/user/application`, {
        method: 'POST',
        headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...APPLICATION, providerId: 'nope' }),
      }),
      testEnv(DEV).env,
      testContext(),
    );
    expect(response.status).toBe(400);
  });
});

describe('body ceilings', () => {
  it('answers 413 for a JSON body over 1 MiB on /user', async () => {
    const response = await app.fetch(
      new Request(`${ORIGIN}/user/application`, {
        method: 'POST',
        headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...APPLICATION, clientSecret: 'x'.repeat(1_048_576) }),
      }),
      testEnv(DEV).env,
      testContext(),
    );
    expect(response.status).toBe(413);
  });

  it('answers 413 for a DAV PUT over the resource ceiling, before authentication', async () => {
    const response = await app.fetch(
      new Request(`${ORIGIN}/dav/calendars/${DAV_APPLICATION_ID}/primary/event.ics`, {
        method: 'PUT',
        headers: { Authorization: davBasic(), 'Content-Type': 'text/calendar', 'Content-Length': String(DAV_RESOURCE_MAX_BYTES + 1) },
        body: 'x',
      }),
      testEnv().env,
      testContext(),
    );
    expect(response.status).toBe(413);
  });

  it('keeps the finer PROPFIND cap inside the DAV plane', async () => {
    const { env, database } = testEnv();
    await seedDavCredential(database);
    const response = await app.fetch(
      new Request(`${ORIGIN}/dav/`, {
        method: 'PROPFIND',
        headers: { Authorization: davBasic() },
        body: 'x'.repeat(DAV_REQUEST_BODY_MAX_BYTES + 1),
      }),
      env,
      testContext(),
    );
    expect(response.status).toBe(413);
  });
});

describe('logs never carry credentials', () => {
  it('writes neither the DAV Authorization header nor the password when a DAV request fails', async () => {
    const lines: string[] = [];
    for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const) {
      vi.spyOn(console, level).mockImplementation((...args: unknown[]) => {
        lines.push(args.map((arg) => (typeof arg === 'string' ? arg : JSON.stringify(arg))).join(' '));
      });
    }
    const { env, database } = testEnv();
    await seedDavCredential(database);
    // Make the credential lookup fail with an error whose message names the secret, to prove it is not logged.
    const failing = {
      ...env,
      DB: {
        prepare: () => {
          throw new Error(`boom ${DAV_PASSWORD} ${davBasic()}`);
        },
      },
    } as unknown as Env;

    const response = await app.fetch(
      new Request(`${ORIGIN}/dav/calendars/${DAV_APPLICATION_ID}/`, { method: 'PROPFIND', headers: { Authorization: davBasic() } }),
      failing,
      testContext(),
    );

    expect(response.status).toBe(500);
    const output = lines.join('\n');
    expect(output).toContain('DAV request failed');
    expect(output).not.toContain(DAV_PASSWORD);
    expect(output).not.toContain(davBasic());
    expect(output).not.toContain(btoa(`dav-user:${DAV_PASSWORD}`));
    await expect(response.text()).resolves.not.toContain('boom');
  });
});
