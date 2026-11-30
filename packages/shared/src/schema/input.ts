import { z } from 'zod';
import { ConnectedApplicationBaseSchema, UuidSchema, nonEmptyStringSchema, positiveIntegerBodySchema } from './common';

/**
 * The request shapes of the management API. The worker validates them through `registerContract`, and the SPA calls
 * through the same schemas (`@caldav-bridge/contracts`), so a field cannot be renamed on one side only.
 */
const CreateApplicationBodySchema = ConnectedApplicationBaseSchema;
const UpdateApplicationBodySchema = ConnectedApplicationBaseSchema.extend({ applicationId: UuidSchema });
const DeleteApplicationBodySchema = z.object({ applicationId: UuidSchema });
const OAuth2AuthorizeBodySchema = z.object({ applicationId: UuidSchema });
const ApplicationIdQuerySchema = z.object({ applicationId: UuidSchema });
const CreateCalDavCredentialBodySchema = z.object({
  applicationId: UuidSchema,
  name: nonEmptyStringSchema('name', 128),
  expiresInDays: positiveIntegerBodySchema('expiresInDays').optional(),
});
const DeleteCalDavCredentialBodySchema = z.object({
  applicationId: UuidSchema,
  credentialId: UuidSchema,
});
const OAuth2CallbackParamsSchema = z.object({ applicationId: UuidSchema });
const OAuth2CallbackQuerySchema = z
  .object({
    code: nonEmptyStringSchema('code', 4096).optional(),
    state: nonEmptyStringSchema('state', 512).optional(),
    error: nonEmptyStringSchema('error', 1024).optional(),
  })
  .refine((input): boolean => Boolean(input.error || (input.code && input.state)), 'OAuth2 callback requires code and state.');

export {
  ApplicationIdQuerySchema,
  CreateApplicationBodySchema,
  CreateCalDavCredentialBodySchema,
  DeleteApplicationBodySchema,
  DeleteCalDavCredentialBodySchema,
  OAuth2AuthorizeBodySchema,
  OAuth2CallbackParamsSchema,
  OAuth2CallbackQuerySchema,
  UpdateApplicationBodySchema,
};
