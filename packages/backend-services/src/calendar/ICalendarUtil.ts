import { BadRequestError } from '@rexezuge/errors';
import type { CalendarEvent } from '@caldav-bridge/shared/model';

class ICalendarUtil {
  public static toICS(event: CalendarEvent): string {
    const lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//CalDAV Bridge//CalDAV Bridge//EN',
      'CALSCALE:GREGORIAN',
      ...ICalendarUtil.eventLines(event),
      ...(event.overrides || []).flatMap((override) => ICalendarUtil.eventLines({ ...override, uid: event.uid }, true)),
      'END:VCALENDAR',
      '',
    ];
    return ICalendarUtil.foldLines(lines).join('\r\n');
  }

  private static eventLines(event: CalendarEvent, isOverride = false): string[] {
    return [
      'BEGIN:VEVENT',
      `UID:${ICalendarUtil.escape(event.uid)}`,
      ...(event.recurrenceId ? [ICalendarUtil.dateLine('RECURRENCE-ID', event.recurrenceId)] : []),
      `DTSTAMP:${ICalendarUtil.toUtcStamp(event.updated || event.created || new Date().toISOString())}`,
      ...(event.created ? [`CREATED:${ICalendarUtil.toUtcStamp(event.created)}`] : []),
      ...(event.updated ? [`LAST-MODIFIED:${ICalendarUtil.toUtcStamp(event.updated)}`] : []),
      ...(event.summary ? [`SUMMARY:${ICalendarUtil.escape(event.summary)}`] : []),
      ...(event.description ? [`DESCRIPTION:${ICalendarUtil.escape(event.description)}`] : []),
      ...(event.location ? [`LOCATION:${ICalendarUtil.escape(event.location)}`] : []),
      ...(event.status ? [`STATUS:${event.status.toUpperCase()}`] : []),
      ICalendarUtil.dateLine('DTSTART', event.start),
      ICalendarUtil.dateLine('DTEND', event.end),
      ...(isOverride ? [] : event.recurrence || []),
      ...(event.attendees || []).map(
        (attendee) => `ATTENDEE;CN=${ICalendarUtil.escapeParam(attendee.name || attendee.email)}:mailto:${attendee.email}`,
      ),
      ...(event.alarms || []).flatMap((alarm) => ICalendarUtil.alarmLines(alarm, event.summary)),
      'END:VEVENT',
    ];
  }

  private static alarmLines(alarm: NonNullable<CalendarEvent['alarms']>[number], eventSummary?: string): string[] {
    return [
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      `DESCRIPTION:${ICalendarUtil.escape(alarm.description || eventSummary || 'Reminder')}`,
      `TRIGGER:${ICalendarUtil.alarmTrigger(alarm.triggerMinutesBeforeStart)}`,
      'END:VALARM',
    ];
  }

  private static alarmTrigger(minutesBeforeStart: number): string {
    const minutes = Math.max(0, Math.trunc(minutesBeforeStart));
    return minutes === 0 ? 'PT0M' : `-PT${minutes}M`;
  }

  /**
   * Parse a single `VEVENT` from an iCalendar body.
   *
   * Throws rather than guessing when the body is not a calendar. The previous
   * behaviour fell through to `parseDateLine`'s default of "now" for a missing
   * `DTSTART`, so `PUT` of any text at all -- the string `not a calendar`
   * included -- parsed into a valid zero-length event and was written straight
   * into the user's real provider calendar. A `PUT` is a write to someone's
   * actual schedule, so an unparseable body has to fail loudly here instead.
   */
  public static fromICS(ics: string, fallbackUid: string): CalendarEvent {
    const unfolded = ics.replaceAll(/\r?\n[ \t]/g, '');
    const lines = unfolded.split(/\r?\n/);
    if (!ICalendarUtil.componentLines(lines, 'VCALENDAR')?.length)
      throw new BadRequestError('Request body is not wrapped in a VCALENDAR component.');
    const eventBlocks = ICalendarUtil.componentBlocks(lines, 'VEVENT');
    if (eventBlocks.length === 0) throw new BadRequestError('Request body does not contain a VEVENT component.');
    // An href addresses exactly one object, so a body carrying several VEVENTs
    // has no single meaning to write through it.
    if (eventBlocks.length > 1) throw new BadRequestError('Request body must contain exactly one VEVENT component.');
    const eventLines = eventBlocks[0];
    const eventPropertyLines = ICalendarUtil.withoutComponentLines(eventLines, 'VALARM');
    if (eventPropertyLines.every((line) => ICalendarUtil.propertyName(line) !== 'DTSTART'))
      throw new BadRequestError('VEVENT component is missing the required DTSTART property.');
    const get = (name: string): string | undefined => {
      const line = eventPropertyLines.find((item) => ICalendarUtil.propertyName(item) === name.toUpperCase());
      if (!line) return undefined;
      const index = line.indexOf(':');
      return index === -1 ? undefined : ICalendarUtil.unescape(line.slice(index + 1));
    };
    const start = ICalendarUtil.parseDateLine(eventPropertyLines, 'DTSTART');
    const end = ICalendarUtil.parseDateLine(eventPropertyLines, 'DTEND');
    const recurrence = eventPropertyLines.filter((line) => /^RRULE|^EXDATE/i.test(line)).map((line) => line.trim());
    const alarms = ICalendarUtil.parseAlarms(eventLines);
    return {
      uid: get('UID') || fallbackUid,
      summary: get('SUMMARY'),
      description: get('DESCRIPTION'),
      location: get('LOCATION'),
      status: get('STATUS')?.toLowerCase(),
      start,
      end,
      recurrence: recurrence.length > 0 ? recurrence : undefined,
      alarms: alarms.length > 0 ? alarms : undefined,
    };
  }

  public static eventHref(event: CalendarEvent): string {
    const source = event.id || event.uid || crypto.randomUUID();
    return `${encodeURIComponent(source.replaceAll(/[^\w.-]/gi, '-'))}.ics`;
  }

  private static dateLine(name: string, value: CalendarEvent['start']): string {
    if (value.date) return `${name};VALUE=DATE:${value.date.replaceAll('-', '')}`;
    if (value.timeZone && value.timeZone !== 'UTC')
      return `${name};TZID=${ICalendarUtil.escapeParamValue(value.timeZone)}:${ICalendarUtil.toLocalStamp(value.dateTime || new Date().toISOString())}`;
    return `${name}:${ICalendarUtil.toUtcStamp(value.dateTime || new Date().toISOString())}`;
  }

  private static parseDateLine(lines: string[], name: string): CalendarEvent['start'] {
    const line = lines.find((item) => ICalendarUtil.propertyName(item) === name.toUpperCase());
    if (!line) return { dateTime: new Date().toISOString(), timeZone: 'UTC' };
    const value = line.slice(line.indexOf(':') + 1);
    if (/VALUE=DATE/i.test(line)) return { date: `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}` };
    const timeZone = ICalendarUtil.getParameter(line, 'TZID');
    if (/Z$/i.test(value)) return { dateTime: ICalendarUtil.fromUtcStamp(value), timeZone: 'UTC' };
    const dateTime = ICalendarUtil.fromLocalStamp(value);
    return timeZone ? { dateTime, timeZone } : { dateTime };
  }

  private static parseAlarms(eventLines: string[]): NonNullable<CalendarEvent['alarms']> {
    return ICalendarUtil.componentBlocks(eventLines, 'VALARM')
      .map((alarmLines) => {
        const triggerLine = alarmLines.find((line) => ICalendarUtil.propertyName(line) === 'TRIGGER');
        const triggerMinutesBeforeStart = triggerLine ? ICalendarUtil.parseAlarmTrigger(triggerLine) : undefined;
        if (triggerMinutesBeforeStart === undefined) return;
        const description = ICalendarUtil.propertyValue(alarmLines.find((line) => ICalendarUtil.propertyName(line) === 'DESCRIPTION'));
        return { triggerMinutesBeforeStart, ...(description !== undefined && { description }) };
      })
      .filter((alarm): alarm is NonNullable<CalendarEvent['alarms']>[number] => Boolean(alarm));
  }

  private static parseAlarmTrigger(line: string): number | undefined {
    if (ICalendarUtil.getParameter(line, 'RELATED')?.toUpperCase() === 'END') return undefined;
    const value = ICalendarUtil.rawPropertyValue(line);
    if (!value) return undefined;
    const durationMinutes = ICalendarUtil.durationMinutes(value);
    if (durationMinutes === undefined || durationMinutes > 0) return undefined;
    return Math.ceil(Math.abs(durationMinutes));
  }

  private static durationMinutes(value: string): number | undefined {
    // Three small patterns rather than one: the sign and `P` designator, the date fields, then the time fields.
    const head = /^([+-])?P(.*)$/i.exec(value);
    if (!head) return undefined;
    const date = /^(?:(\d+)W)?(?:(\d+)D)?(?:T(.*))?$/i.exec(head[2] ?? '');
    if (!date) return undefined;
    const time = /^(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/i.exec(date[3] ?? '');
    if (!time) return undefined;
    const sign = head[1];
    const [, weeks, days] = date;
    const [, hours, minutes, seconds] = time;
    if ([weeks, days, hours, minutes, seconds].every((part) => part === undefined)) return undefined;
    const totalMinutes =
      ICalendarUtil.numberPart(weeks) * 7 * 24 * 60 +
      ICalendarUtil.numberPart(days) * 24 * 60 +
      ICalendarUtil.numberPart(hours) * 60 +
      ICalendarUtil.numberPart(minutes) +
      ICalendarUtil.numberPart(seconds) / 60;
    return sign === '-' ? -totalMinutes : totalMinutes;
  }

  private static numberPart(value?: string): number {
    return value ? Number(value) : 0;
  }

  private static componentLines(lines: string[], component: string): string[] | undefined {
    const blocks = ICalendarUtil.componentBlocks(lines, component);
    return blocks[0];
  }

  private static componentBlocks(lines: string[], component: string): string[][] {
    const begin = `BEGIN:${component.toUpperCase()}`;
    const end = `END:${component.toUpperCase()}`;
    const blocks: string[][] = [];
    let depth = 0;
    let block: string[] = [];
    for (const line of lines) {
      const upper = line.toUpperCase();
      if (upper === begin) {
        if (depth === 0) block = [];
        else block.push(line);
        depth += 1;
        continue;
      }
      if (upper === end && depth > 0) {
        depth -= 1;
        if (depth === 0) blocks.push(block);
        else block.push(line);
        continue;
      }
      if (depth > 0) block.push(line);
    }
    return blocks;
  }

  private static withoutComponentLines(lines: string[], component: string): string[] {
    const begin = `BEGIN:${component.toUpperCase()}`;
    const end = `END:${component.toUpperCase()}`;
    const result: string[] = [];
    let depth = 0;
    for (const line of lines) {
      const upper = line.toUpperCase();
      if (upper === begin) {
        depth += 1;
        continue;
      }
      if (upper === end && depth > 0) {
        depth -= 1;
        continue;
      }
      if (depth === 0) result.push(line);
    }
    return result;
  }

  private static propertyName(line: string): string {
    const index = line.search(/[;:]/);
    return (index >= 0 ? line.slice(0, index) : line).toUpperCase();
  }

  private static propertyValue(line?: string): string | undefined {
    const value = ICalendarUtil.rawPropertyValue(line);
    return value === undefined ? undefined : ICalendarUtil.unescape(value);
  }

  private static rawPropertyValue(line?: string): string | undefined {
    const index = line?.indexOf(':') ?? -1;
    return index >= 0 ? line?.slice(index + 1) : undefined;
  }

  private static toUtcStamp(value: string): string {
    return new Date(value)
      .toISOString()
      .replaceAll(/[-:]/g, '')
      .replace(/\.\d{3}Z$/, 'Z');
  }

  private static fromUtcStamp(value: string): string {
    const match = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z?$/.exec(value);
    return match ? `${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}:${match[6]}Z` : value;
  }

  private static toLocalStamp(value: string): string {
    return value.replaceAll(/[-:]/g, '').replace(/(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?$/, '');
  }

  private static fromLocalStamp(value: string): string {
    const match = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})$/.exec(value);
    return match ? `${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}:${match[6]}` : value;
  }

  private static getParameter(line: string, name: string): string | undefined {
    const parameters = line.slice(0, line.indexOf(':')).split(';').slice(1);
    const parameter = parameters.find((item) => item.toUpperCase().startsWith(`${name.toUpperCase()}=`));
    const value = parameter?.slice(parameter.indexOf('=') + 1);
    return value?.replaceAll(/^"|"$/g, '');
  }

  private static escape(value: string): string {
    return value
      .replaceAll('\\', '\\\\')
      .replaceAll(/\r\n|\r|\n/g, String.raw`\n`)
      .replaceAll(',', String.raw`\,`)
      .replaceAll(';', String.raw`\;`);
  }

  private static unescape(value: string): string {
    return value
      .replaceAll(String.raw`\n`, '\n')
      .replaceAll(String.raw`\,`, ',')
      .replaceAll(String.raw`\;`, ';')
      .replaceAll('\\\\', '\\');
  }

  private static escapeParam(value: string): string {
    return `"${value
      .replaceAll('^', '^^')
      .replaceAll(/\r\n|\r|\n/g, '^n')
      .replaceAll('"', "^'")}"`;
  }

  private static escapeParamValue(value: string): string {
    return value.replaceAll('\\', '\\\\').replaceAll(/[,;:]/g, String.raw`\$&`);
  }

  private static foldLines(lines: string[]): string[] {
    return lines.flatMap((line) => {
      if (line.length <= 75) return [line];
      const folded: string[] = [];
      let remaining = line;
      folded.push(remaining.slice(0, 75));
      remaining = remaining.slice(75);
      while (remaining.length > 0) {
        folded.push(` ${remaining.slice(0, 74)}`);
        remaining = remaining.slice(74);
      }
      return folded;
    });
  }
}

export { ICalendarUtil };
