import { createApiClient, createContractClient } from '@rexezuge/web';
import { apiContract } from '@caldav-bridge/contracts';

/**
 * The SPA's one transport: same-origin, cookies only, no token in JavaScript. Errors are `ServiceError`s decoded from the
 * family `{ Exception: { Type, Message } }` envelope (an Access login page or a proxy body decodes to a status-only
 * error), so a component branches on `error.status` and shows `error.message`.
 *
 * The client keeps the D1 session bookmark: it stores the `x-d1-bookmark` the worker answers and sends it back, so a read
 * right after a write sees that write.
 */
export const apiClient = createApiClient((input, init) => fetch(input, init));

/**
 * The typed call for every contract endpoint (`/user/me`, applications, calendars, credentials).
 */
export const api = createContractClient(apiContract, { apiClient });
