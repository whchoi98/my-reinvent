"use client";

import Link from "next/link";

import { LevelTicks } from "@/components/level-ticks";
import { PinButton } from "@/components/pin-button";
import { firstSlot } from "@/lib/filters";
import { clock, shortDate } from "@/lib/format";
import type { Labels } from "@/lib/labels";
import { sessionHref } from "@/lib/nav";
import { EVENTS, type Lang, type Year } from "@/lib/site";
import type { Text } from "@/lib/text";
import type { IndexSession } from "@/lib/types";

type Props = { sessions: IndexSession[]; lang: Lang; year: Year; label: Labels; t: Text; day?: string };

/** The same rows as the list, one line each. A year with a schedule shows when and where; a year of videos shows the length. */
export function SessionTable({ sessions, lang, year, label, t, day }: Props) {
  const scheduled = EVENTS[year].hasSchedule;
  const heads = [t.colCode, t.colTitle, t.fLevel, t.fType, ...(scheduled ? [t.colWhen, t.colVenue] : [t.fLength]), t.pin];
  return (
    <div className="tablewrap">
      <table className="stable">
        <thead>
          <tr>{heads.map((head) => <th key={head} scope="col">{head}</th>)}</tr>
        </thead>
        <tbody>
          {sessions.map((session) => {
            const slot = (day ? firstSlot(session, day) : null) ?? firstSlot(session);
            return (
              <tr key={session.key}>
                <td className="mono">{session.code ?? ""}</td>
                <td>
                  <Link prefetch={false} href={sessionHref(lang, year, session.key)}>{session.title}</Link>
                  {session.newLaunch && <span className="new">{t.newLaunch}</span>}
                </td>
                <td>{session.level !== null && <LevelTicks level={session.level} t={t} />}</td>
                <td>{session.type ? label("type", session.type) : ""}</td>
                {scheduled ? (
                  <>
                    <td>
                      {slot && <span className="mono">{`${shortDate(slot.date, lang)} ${slot.start}`}</span>}
                      {session.times.length > 1 && <div className="meta">{t.slots(session.times.length)}</div>}
                    </td>
                    <td>{slot?.venue ? label("venue", slot.venue) : ""}</td>
                  </>
                ) : (
                  <td className="mono">{session.video ? clock(session.video.durationSec) : ""}</td>
                )}
                <td><PinButton year={year} sessionKey={session.key} title={session.title} t={t} /></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
