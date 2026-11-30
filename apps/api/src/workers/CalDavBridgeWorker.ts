import { isD1DailyLimitError, openSession, readBookmark, withBookmark } from '@rexezuge/d1';
import { DEFAULT_ALLOWED_METHODS, errorDocument } from '@rexezuge/http';
import { createApiApp } from '@rexezuge/http/hono';
import type { ApiApp } from '@rexezuge/http/hono';
import { AbstractEntrypointWorker, createLogger } from '@rexezuge/runtime';
import { DavResponseBuilder } from '@caldav-bridge/backend-services/calendar';
import { ConfigurationManager } from '@caldav-bridge/backend-runtime/config';
import { RetryAfterError } from '@caldav-bridge/shared';
import { DAV_RESOURCE_MAX_BYTES } from '@caldav-bridge/shared/constants';
import { SPA_HTML } from '@/generated/spa-shell';
import { userAuthentication } from '@/middleware';
import { serveDav } from './DavHandler';
import { OAuth2CallbackRoute } from './routes/OAuth2CallbackRoute';
import { registerUserRoutes } from './routes/UserRoutes';

/**
 * The ceiling for every JSON body. Only the CalDAV plane takes more (an iCalendar `PUT`).
 */
const DEFAULT_MAX_BODY_BYTES = 1_048_576;

/**
 * The methods the CalDAV plane answers beside the family's JSON verbs. Any other WebDAV verb (MKCOL, PROPPATCH, COPY,
 * MOVE, LOCK, MKCALENDAR ...) is refused with a 405 that lists exactly these in `Allow`.
 */
const DAV_METHODS: readonly string[] = ['PROPFIND', 'REPORT'];

/**
 * True for the CalDAV plane: `/dav` and everything under it.
 */
function isDavPath(path: string): boolean {
  return path === '/dav' || path.startsWith('/dav/');
}

/**
 * Builds the application.
 *
 * ### Route surfaces
 *
 * - **`/user/*`** is the human surface behind Cloudflare Access: the contract endpoints and the SPA shell, with the
 *   kit's origin guard (a mutation with neither `Origin` nor `Referer` is rejected), content-type guard and body ceiling.
 * - **`/dav/*`** is the CalDAV plane. It authenticates with a CalDAV app password (HTTP Basic), not an ambient cookie, so
 *   CSRF does not apply; the origin and content-type guards only cover `/user/*` and `/api/*`, which is why no
 *   `exclude` is needed for its XML bodies. The custom verbs register through `hono.on`, behind every kit guard.
 * - **`/api/oauth2/callback/:applicationId`** is public, secured by one-time state and PKCE.
 */
function createCalDavBridgeApp(): ApiApp<Env> {
  return createApiApp<Env>({
    logger: (env) => createLogger('api', 'Rexezuge-CloudflareWorkers/CalDAV-Bridge', env),
    // The CalDAV plane answers calendar data behind a credential, so it is never cached either.
    sensitivePaths: ['/user/', '/api/', '/dav/', '/dav', '/docs', '/openapi.json'],
    docs: { info: { title: 'CalDAV Bridge', version: '1' } },
    hardening: {
      methods: [...DEFAULT_ALLOWED_METHODS, ...DAV_METHODS],
      maxBodyBytes: { default: DEFAULT_MAX_BODY_BYTES, paths: [{ match: '/dav/*', maxBytes: DAV_RESOURCE_MAX_BYTES }] },
    },
    d1: { binding: 'DB', bookmarks: { openSession, readBookmark, withBookmark }, paths: ['/user/*', '/api/*'] },
    errors: {
      dailyLimit: isD1DailyLimitError,
      // A provider throttle carries its `Retry-After` through to the client that has to retry.
      headers: (_status, error) => (error instanceof RetryAfterError ? error.headers : {}),
      // A CalDAV client parses `DAV:error` XML (RFC 4918 section 16), so a rejection the kit answers on the DAV plane (405,
      // 413, 429, the error boundary) is XML too. The kit owns the status, `Allow`, `Retry-After` and security headers; the
      // message is the kit's redacted, already-exposable one. `/user/*` and `/api/*` keep the JSON envelope.
      shapes: [{ match: isDavPath, toBody: (error) => errorDocument(DavResponseBuilder.errorBody(error.message), 'application/xml') }],
    },
    auth: {
      '/user/*': userAuthentication(),
      // The generated OpenAPI document describes the management surface; it is no more public than that surface.
      '/docs': userAuthentication(),
      '/openapi.json': userAuthentication(),
    },
    rateLimits: [
      { path: '/user/*', keyPrefix: 'user', windowMs: 60_000, max: 300 },
      // Before authentication, so a password-guessing or callback-flooding client is throttled before it spends D1.
      { path: '/api/oauth2/callback/*', keyPrefix: 'oauth2-callback', windowMs: 60_000, max: 30, key: 'ip' },
      { path: '/dav/*', keyPrefix: 'dav', windowMs: 60_000, max: 600, key: 'ip' },
    ],
    routes: (app, raw) => {
      const { hono } = raw;
      hono.get('/', (c) => c.redirect('/user/'));
      hono.get('/.well-known/caldav', (c) => c.redirect('/dav/', 301));

      registerUserRoutes(raw);
      app.get('/api/oauth2/callback/:applicationId', OAuth2CallbackRoute);

      hono.on(['GET', 'HEAD', 'PUT', 'DELETE', 'OPTIONS', ...DAV_METHODS, 'POST', 'PATCH'], ['/dav', '/dav/*'], (c) =>
        serveDav(c.req.raw, c.env, c.get('logger')),
      );

      hono.get('/user/*', (c) => (ConfigurationManager.getServeSpaFromWorker(c.env) ? c.html(SPA_HTML) : c.notFound()));
    },
  });
}

class CalDavBridgeWorker extends AbstractEntrypointWorker {
  private readonly app: ApiApp<Env> = createCalDavBridgeApp();

  protected onRequest(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    return Promise.resolve(this.app.fetch(request, env, ctx));
  }

  /**
   * The kit's default `onScheduled` forwards each tick to `CRON_TASKS`'s `global` instance.
   */
  protected cronTasksNamespace(env: Env): DurableObjectNamespace {
    return env.CRON_TASKS;
  }
}

export { CalDavBridgeWorker, createCalDavBridgeApp };
