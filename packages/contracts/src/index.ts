import { defineContract } from '@rexezuge/contracts';
import type { z } from 'zod';
import type { CalDavCredentialSchema, ConnectedApplicationSchema, ProviderCalendarSchema } from './applications';
import type { CurrentUserSchema } from './user';
import { applicationsContract } from './applications';
import { userContract } from './user';

export { applicationsContract, CalDavCredentialSchema, ConnectedApplicationSchema, ProviderCalendarSchema } from './applications';
export { CurrentUserSchema, userContract } from './user';

/**
 * Everything the SPA calls through `createContractClient`. The OAuth2 callback (a browser redirect) and the CalDAV plane
 * (XML) are not JSON endpoints and stay hand-written.
 */
export const apiContract = defineContract({ ...userContract, ...applicationsContract });

export type CurrentUser = z.infer<typeof CurrentUserSchema>;
export type ConnectedApplication = z.infer<typeof ConnectedApplicationSchema>;
export type CalDavCredential = z.infer<typeof CalDavCredentialSchema>;
export type ProviderCalendar = z.infer<typeof ProviderCalendarSchema>;
