import { FamilyRoute } from '@rexezuge/http/hono';
import type { FamilyContext, RouteResult } from '@rexezuge/http/hono';
import { errorResponses } from '@rexezuge/http';
import type { ValidatedData } from 'chanfana';
import { OAuth2AuthorizationService } from '@caldav-bridge/backend-services/oauth2';
import { OAuth2CallbackParamsSchema, OAuth2CallbackQuerySchema } from '@caldav-bridge/shared/schema';

const OAuth2CallbackSchema = {
  tags: ['oauth2'],
  summary: 'The provider OAuth2 redirect target',
  request: { params: OAuth2CallbackParamsSchema, query: OAuth2CallbackQuerySchema },
  responses: {
    '302': { description: 'Redirect back to the management UI' },
    ...errorResponses({ 400: 'Invalid callback' }),
  },
};

/**
 * `GET /api/oauth2/callback/:applicationId`: public (the provider redirects the browser here), secured by the one-time
 * state and PKCE verifier, not by a session. It answers a redirect, which a contract cannot declare, so it is a
 * hand-written route on the kit's `FamilyRoute`.
 */
class OAuth2CallbackRoute extends FamilyRoute<typeof OAuth2CallbackSchema, Env> {
  public override schema = OAuth2CallbackSchema;

  protected async handleRequest(input: ValidatedData<typeof OAuth2CallbackSchema>, c: FamilyContext<Env>): Promise<RouteResult<never>> {
    const { code, state, error } = input.query;
    const result = await new OAuth2AuthorizationService(c.env).completeCallback(
      input.params.applicationId,
      code ?? null,
      state ?? null,
      error ?? null,
    );
    return new Response(null, { status: 302, headers: { Location: result.redirect } });
  }
}

export { OAuth2CallbackRoute };
