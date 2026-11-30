import type { CalDavCredential } from '../types';
import { api } from '../lib/api';

export async function listCredentials(applicationId: string): Promise<CalDavCredential[]> {
  return (await api.listCalDavCredentials({ query: { applicationId } })).credentials;
}

/**
 * Issue a CalDAV credential.
 *
 * `expiresInDays` is optional and omitted rather than sent as a value when
 * unset, so the API applies its own configured default -- which is the limit the
 * operator chose, and is the one the UI has no way to know.
 */
export async function createCredential(
  applicationId: string,
  name: string,
  expiresInDays?: number,
): Promise<{ password: string; metadata: CalDavCredential }> {
  return api.createCalDavCredential({ body: { applicationId, name, ...(expiresInDays !== undefined && { expiresInDays }) } });
}

export async function deleteCredential(applicationId: string, credentialId: string): Promise<void> {
  await api.deleteCalDavCredential({ body: { applicationId, credentialId } });
}
