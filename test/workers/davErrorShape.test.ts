import { describe, expect, it } from 'vitest';
import { DavResponseBuilder } from '@caldav-bridge/backend-services/calendar';
import { DAV_RESOURCE_MAX_BYTES } from '@caldav-bridge/shared/constants';
import { createCalDavBridgeApp } from '@/workers';
import { DAV_APPLICATION_ID, davBasic, testContext, testEnv } from '../helpers/worker';

/**
 * Every error on the CalDAV plane is a `DAV:error` document (RFC 4918 section 16), including the rejections the kit
 * answers itself; `/user/*` keeps the JSON envelope.
 */
const ORIGIN = 'https://bridge.example.test';
const app = createCalDavBridgeApp();

/**
 * No DOM parser runs in the worker pool, so the document is held to its exact grammar: the prolog, a `D:error` root in
 * the `DAV:` namespace, and one `D:responsedescription` whose text carries no raw markup.
 */
const DAV_ERROR =
  /^<\?xml version="1\.0" encoding="utf-8"\?><D:error xmlns:D="DAV:"><D:responsedescription>([^<>]*)<\/D:responsedescription><\/D:error>$/;

function parseDavError(text: string): string {
  const match = DAV_ERROR.exec(text);
  expect(match, text).not.toBeNull();
  return (match?.[1] ?? '').replaceAll('&quot;', '"').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&');
}

describe('DAV error bodies', () => {
  it('answers a kit 405 (an unsupported verb) as DAV:error XML, keeping Allow and nosniff', async () => {
    const response = await app.fetch(new Request(`${ORIGIN}/dav/`, { method: 'MKCOL' }), testEnv().env, testContext());
    expect(response.status).toBe(405);
    expect(response.headers.get('Content-Type')).toContain('application/xml');
    expect(response.headers.get('Allow')).toContain('PROPFIND');
    expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
    parseDavError(await response.text());
  });

  it('answers a kit 413 (a PUT over the ceiling) as DAV:error XML', async () => {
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
    expect(response.headers.get('Content-Type')).toContain('application/xml');
    parseDavError(await response.text());
  });

  it('answers a thrown domain error (401) as DAV:error XML with the Basic challenge', async () => {
    const response = await app.fetch(new Request(`${ORIGIN}/dav/`, { method: 'PROPFIND' }), testEnv().env, testContext());
    expect(response.status).toBe(401);
    expect(response.headers.get('WWW-Authenticate')).toContain('Basic');
    expect(response.headers.get('Content-Type')).toContain('application/xml');
    parseDavError(await response.text());
  });

  it('answers the bare /dav path in the same dialect', async () => {
    const response = await app.fetch(new Request(`${ORIGIN}/dav`, { method: 'MKCOL' }), testEnv().env, testContext());
    expect(response.status).toBe(405);
    expect(response.headers.get('Content-Type')).toContain('application/xml');
    parseDavError(await response.text());
  });

  it('keeps /user errors on the JSON envelope', async () => {
    const response = await app.fetch(
      new Request(`${ORIGIN}/user/application`, {
        method: 'POST',
        headers: { Origin: ORIGIN, 'Content-Type': 'application/xml' },
        body: '<x/>',
      }),
      testEnv({ ENVIRONMENT: 'test', DEV_AUTH_EMAIL: 'dev@example.test' }).env,
      testContext(),
    );
    expect(response.status).toBe(415);
    expect(response.headers.get('Content-Type')).toContain('application/json');
    await expect(response.json()).resolves.toMatchObject({ Exception: { Type: expect.any(String) } });
  });

  it('escapes injected markup in a message', () => {
    const hostile = `</D:responsedescription><script>alert('x')</script> & "q"`;
    const body = DavResponseBuilder.errorBody(hostile);
    expect(body).not.toContain('<script>');
    expect(parseDavError(body)).toBe(hostile);
  });
});
