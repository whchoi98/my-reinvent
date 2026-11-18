"use client";

import { useEffect, useState } from "react";

import { TEXT, indexUrl, type Lang, type Year } from "@/lib/site";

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

  const text = TEXT[lang];
  if (state.status === "loading") return <span>{text.loading}</span>;
  if (state.status === "failed") return <span>{text.failed}</span>;
  return (
    <span>
      {state.count.toLocaleString(lang)} {text.sessions}
    </span>
  );
}
