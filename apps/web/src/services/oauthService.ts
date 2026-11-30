import { api } from '../lib/api';

export async function authorizeOAuth2(applicationId: string): Promise<string> {
  return (await api.authorizeOAuth2({ body: { applicationId } })).authorizationUrl;
}
