"use client";

import type { ReactNode } from "react";

import type { Loaded } from "@/lib/data";
import type { Lang } from "@/lib/site";
import { text } from "@/lib/text";

type Props<T> = { state: Loaded<T>; retry: () => void; lang: Lang; children: (data: T) => ReactNode };

/** Loading, failure with a retry, "not there", or the loaded data. */
export function DataState<T>({ state, retry, lang, children }: Props<T>) {
  const t = text(lang);
  switch (state.status) {
    case "loading":
      return <div className="panel state" role="status">{t.loading}</div>;
    case "failed":
      return (
        <div className="panel state" role="alert">
          <p>{t.failed}</p>
          <button type="button" className="btn" onClick={retry}>{t.retry}</button>
        </div>
      );
    case "missing":
      return (
        <div className="panel state">
          <p><b>{t.missingTitle}</b></p>
          <p>{t.missingBody}</p>
        </div>
      );
    case "ready":
      return children(state.data);
  }
}
