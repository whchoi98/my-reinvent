"use client";

import { useEffect, useState } from "react";

import { indexUrl, type Lang, type Year } from "@/lib/site";
import { text } from "@/lib/text";

type State = { status: "loading" } | { status: "ready"; count: number } | { status: "failed" };

/** Reads the published index through the same origin, which proves the data path of the deployment. */
export function SessionCount({ year, lang }: { year: Year; lang: Lang }) {
  const [state, setState] = useState<State>({ status: "loading" });

  useEffect(() => {
    let cancelled = false;
    fetch(indexUrl(year, lang))
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error(String(response.status)))))
      .then((index: { sessions: unknown[] }) => {
        if (!cancelled) setState({ status: "ready", count: index.sessions.length });
      })
      .catch(() => {
        if (!cancelled) setState({ status: "failed" });
      });
    return () => {
      cancelled = true;
    };
  }, [year, lang]);

  const t = text(lang);
  if (state.status === "loading") return <span>{t.loading}</span>;
  if (state.status === "failed") return <span>{t.failed}</span>;
  return (
    <span>
      {state.count.toLocaleString(lang)} {t.sessions}
    </span>
  );
}
