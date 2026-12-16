import { CalendarEvent } from "@/types/database.types";
import { addHours, format, isValid, parseISO } from "date-fns";

export interface ParsedIcsEvent {
  uid: string;
  title: string;
  description: string;
  location: string;
  startTime: string;
  endTime: string;
  isAllDay: boolean;
}

function escapeIcsText(val: string): string {
  return (val || "")
    .replace(/\\/g, "\\\\")
    .replace(/\r?\n/g, "\\n")
    .replace(/,/g, "\\,")
    .replace(/;/g, "\\;");
}

function unescapeIcsText(val: string): string {
  return (val || "")
    .replace(/\\n/gi, "\n")
    .replace(/\\,/g, ",")
    .replace(/\\;/g, ";")
    .replace(/\\\\/g, "\\")
    .trim();
}

function foldIcsLine(line: string): string {
  if (line.length <= 75) return line;
  const chunks: string[] = [line.slice(0, 75)];
  let pos = 75;
  while (pos < line.length) {
    chunks.push(` ${line.slice(pos, pos + 74)}`);
    pos += 74;
  }
  return chunks.join("\r\n");
}

function formatUtcIcsDateTime(d: Date): string {
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mi = String(d.getUTCMinutes()).padStart(2, "0");
  const ss = String(d.getUTCSeconds()).padStart(2, "0");
  return `${yyyy}${mm}${dd}T${hh}${mi}${ss}Z`;
}

/**
 * Serializes CalendarEvent[] into an RFC 5545 compliant .ics iCalendar document.
 */
export function buildIcsCalendar(
  events: Pick<
    CalendarEvent,
    "id" | "title" | "description" | "location" | "start_time" | "end_time" | "is_all_day"
  >[],
  calendarName = "Kayden Base"
): string {
  const dtStamp = formatUtcIcsDateTime(new Date());
  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Kayden Base//Calendar//VI",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    foldIcsLine(`X-WR-CALNAME:${escapeIcsText(calendarName)}`),
  ];

  for (const ev of events) {
    const start = parseISO(ev.start_time);
    const endRaw = parseISO(ev.end_time);
    if (!isValid(start)) continue;
    const end = isValid(endRaw) && endRaw > start ? endRaw : addHours(start, 1);

    lines.push("BEGIN:VEVENT");
    lines.push(foldIcsLine(`UID:${ev.id || crypto.randomUUID()}@workspace-os.local`));
    lines.push(`DTSTAMP:${dtStamp}`);

    if (ev.is_all_day) {
      lines.push(`DTSTART;VALUE=DATE:${format(start, "yyyyMMdd")}`);
      // RFC 5545 DTEND for all-day is exclusive next day
      const nextDay = new Date(end.getFullYear(), end.getMonth(), end.getDate() + 1);
      lines.push(`DTEND;VALUE=DATE:${format(nextDay, "yyyyMMdd")}`);
    } else {
      lines.push(`DTSTART:${formatUtcIcsDateTime(start)}`);
      lines.push(`DTEND:${formatUtcIcsDateTime(end)}`);
    }

    lines.push(foldIcsLine(`SUMMARY:${escapeIcsText(ev.title || "Sự kiện")}`));
    if (ev.description) {
      lines.push(foldIcsLine(`DESCRIPTION:${escapeIcsText(ev.description)}`));
    }
    if (ev.location) {
      lines.push(foldIcsLine(`LOCATION:${escapeIcsText(ev.location)}`));
    }
    lines.push("END:VEVENT");
  }

  lines.push("END:VCALENDAR");
  return `${lines.join("\r\n")}\r\n`;
}

function parseIcsDateValue(rawVal: string, paramsPart: string): { iso: string; isAllDay: boolean } | null {
  const val = rawVal.trim();
  const isDateOnly = /VALUE=DATE\b/i.test(paramsPart) || /^\d{8}$/.test(val);

  if (isDateOnly) {
    const m = /^(\d{4})(\d{2})(\d{2})$/.exec(val);
    if (!m) return null;
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 0, 0, 0, 0);
    return isNaN(d.getTime()) ? null : { iso: d.toISOString(), isAllDay: true };
  }

  const dtMatch = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/i.exec(val);
  if (dtMatch) {
    const year = Number(dtMatch[1]);
    const month = Number(dtMatch[2]) - 1;
    const day = Number(dtMatch[3]);
    const hh = Number(dtMatch[4]);
    const mi = Number(dtMatch[5]);
    const ss = dtMatch[6] ? Number(dtMatch[6]) : 0;
    const isUtc = Boolean(dtMatch[7]);
    const d = isUtc
      ? new Date(Date.UTC(year, month, day, hh, mi, ss))
      : new Date(year, month, day, hh, mi, ss);
    return isNaN(d.getTime()) ? null : { iso: d.toISOString(), isAllDay: false };
  }

  return null;
}

/**
 * Unfolds RFC 5545 lines and extracts VEVENT entries safely.
 */
export function parseIcsCalendar(rawIcs: string): ParsedIcsEvent[] {
  const unfolded = (rawIcs || "")
    .replace(/\r\n[ \t]/g, "")
    .replace(/\n[ \t]/g, "")
    .split(/\r?\n/);

  const events: ParsedIcsEvent[] = [];
  let inEvent = false;
  let current: Partial<ParsedIcsEvent> & { dtStartRaw?: { val: string; params: string }; dtEndRaw?: { val: string; params: string } } = {};

  for (const line of unfolded) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    if (trimmed.toUpperCase() === "BEGIN:VEVENT") {
      inEvent = true;
      current = {};
      continue;
    }

    if (trimmed.toUpperCase() === "END:VEVENT") {
      inEvent = false;
      if (current.dtStartRaw) {
        const startParsed = parseIcsDateValue(current.dtStartRaw.val, current.dtStartRaw.params);
        if (startParsed) {
          let endIso: string | null = null;
          if (current.dtEndRaw) {
            const endParsed = parseIcsDateValue(current.dtEndRaw.val, current.dtEndRaw.params);
            if (endParsed) {
              if (endParsed.isAllDay) {
                const dEnd = new Date(endParsed.iso);
                const adjusted = new Date(dEnd.getTime() - 1000);
                endIso =
                  adjusted > new Date(startParsed.iso)
                    ? adjusted.toISOString()
                    : addHours(new Date(startParsed.iso), 23).toISOString();
              } else {
                endIso = endParsed.iso;
              }
            }
          }
          if (!endIso || new Date(endIso) <= new Date(startParsed.iso)) {
            endIso = addHours(new Date(startParsed.iso), startParsed.isAllDay ? 23 : 1).toISOString();
          }

          events.push({
            uid: current.uid || "",
            title: (current.title || "Sự kiện đã nhập").slice(0, 120),
            description: (current.description || "").slice(0, 1000),
            location: (current.location || "").slice(0, 200),
            startTime: startParsed.iso,
            endTime: endIso,
            isAllDay: startParsed.isAllDay,
          });
        }
      }
      current = {};
      continue;
    }

    if (!inEvent) continue;
    const colonIdx = trimmed.indexOf(":");
    if (colonIdx <= 0) continue;

    const leftPart = trimmed.slice(0, colonIdx);
    const valPart = trimmed.slice(colonIdx + 1);
    const semiIdx = leftPart.indexOf(";");
    const propName = (semiIdx >= 0 ? leftPart.slice(0, semiIdx) : leftPart).toUpperCase();
    const paramsPart = semiIdx >= 0 ? leftPart.slice(semiIdx + 1) : "";

    if (propName === "UID") current.uid = valPart.trim();
    else if (propName === "SUMMARY") current.title = unescapeIcsText(valPart);
    else if (propName === "DESCRIPTION") current.description = unescapeIcsText(valPart);
    else if (propName === "LOCATION") current.location = unescapeIcsText(valPart);
    else if (propName === "DTSTART") current.dtStartRaw = { val: valPart, params: paramsPart };
    else if (propName === "DTEND") current.dtEndRaw = { val: valPart, params: paramsPart };
  }

  return events;
}

export function downloadIcsFile(icsContent: string, filename?: string): void {
  const blob = new Blob([icsContent], { type: "text/calendar;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename || `workspace-calendar-${format(new Date(), "yyyy-MM-dd")}.ics`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
