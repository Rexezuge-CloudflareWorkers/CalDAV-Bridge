import type { ProviderCalendar } from '../types';
import { api } from '../lib/api';

export async function listCalendars(applicationId: string): Promise<ProviderCalendar[]> {
  return (await api.listCalendars({ query: { applicationId } })).calendars;
}
