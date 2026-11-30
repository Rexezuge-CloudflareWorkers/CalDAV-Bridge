import { defineContract, defineEndpoint } from '@rexezuge/contracts';
import { z } from 'zod';
import {
  ApplicationIdQuerySchema,
  CreateApplicationBodySchema,
  CreateCalDavCredentialBodySchema,
  DeleteApplicationBodySchema,
  DeleteCalDavCredentialBodySchema,
  OAuth2AuthorizeBodySchema,
  UpdateApplicationBodySchema,
} from '@caldav-bridge/shared/schema';

const ProviderIdSchema = z.enum(['google-calendar', 'microsoft-outlook-calendar']);

/**
 * A connected application as the API presents it. Never carries the OAuth2 credentials.
 */
const ConnectedApplicationSchema = z.object({
  applicationId: z.string(),
  userId: z.string(),
  providerEmail: z.string().nullable().optional(),
  displayName: z.string(),
  providerId: ProviderIdSchema,
  connectionMethod: z.literal('oauth2'),
  status: z.enum(['draft', 'connected', 'error']),
  oauth2RedirectUri: z.string().optional(),
  caldavBaseUrl: z.string().optional(),
  calendarCount: z.number().int().optional(),
  credentialCount: z.number().int().optional(),
  lastError: z.string().nullable().optional(),
  createdAt: z.number(),
  updatedAt: z.number(),
});

const ProviderCalendarSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().optional(),
  timeZone: z.string().optional(),
  readOnly: z.boolean().optional(),
  etag: z.string().optional(),
});

/**
 * A CalDAV app password's metadata. The password itself is shown once, on creation, and never stored.
 */
const CalDavCredentialSchema = z.object({
  credentialId: z.string(),
  applicationId: z.string(),
  name: z.string(),
  username: z.string(),
  passwordPrefix: z.string(),
  passwordLastFour: z.string(),
  createdAt: z.number(),
  expiresAt: z.number(),
  lastUsedAt: z.number().nullable().optional(),
});

const SuccessSchema = z.object({ success: z.literal(true) });

const applicationsContract = defineContract({
  listApplications: defineEndpoint({
    method: 'GET',
    path: '/user/applications',
    summary: 'List the caller’s connected applications',
    tags: ['applications'],
    auth: 'access',
    response: z.object({ applications: z.array(ConnectedApplicationSchema) }),
  }),
  createApplication: defineEndpoint({
    method: 'POST',
    path: '/user/application',
    summary: 'Create a connected application',
    tags: ['applications'],
    auth: 'access',
    body: CreateApplicationBodySchema,
    response: z.object({ application: ConnectedApplicationSchema }),
  }),
  updateApplication: defineEndpoint({
    method: 'PUT',
    path: '/user/application',
    summary: 'Update a connected application',
    tags: ['applications'],
    auth: 'access',
    body: UpdateApplicationBodySchema,
    response: z.object({ application: ConnectedApplicationSchema }),
    errors: { 404: 'No such application' },
  }),
  deleteApplication: defineEndpoint({
    method: 'DELETE',
    path: '/user/application',
    summary: 'Delete a connected application',
    tags: ['applications'],
    auth: 'access',
    body: DeleteApplicationBodySchema,
    response: SuccessSchema,
    errors: { 404: 'No such application' },
  }),
  authorizeOAuth2: defineEndpoint({
    method: 'POST',
    path: '/user/application/oauth2/authorize',
    summary: 'Start the provider OAuth2 authorization',
    tags: ['applications'],
    auth: 'access',
    body: OAuth2AuthorizeBodySchema,
    response: z.object({ authorizationUrl: z.string(), redirectUri: z.string(), expiresAt: z.number() }),
    errors: { 404: 'No such application' },
  }),
  listCalendars: defineEndpoint({
    method: 'GET',
    path: '/user/application/calendars',
    summary: 'List the provider calendars of an application',
    tags: ['applications'],
    auth: 'access',
    query: ApplicationIdQuerySchema,
    response: z.object({ calendars: z.array(ProviderCalendarSchema) }),
    errors: { 404: 'No such application' },
  }),
  listCalDavCredentials: defineEndpoint({
    method: 'GET',
    path: '/user/application/caldav-credentials',
    summary: 'List the CalDAV credentials of an application',
    tags: ['credentials'],
    auth: 'access',
    query: ApplicationIdQuerySchema,
    response: z.object({ credentials: z.array(CalDavCredentialSchema) }),
    errors: { 404: 'No such application' },
  }),
  createCalDavCredential: defineEndpoint({
    method: 'POST',
    path: '/user/application/caldav-credential',
    summary: 'Issue a CalDAV app password',
    tags: ['credentials'],
    auth: 'access',
    body: CreateCalDavCredentialBodySchema,
    response: z.object({ password: z.string(), metadata: CalDavCredentialSchema }),
    errors: { 404: 'No such application' },
  }),
  deleteCalDavCredential: defineEndpoint({
    method: 'DELETE',
    path: '/user/application/caldav-credential',
    summary: 'Revoke a CalDAV app password',
    tags: ['credentials'],
    auth: 'access',
    body: DeleteCalDavCredentialBodySchema,
    response: SuccessSchema,
    errors: { 404: 'No such application' },
  }),
});

export { applicationsContract, CalDavCredentialSchema, ConnectedApplicationSchema, ProviderCalendarSchema };
