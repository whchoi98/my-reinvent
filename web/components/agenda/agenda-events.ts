import type { Agenda } from "@/lib/agenda";
import type { IcsEvent } from "@/lib/ics";
import type { Labels } from "@/lib/labels";
import { sessionHref } from "@/lib/nav";
import type { Lang, Year } from "@/lib/site";

/** Calendar events for an agenda, in day and time order. */
export function agendaEvents(agenda: Agenda, options: { lang: Lang; year: Year; origin: string; label: Labels }): IcsEvent[] {
  return agenda.days.flatMap((day) => day.items.map(({ session, slot }) => ({
    uid: `${session.key}-${slot.date}-${slot.start.replace(":", "")}`,
    date: slot.date,
    start: slot.start,
    end: slot.end,
    summary: session.code ? `[${session.code}] ${session.title}` : session.title,
    location: slot.room ?? (slot.venue ? options.label("venue", slot.venue) : ""),
    description: session.oneLine,
    url: options.origin + sessionHref(options.lang, options.year, session.key),
  })));
}
