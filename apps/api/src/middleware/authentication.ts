import { accessAuth } from '@rexezuge/http/hono';
import { ConfigurationManager } from '@caldav-bridge/backend-runtime/config';
import { UserService } from '@caldav-bridge/backend-services/user';

/**
 * The signed-in surface: Cloudflare Access through the kit, mounted on `/user/*` only.
 *
 * Closed by the kit and not options here: `email_verified: false` is refused, every failure is one generic 401, and a
 * missing `ACCESS` binding is a 401, never an open door. The address is only an assertion until it is resolved to an
 * account: `resolveUserId` registers or looks it up (`UserService.upsertUser`) and publishes the account's id and its
 * *current* address, so an address change keeps working and handlers authorize on the id, never the sign-in address.
 *
 * `DEV_AUTH_EMAIL` is honoured only while `ENVIRONMENT` is on the local allow-list (`ConfigurationManager.auth`), so a
 * value promoted from `.dev.vars` cannot authenticate anyone in production.
 */
function userAuthentication() {
  return accessAuth<Env>({
    teamDomain: (env) => ConfigurationManager.auth.getTeamDomain(env),
    policyAud: (env) => ConfigurationManager.auth.getPolicyAud(env),
    devBypass: (env) => ({
      allowed: ConfigurationManager.auth.isBypassAllowed(env),
      ...(ConfigurationManager.auth.getDevAuthEmail(env) !== undefined && {
        email: ConfigurationManager.auth.getDevAuthEmail(env),
      }),
    }),
    resolveUserId: async (email, c) => {
      const account = await new UserService(c.env).upsertUser(email);
      return { id: account.id, email: account.email };
    },
  });
}

export { userAuthentication };
