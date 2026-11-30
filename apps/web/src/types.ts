import type { ConnectedApplication } from '@caldav-bridge/contracts';

export type ProviderId = ConnectedApplication['providerId'];
export type ApplicationStatus = ConnectedApplication['status'];

export type Route = { page: 'applications' } | { page: 'connect' } | { page: 'details'; applicationId: string };

export const providerLabels: Record<ProviderId, string> = {
  'google-calendar': 'Google Calendar',
  'microsoft-outlook-calendar': 'Outlook Calendar',
};

export function parseRoute(pathname: string): Route {
  const path = pathname.replace(/\/$/, '');
  const detailsMatch = /^\/user\/apps\/([^/]+)$/.exec(path);
  if (detailsMatch?.[1]) return { page: 'details', applicationId: decodeURIComponent(detailsMatch[1]) };
  if (path === '/user/connect') return { page: 'connect' };
  return { page: 'applications' };
}

export function routePath(route: Route): string {
  if (route.page === 'connect') return '/user/connect';
  if (route.page === 'details') return `/user/apps/${encodeURIComponent(route.applicationId)}`;
  return '/user/apps';
}

export { type CalDavCredential, type CurrentUser, type ProviderCalendar, type ConnectedApplication } from '@caldav-bridge/contracts';
