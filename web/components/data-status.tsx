"use client";

import { useEffect, useState } from "react";

import { formatUpdated } from "@/lib/format";
import { useLoad } from "@/lib/data";
import { type Lang, statusUrl } from "@/lib/site";
import { text } from "@/lib/text";
import type { StatusFile } from "@/lib/types";

/** The line itself: nothing when `updatedAt` is not a date. */
export function UpdatedNote({ lang, updatedAt }: { lang: Lang; updatedAt: unknown }) {
  const when = typeof updatedAt === "string" ? formatUpdated(updatedAt, lang) : null;
  if (when === null) return null;
  return (
    <p className="foot-updated">
      {text(lang).updatedAt} <time dateTime={updatedAt as string}>{when}</time>
    </p>
  );
}

/**
 * When the refresh job last finished. Shown only once the file is loaded and the page is mounted: the time
 * is written in the visitor's time zone, which the server does not know. A missing or failed file shows nothing.
 */
export function DataStatus({ lang }: { lang: Lang }) {
  const { state } = useLoad<StatusFile>(statusUrl());
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!mounted || state.status !== "ready") return null;
  return <UpdatedNote lang={lang} updatedAt={state.data?.updatedAt} />;
}
