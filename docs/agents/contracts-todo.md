# Contracts: what moved and what is left

`@caldav-bridge/contracts` holds the JSON endpoints the SPA and the worker share. The worker registers them with `registerContract` (`apps/api/src/workers/routes/UserRoutes.ts`) and the SPA calls them through `createContractClient` (`apps/web/src/lib/api.ts`).

Done (the API has ten endpoints, so all of the JSON ones moved): `GET /user/me`, the application CRUD (`GET /user/applications`, `POST|PUT|DELETE /user/application`), `POST /user/application/oauth2/authorize`, `GET /user/application/calendars`, and the CalDAV credentials (`GET /user/application/caldav-credentials`, `POST|DELETE /user/application/caldav-credential`).

## Remaining

- `GET /api/oauth2/callback/:applicationId` answers a 302 redirect, which a contract cannot declare. It is a hand-written `FamilyRoute` (`routes/OAuth2CallbackRoute.ts`).
- `/dav/*` is the CalDAV plane (custom verbs, XML bodies, `DAV:error` answers). It is registered through `routes(app, { hono })` and is not in the OpenAPI document.

Wire changes a contract brings: errors are the family `{ Exception }` envelope (they were `{ error }`), a bad body or query is a 400 from the schema before the handler runs, and the endpoints appear in `/docs`. `POST /user/application/caldav-credential` still answers 200 (it is not a 201 change).
