import { applicationsContract, userContract } from '@caldav-bridge/contracts';
import { ApplicationService } from '@caldav-bridge/backend-services/application';
import { CalendarService } from '@caldav-bridge/backend-services/calendar';
import { CredentialService } from '@caldav-bridge/backend-services/credential';
import { OAuth2AuthorizationService } from '@caldav-bridge/backend-services/oauth2';
import { UserService } from '@caldav-bridge/backend-services/user';
import { BaseUrlUtil } from '@caldav-bridge/shared';
import type { ApiRoutes } from './types';

/**
 * The management API, as `@caldav-bridge/contracts` endpoints: the zod schemas validate the request, document it at
 * `/docs`, and type the SPA's calls. A contract endpoint answers 401 when the Access middleware did not run on its
 * path, so unmounting auth cannot open one. Handlers authorize on `AuthenticatedUserId` (the account id the kit
 * published), never on an address.
 */
function registerUserRoutes(routes: ApiRoutes): void {
  routes.registerContract(userContract, {
    getCurrentUser: async (_input, c) =>
      new UserService(c.env).getCurrentUser({ id: c.get('AuthenticatedUserId'), email: c.get('AuthenticatedUserEmailAddress') }),
  });

  routes.registerContract(applicationsContract, {
    listApplications: async (_input, c) => ({
      applications: await new ApplicationService(c.env).listApplications(c.get('AuthenticatedUserId'), BaseUrlUtil.getBaseUrl(c.req.raw)),
    }),
    createApplication: async ({ body }, c) => ({
      application: await new ApplicationService(c.env).createApplication(
        c.get('AuthenticatedUserId'),
        body,
        BaseUrlUtil.getBaseUrl(c.req.raw),
      ),
    }),
    updateApplication: async ({ body }, c) => ({
      application: await new ApplicationService(c.env).updateApplication(
        c.get('AuthenticatedUserId'),
        body.applicationId,
        body,
        BaseUrlUtil.getBaseUrl(c.req.raw),
      ),
    }),
    deleteApplication: async ({ body }, c) => {
      await new ApplicationService(c.env).deleteApplication(c.get('AuthenticatedUserId'), body.applicationId);
      return { success: true as const };
    },
    authorizeOAuth2: async ({ body }, c) => {
      const application = await new ApplicationService(c.env).requireUserApplication(c.get('AuthenticatedUserId'), body.applicationId);
      return new OAuth2AuthorizationService(c.env).createAuthorization(application, BaseUrlUtil.getBaseUrl(c.req.raw));
    },
    listCalendars: async ({ query }, c) => {
      const application = await new ApplicationService(c.env).requireUserApplication(c.get('AuthenticatedUserId'), query.applicationId);
      return { calendars: await new CalendarService(c.env).listCalendars(application) };
    },
    listCalDavCredentials: async ({ query }, c) => {
      const application = await new ApplicationService(c.env).requireUserApplication(c.get('AuthenticatedUserId'), query.applicationId);
      return { credentials: await new CredentialService(c.env).listCredentials(application.applicationId) };
    },
    createCalDavCredential: async ({ body }, c) => {
      const application = await new ApplicationService(c.env).requireUserApplication(c.get('AuthenticatedUserId'), body.applicationId);
      return new CredentialService(c.env).createCredential(application, body.name, body.expiresInDays);
    },
    deleteCalDavCredential: async ({ body }, c) => {
      const application = await new ApplicationService(c.env).requireUserApplication(c.get('AuthenticatedUserId'), body.applicationId);
      await new CredentialService(c.env).deleteCredential(application.applicationId, body.credentialId);
      return { success: true as const };
    },
  });
}

export { registerUserRoutes };
