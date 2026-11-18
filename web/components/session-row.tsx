"use client";

import Link from "next/link";
import { Fragment, type ReactNode } from "react";

import { firstSlot } from "@/lib/filters";
import { clock, shortDate } from "@/lib/format";
import type { Labels } from "@/lib/labels";
import { sessionHref } from "@/lib/nav";
import type { Why, WhyKind } from "@/lib/recommend";
import type { Lang, Year } from "@/lib/site";
import type { Text } from "@/lib/text";
import type { IndexSession } from "@/lib/types";

import { LevelTicks } from "./level-ticks";
import { PinButton } from "./pin-button";

type Props = {
  session: IndexSession; lang: Lang; year: Year; label: Labels; t: Text;
  why?: Why[];            // reasons for a recommendation, drawn as the .why list
  day?: string;           // show the slot on this day; without it, the earliest slot
  showOneLine?: boolean;  // show the one-line introduction
  pin?: boolean;          // show the pin button
};

export function SessionRow({ session, lang, year, label, t, why, day, showOneLine, pin }: Props) {
  const typeName = session.type ? label("type", session.type) : "";
  const slot = (day ? firstSlot(session, day) : null) ?? firstSlot(session);
  const kindName: Record<WhyKind, string> = {
    level: t.whyLevel, type: t.whyType, role: t.whyRole, industry: t.whyIndustry, topic: t.topics, interest: t.whyInterest,
  };

  const meta: [string, ReactNode][] = [];
  if (session.code && typeName) meta.push(["type", typeName]);
  if (slot) {
    meta.push(["when", <span className="mono">{`${shortDate(slot.date, lang)} ${slot.start}`}</span>]);
    if (slot.venue) meta.push(["venue", label("venue", slot.venue)]);
  }
  if (session.video) meta.push(["length", <span className="mono">{clock(session.video.durationSec)}</span>]);
  if (session.times.length > 1) meta.push(["slots", t.slots(session.times.length)]);

  return (
    <article className="srow">
      <div>
        <span className="code">{session.code || typeName.toUpperCase()}</span>
        {session.level !== null && <LevelTicks level={session.level} t={t} />}
      </div>
      <div className="srow-main">
        <div>
          <h3>
            <Link prefetch={false} href={sessionHref(lang, year, session.key)}>{session.title}</Link>
            {session.newLaunch && <span className="new">{t.newLaunch}</span>}
          </h3>
          {showOneLine && session.oneLine && <p className="one">{session.oneLine}</p>}
          {meta.length > 0 && (
            <p className="meta">
              {meta.map(([key, node], i) => <Fragment key={key}>{i > 0 && " · "}{node}</Fragment>)}
            </p>
          )}
          {why && why.length > 0 && (
            <ul className="why">
              {why.map((reason) => (
                <li key={reason.kind}>
                  <b>{kindName[reason.kind]}</b> {reason.values.map((value) => (reason.kind === "level" ? value : label(reason.kind, value))).join(", ")}
                </li>
              ))}
            </ul>
          )}
        </div>
        {pin && <PinButton year={year} sessionKey={session.key} title={session.title} t={t} />}
      </div>
    </article>
  );
}
