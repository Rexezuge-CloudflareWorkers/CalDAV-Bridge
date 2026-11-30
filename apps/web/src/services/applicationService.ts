import type { ConnectedApplication, ProviderId } from '../types';
import { api } from '../lib/api';

export async function listApplications(): Promise<ConnectedApplication[]> {
  return (await api.listApplications()).applications;
}

export async function createApplication(input: {
  displayName: string;
  providerId: ProviderId;
  clientId: string;
  clientSecret: string;
}): Promise<ConnectedApplication> {
  return (await api.createApplication({ body: { ...input, connectionMethod: 'oauth2' } })).application;
}
