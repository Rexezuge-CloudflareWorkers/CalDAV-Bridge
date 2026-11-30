import { describe, expect, it } from 'vitest';
import { CONNECTION_METHOD_OAUTH2, PROVIDER_GOOGLE_CALENDAR } from '@caldav-bridge/shared/constants';
import {
  ApplicationIdQuerySchema,
  CreateApplicationBodySchema,
  CreateCalDavCredentialBodySchema,
  DeleteCalDavCredentialBodySchema,
  OAuth2CallbackQuerySchema,
} from '@caldav-bridge/shared/schema';

const APPLICATION_ID = '11111111-1111-4111-8111-111111111111';

describe('request input schemas', () => {
  it('validates and trims connected application bodies', () => {
    const result = CreateApplicationBodySchema.safeParse({
      displayName: ' Work Calendar ',
      providerId: PROVIDER_GOOGLE_CALENDAR,
      connectionMethod: CONNECTION_METHOD_OAUTH2,
      clientId: ' client-id ',
      clientSecret: ' client-secret ',
    });

    expect(result.success && result.data).toEqual({
      displayName: 'Work Calendar',
      providerId: PROVIDER_GOOGLE_CALENDAR,
      connectionMethod: CONNECTION_METHOD_OAUTH2,
      clientId: 'client-id',
      clientSecret: 'client-secret',
    });
  });

  it('rejects invalid provider IDs, UUIDs, and positive integer fields', () => {
    expect(
      CreateApplicationBodySchema.safeParse({
        displayName: 'Calendar',
        providerId: 'not-supported',
        connectionMethod: CONNECTION_METHOD_OAUTH2,
        clientId: 'client-id',
        clientSecret: 'client-secret',
      }).success,
    ).toBe(false);

    const expiry = CreateCalDavCredentialBodySchema.safeParse({ applicationId: APPLICATION_ID, name: 'Phone', expiresInDays: 0 });
    expect(!expiry.success && expiry.error.issues[0]?.message).toBe('expiresInDays must be positive.');

    expect(DeleteCalDavCredentialBodySchema.safeParse({ applicationId: APPLICATION_ID, credentialId: 'not-a-uuid' }).success).toBe(false);
  });

  it('validates the application id query', () => {
    expect(ApplicationIdQuerySchema.safeParse({ applicationId: APPLICATION_ID }).success).toBe(true);
    expect(ApplicationIdQuerySchema.safeParse({ applicationId: 'bad' }).success).toBe(false);
  });

  it('validates OAuth2 callback query combinations', () => {
    expect(OAuth2CallbackQuerySchema.safeParse({ code: 'code', state: 'state' }).success).toBe(true);
    expect(OAuth2CallbackQuerySchema.safeParse({ error: 'access_denied' }).success).toBe(true);
    const missingState = OAuth2CallbackQuerySchema.safeParse({ code: 'code' });
    expect(!missingState.success && missingState.error.issues[0]?.message).toBe('OAuth2 callback requires code and state.');
  });
});
