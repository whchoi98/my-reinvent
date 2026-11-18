export type IcsEvent = {
  uid: string; date: string; start: string; end: string;
  summary: string; location: string; description: string; url: string;
};

const pad = (value: number) => String(value).padStart(2, "0");

function stamp(moment: Date): string {
  return `${moment.getUTCFullYear()}${pad(moment.getUTCMonth() + 1)}${pad(moment.getUTCDate())}T` +
    `${pad(moment.getUTCHours())}${pad(moment.getUTCMinutes())}${pad(moment.getUTCSeconds())}Z`;
}

/** Venue-local date and time as a UTC stamp. The offset is minutes east of UTC (-480 for Las Vegas in winter). */
export function utcStamp(date: string, time: string, utcOffsetMinutes: number): string {
  const [y, m, d] = date.split("-").map(Number);
  const [hh, mm] = time.split(":").map(Number);
  return stamp(new Date(Date.UTC(y, m - 1, d, hh, mm) - utcOffsetMinutes * 60_000));
}

export function escapeText(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r\n|\r|\n/g, "\\n");
}

/** Lines of at most 75 bytes; continuation lines start with a space. */
export function fold(line: string): string[] {
  const encoder = new TextEncoder();
  const lines: string[] = [];
  let current = "";
  let bytes = 0;
  for (const char of line) {
    const size = encoder.encode(char).length;
    if (bytes + size > 75) {
      lines.push(current);
      current = " ";
      bytes = 1;
    }
    current += char;
    bytes += size;
  }
  lines.push(current);
  return lines;
}

/** Identifiers and addresses go in as they are, on one line. */
const oneLine = (value: string): string => value.replace(/[\r\n]+/g, " ");

export function toIcs(events: IcsEvent[], options: { utcOffsetMinutes: number; now: Date; name: string }): string {
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//my-reinvent//agenda//EN", "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH", `X-WR-CALNAME:${escapeText(options.name)}`];
  for (const event of events) {
    lines.push(
      "BEGIN:VEVENT",
      `UID:${oneLine(event.uid)}@my-reinvent`,
      `DTSTAMP:${stamp(options.now)}`,
      `DTSTART:${utcStamp(event.date, event.start, options.utcOffsetMinutes)}`,
      `DTEND:${utcStamp(event.date, event.end, options.utcOffsetMinutes)}`,
      `SUMMARY:${escapeText(event.summary)}`,
      `LOCATION:${escapeText(event.location)}`,
      `DESCRIPTION:${escapeText(`${event.description}\n${event.url}`)}`,
      `URL:${oneLine(event.url)}`,
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return lines.flatMap(fold).join("\r\n") + "\r\n";
}
