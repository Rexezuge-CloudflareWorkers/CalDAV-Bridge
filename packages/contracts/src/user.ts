import { defineContract, defineEndpoint } from '@rexezuge/contracts';
import { z } from 'zod';

/**
 * The signed-in account. A 200 here is the SPA's whole "authenticated" signal.
 */
const CurrentUserSchema = z.object({
  /**
  Stable account id. Survives an email address change.
  */
  userId: z.string(),
  /**
  The account's current sign-in address.
  */
  email: z.string(),
  limits: z.object({
    maxApplicationsPerUser: z.number().int(),
    maxCalDavCredentialsPerApplication: z.number().int(),
    defaultCalDavCredentialExpiryDays: z.number().int(),
  }),
});

const userContract = defineContract({
  getCurrentUser: defineEndpoint({
    method: 'GET',
    path: '/user/me',
    summary: 'The signed-in account and its limits',
    tags: ['user'],
    auth: 'access',
    response: CurrentUserSchema,
  }),
});

export { CurrentUserSchema, userContract };
