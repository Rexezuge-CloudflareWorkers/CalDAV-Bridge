import { CalDavCredentialDAO } from '@caldav-bridge/backend-data/dao';
import {
  BadRequestError,
  MethodNotAllowedError,
  NotFoundError,
  NotImplementedError,
  PreconditionFailedError,
  ServiceError,
  UnauthorizedError,
  UnsupportedMediaTypeError,
} from '@rexezuge/errors';
import { ApplicationService } from '@caldav-bridge/backend-services/application';
import {
  DavPathUtil,
  DavRequestParser,
  DavResponseBuilder,
  ICalendarUtil,
  eventEtag,
  ifMatchMatches,
} from '@caldav-bridge/backend-services/calendar';
import { CalDavCredentialUtil, RetryAfterError } from '@caldav-bridge/shared';
import { DAV_MULTIGET_MAX_HREFS } from '@caldav-bridge/shared/constants';
import type { CalendarEvent, ConnectedApplication } from '@caldav-bridge/shared/model';
import { DavRequestContext, readDavBody } from './DavRequestContext';

/**
 * The CalDAV plane (`/dav/*`): PROPFIND, REPORT, GET/HEAD, PUT and DELETE on calendar objects.
 *
 * Authentication is HTTP Basic with a generated CalDAV app password, not a cookie, so the CSRF guards (origin,
 * content type) are not mounted on this plane: they only cover `/user/*` and `/api/*`. The size ceiling, the method
 * allow-list and the rate limit are the kit's; the finer per-method body caps stay in `readDavBody`.
 */
class DavHandler {
  public async handle(request: Request, env: Env): Promise<Response> {
    if (request.method === 'OPTIONS') return DavResponseBuilder.options();
    // The body is read, and bounded, before authentication on purpose: an
    // oversized body is refused on its own merits, so an unauthenticated caller
    // cannot make this server buffer one.
    const body = await readDavBody(request);
    const path = DavPathUtil.parsePath(new URL(request.url).pathname);
    if (path.resource === 'invalid') throw new BadRequestError('Malformed CalDAV request path.');
    if (path.resource === 'unknown') return DavResponseBuilder.notFound(new URL(request.url).pathname);
    const application = await this.authenticateDav(request, env, path.applicationId);
    const context = DavRequestContext.resolve(request, env, application, path, body);

    if (request.method === 'PROPFIND') return this.handleDavPropfind(context);
    if (request.method === 'REPORT') return this.handleDavReport(context);
    if (path.resource !== 'object') throw new MethodNotAllowedError('Unsupported CalDAV method for this resource.');

    if (request.method === 'GET' || request.method === 'HEAD') return this.handleDavGet(context);
    if (request.method === 'PUT') return this.handleDavPut(context);
    if (request.method === 'DELETE') return this.handleDavDelete(context);
    throw new MethodNotAllowedError('Unsupported CalDAV method.');
  }

  private async handleDavGet(context: DavRequestContext): Promise<Response> {
    const event = await this.requireDavObject(context, (application, accessToken) =>
      context.calendarService.getDavObject(
        application,
        accessToken,
        context.mappingDAO,
        requireCalendarId(context),
        requireObjectHref(context),
      ),
    );
    if (context.request.method === 'HEAD') return DavResponseBuilder.headCalendarResponse(event);
    return DavResponseBuilder.textCalendarResponse(ICalendarUtil.toICS(event), event.etag || event.uid);
  }

  private async handleDavPut(context: DavRequestContext): Promise<Response> {
    const calendarId = requireCalendarId(context);
    const objectHref = requireObjectHref(context);
    const { application, mappingDAO } = context;
    const accessToken = await this.requireWritableObject(context, calendarId);
    // RFC 4918 §9.7.1. Clients that send no Content-Type are common enough to
    // accept, but one that names a different type is telling us it is not
    // sending a calendar object, and the body is about to become a real event.
    const contentType = context.request.headers.get('Content-Type')?.split(';', 1)[0]?.trim().toLowerCase();
    if (contentType && contentType !== 'text/calendar') throw new UnsupportedMediaTypeError(`Unsupported media type: ${contentType}.`);

    const mapping = await mappingDAO.getByHref(context.applicationId, calendarId, objectHref);
    const live = mapping?.deletedAt ? undefined : mapping;
    if (context.request.headers.get('If-None-Match')?.trim() === '*' && live)
      throw new PreconditionFailedError('Calendar object already exists.');
    if (!ifMatchMatches(context.request.headers.get('If-Match'), live?.etag || undefined))
      throw new PreconditionFailedError('Calendar object ETag does not match.');
    // `fromICS` throws on anything that is not a single well-formed VEVENT, so a
    // malformed body is rejected before it can reach the provider calendar.
    const event = ICalendarUtil.fromICS(context.body, live?.uid || crypto.randomUUID());
    // The stored etag rides along so the provider can reject the write if the
    // object changed in its own UI since this bridge last saw it.
    const saved = await context.calendarService.upsertEvent(
      application,
      accessToken,
      calendarId,
      event,
      live?.providerEventId,
      live?.etag ?? undefined,
    );
    await mappingDAO.upsert(context.applicationId, calendarId, objectHref, saved.id || event.uid, saved.uid, saved.etag);
    return new Response(null, {
      status: live ? 204 : 201,
      headers: { ETag: eventEtag(saved), Location: new URL(context.request.url).pathname },
    });
  }

  private async handleDavDelete(context: DavRequestContext): Promise<Response> {
    const calendarId = requireCalendarId(context);
    const objectHref = requireObjectHref(context);
    const accessToken = await this.requireWritableObject(context, calendarId);
    const mapping = await context.mappingDAO.getByHref(context.applicationId, calendarId, objectHref);
    if (!ifMatchMatches(context.request.headers.get('If-Match'), mapping?.etag || undefined))
      throw new PreconditionFailedError('Calendar object ETag does not match.');
    // With no mapping there is no object here to delete, so this is a `404` per
    // RFC 4918 §9.6.1 rather than a `204`. Deriving a provider id from the
    // client-supplied href would also issue a delete the bridge has no record of
    // having created.
    if (!mapping || mapping.deletedAt) throw new NotFoundError('Calendar object was not found.');
    await context.calendarService.deleteEvent(context.application, accessToken, calendarId, mapping.providerEventId);
    await context.mappingDAO.markDeletedByHref(context.applicationId, calendarId, objectHref);
    return new Response(null, { status: 204 });
  }

  /**
  Assert the calendar is writable, then hand back a token for the write itself.
  */
  private async requireWritableObject(context: DavRequestContext, calendarId: string): Promise<string> {
    const accessToken = await context.accessToken();
    await context.calendarService.requireWritableCalendar(context.application, accessToken, calendarId);
    return accessToken;
  }

  private async requireDavObject<T>(
    context: DavRequestContext,
    resolve: (application: ConnectedApplication, accessToken: string) => Promise<T>,
  ): Promise<T> {
    return resolve(context.application, await context.accessToken());
  }

  private async handleDavPropfind(context: DavRequestContext): Promise<Response> {
    const propfind = DavRequestParser.parsePropfind(context.body);
    const depth = DavRequestParser.parseDepth(context.request.headers.get('Depth'));
    const { application, applicationId, path, mappingDAO } = context;

    if (path.resource === 'root') return DavResponseBuilder.propfindRoot(applicationId, propfind);
    if (path.resource === 'principal') return DavResponseBuilder.propfindPrincipal(applicationId, propfind);

    if (path.resource === 'calendarHome') {
      const calendars = depth > 0 ? await context.calendarService.listCalendars(application) : [];
      return DavResponseBuilder.propfindCalendarHome(applicationId, calendars, propfind, depth);
    }
    if (path.resource === 'calendar' && context.calendarId) {
      const accessToken = await context.accessToken();
      const calendar = await context.calendarService.requireCalendar(application, accessToken, context.calendarId);
      const shouldFetchObjects = depth > 0 || this.propfindNeedsCalendarObjects(propfind);
      const events = shouldFetchObjects ? await context.calendarService.listEvents(application, accessToken, context.calendarId) : [];
      // The token must be the state the objects below were read at. Taking it
      // from the sync itself keeps the two in agreement, where a second read
      // could hand back a version newer than the objects just serialised.
      const synced = shouldFetchObjects
        ? await context.calendarService.syncProviderSnapshot(mappingDAO, applicationId, context.calendarId, events)
        : { live: [], deleted: [], syncVersion: await mappingDAO.getMaxSyncVersion(applicationId, context.calendarId) };
      return DavResponseBuilder.propfindCalendar(
        applicationId,
        calendar,
        propfind,
        depth,
        [...synced.live, ...synced.deleted],
        DavPathUtil.syncToken(applicationId, context.calendarId, synced.syncVersion),
      );
    }
    if (path.resource === 'object' && context.calendarId && context.objectHref) {
      const event = await context.calendarService.getDavObject(
        application,
        await context.accessToken(),
        mappingDAO,
        context.calendarId,
        context.objectHref,
      );
      return DavResponseBuilder.propfindObject(applicationId, context.calendarId, context.objectHref, event, propfind);
    }
    return DavResponseBuilder.notFound(new URL(context.request.url).pathname);
  }

  private async handleDavReport(context: DavRequestContext): Promise<Response> {
    const calendarId = requireCalendarId(context);
    const { application, applicationId, mappingDAO } = context;
    if (context.path.resource !== 'calendar') throw new MethodNotAllowedError('CalDAV reports are only supported on calendar collections.');
    const report = DavRequestParser.parseReport(context.body);
    if (report.type !== 'calendar-query' && report.type !== 'calendar-multiget' && report.type !== 'sync-collection')
      // RFC 4791 §7.1: an unsupported report is `501`, not `400`. `400` tells the
      // client its body was malformed, which sends it looking for a syntax error
      // in a request the server simply does not implement.
      throw new NotImplementedError('Unsupported CalDAV report.');

    const accessToken = await context.accessToken();

    if (report.type === 'calendar-query') {
      // RFC 4791 §7.8: a server that cannot evaluate a filter must not answer
      // with results that do not match it. Returning the events it can see would
      // be a confident wrong answer, so the client is told to re-provision.
      if (report.unsupportedFilter) return DavResponseBuilder.invalidFilter(report.unsupportedFilter);
      const events = await context.calendarService.listEvents(application, accessToken, calendarId, report.timeRange);
      const isFullSnapshot = !report.timeRange?.start && !report.timeRange?.end;
      // A time-ranged query returns a subset, so treating what is absent from it
      // as deleted would tombstone the whole rest of the calendar. Only a full
      // snapshot is allowed to conclude anything from an absence.
      const synced = isFullSnapshot
        ? await context.calendarService.syncProviderSnapshot(mappingDAO, applicationId, calendarId, events)
        : { live: events.map((event) => ({ href: ICalendarUtil.eventHref(event), event })), deleted: [] };
      return DavResponseBuilder.calendarObjectReport(applicationId, calendarId, [...synced.live, ...synced.deleted], report.properties);
    }

    if (report.type === 'sync-collection') {
      // The token must belong to this collection. Accepting a foreign one let a
      // client (or anyone who read a token from a log) jump the cursor and skip
      // changes; accepting a corrupt one returned the whole collection with no
      // signal that the client must start over.
      const token = DavPathUtil.parseSyncToken(report.syncToken, applicationId, calendarId);
      if ('invalid' in token) return DavResponseBuilder.invalidSyncToken();
      const events = await context.calendarService.listEvents(application, accessToken, calendarId);
      const synced = await context.calendarService.syncProviderSnapshot(mappingDAO, applicationId, calendarId, events);
      // Capture the ceiling, then report exactly the window that was captured.
      // Selecting "everything since the client's token" and reading the maximum
      // afterwards would report a window that had already closed: a write
      // landing in between carries a version at or below the returned token
      // while being absent from the results, and the next request asks for
      // `> token`, so the client is never sent that object again.
      const through = Math.max(synced.syncVersion, token.version);
      const changedMappings = await mappingDAO.listChangedBetween(applicationId, calendarId, token.version, through);
      const eventByProviderId = new Map(events.map((event) => [event.id || event.uid, event]));
      return DavResponseBuilder.syncCollectionReport(
        applicationId,
        calendarId,
        context.calendarService.mappingsToReportResults(changedMappings, eventByProviderId),
        report.properties,
        DavPathUtil.syncToken(applicationId, calendarId, through),
      );
    }

    return this.handleDavMultiget(context, report, calendarId, accessToken);
  }

  /**
   * A `calendar-multiget`: one result per requested href, live or a `404`.
   *
   * A href the client cannot have meant -- one that does not resolve into this
   * collection -- is reported as missing rather than looked up, so a foreign
   * path cannot be used to probe for objects.
   */
  private async handleDavMultiget(
    context: DavRequestContext,
    report: { hrefs: string[]; properties: string[] },
    calendarId: string,
    accessToken: string,
  ): Promise<Response> {
    const { application, applicationId, mappingDAO } = context;
    const results: Array<{ href: string; event?: CalendarEvent; status?: number }> = [];
    // Each href costs a provider round-trip, so the list is bounded rather than
    // allowing one request to drive unbounded serial calls to the provider.
    for (const href of report.hrefs.slice(0, DAV_MULTIGET_MAX_HREFS)) {
      const objectHref = DavPathUtil.objectHrefFromDavHref(href, applicationId, calendarId);
      if (!objectHref) {
        results.push({ href, status: 404 });
        continue;
      }
      try {
        results.push({
          href: objectHref,
          event: await context.calendarService.getDavObject(application, accessToken, mappingDAO, calendarId, objectHref),
        });
      } catch (error) {
        // A single missing object must not fail the whole multiget; anything
        // else is a real failure and propagates.
        if (error instanceof ServiceError && error.status === 404) results.push({ href: objectHref, status: 404 });
        else throw error;
      }
    }
    return DavResponseBuilder.calendarObjectReport(applicationId, calendarId, results, report.properties);
  }

  private propfindNeedsCalendarObjects(propfind: ReturnType<typeof DavRequestParser.parsePropfind>): boolean {
    return (
      propfind.mode === 'allprop' ||
      (propfind.mode === 'prop' && (propfind.properties.includes('getctag') || propfind.properties.includes('sync-token')))
    );
  }

  private async authenticateDav(request: Request, env: Env, applicationId?: string): Promise<ConnectedApplication> {
    const authorization = request.headers.get('Authorization') || '';
    if (!authorization.startsWith('Basic ')) return unauthorizedDav();
    let decoded = '';
    try {
      decoded = atob(authorization.slice('Basic '.length));
    } catch {
      return unauthorizedDav();
    }
    const separatorIndex = decoded.indexOf(':');
    const username = separatorIndex === -1 ? '' : decoded.slice(0, separatorIndex);
    const password = separatorIndex === -1 ? '' : decoded.slice(separatorIndex + 1);
    if (!username || !password) return unauthorizedDav();
    const credentialDAO = new CalDavCredentialDAO(env.DB);
    const credential = await credentialDAO.getByUsernameAndHash(username, await CalDavCredentialUtil.hashPassword(password), true);
    if (!credential || (applicationId && credential.applicationId !== applicationId)) return unauthorizedDav();
    await credentialDAO.updateLastUsed(credential.credentialId);
    const application = await new ApplicationService(env).getApplicationById(credential.applicationId);
    if (!application) return unauthorizedDav();
    return application;
  }
}

/**
 * The calendar this request addresses.
 *
 * Reached only after routing has established that the path names an object or a
 * collection, so the absence here is a routing mistake rather than a client one.
 */
function requireCalendarId(context: DavRequestContext): string {
  if (!context.calendarId) throw new MethodNotAllowedError('Unsupported CalDAV method for this resource.');
  return context.calendarId;
}

function requireObjectHref(context: DavRequestContext): string {
  if (!context.objectHref) throw new MethodNotAllowedError('Unsupported CalDAV method for this resource.');
  return context.objectHref;
}

function unauthorizedDav(): never {
  throw new UnauthorizedError('Valid CalDAV credentials are required.');
}

/**
 * Serve one DAV request, answering a failure in the CalDAV dialect (a `DAV:error` XML body) rather than the kit's JSON
 * envelope: clients parse XML on this plane. The 5xx detail (schema, table and provider text) is never returned, and the
 * log line carries only the status and the error's class name, never the caught value, its message or the request's
 * `Authorization` header.
 */
async function serveDav(request: Request, env: Env, logger: { error(...args: unknown[]): void }): Promise<Response> {
  try {
    return await new DavHandler().handle(request, env);
  } catch (error) {
    const status = error instanceof ServiceError ? error.status : 500;
    const headers = error instanceof RetryAfterError ? error.headers : undefined;
    if (status >= 500) {
      logger.error('DAV request failed', { status, errorName: error instanceof Error ? error.name : typeof error });
      return DavResponseBuilder.davError(status, 'The server encountered an internal error.', headers);
    }
    return DavResponseBuilder.davError(status, error instanceof Error ? error.message : 'Internal server error.', headers);
  }
}

export { DavHandler, serveDav };
