interface ProviderCalendar {
  id: string;
  name: string;
  description?: string;
  timeZone?: string;
  readOnly?: boolean;
  etag?: string;
}

interface CalendarEventDateTime {
  date?: string;
  dateTime?: string;
  timeZone?: string;
}

interface CalendarAttendee {
  email: string;
  name?: string;
}

interface CalendarEventAlarm {
  triggerMinutesBeforeStart: number;
  description?: string;
}

interface CalendarEvent {
  id?: string;
  uid: string;
  etag?: string;
  recurrenceId?: CalendarEventDateTime;
  /**
   * The id of the series this occurrence belongs to, when the provider expands
   * a recurring series into one object per occurrence. Present only on the
   * intermediate provider model; `GoogleCalendarProviderUtil` consumes it to
   * regroup instances into a single event with `overrides`, so it does not
   * survive into anything a client receives.
   */
  recurringSeriesId?: string;
  summary?: string;
  description?: string;
  location?: string;
  status?: string;
  start: CalendarEventDateTime;
  end: CalendarEventDateTime;
  created?: string;
  updated?: string;
  recurrence?: string[];
  attendees?: CalendarAttendee[];
  alarms?: CalendarEventAlarm[];
  overrides?: CalendarEvent[];
}

interface CalendarObjectMappingInternal {
  object_id: string;
  application_id: string;
  calendar_id: string;
  href: string;
  provider_event_id: string;
  uid: string;
  etag: string | null;
  deleted_at?: number | null;
  sync_version?: number | null;
  created_at: number;
  updated_at: number;
}

export type { CalendarAttendee, CalendarEvent, CalendarEventAlarm, CalendarEventDateTime, CalendarObjectMappingInternal, ProviderCalendar };
