import type { RawRoutes } from '@rexezuge/http/hono';

/**
 * What a route module receives from `createApiApp`'s `routes(app, raw)`: `registerContract` already bound to the app's
 * own `Env`, and `hono`, the raw router for what chanfana cannot express (custom verbs, a redirect route).
 */
type ApiRoutes = RawRoutes<Env>;

export type { ApiRoutes };
