"use client";

import { useEffect } from "react";

import { warmUrls } from "@/lib/pwa";
import type { Lang } from "@/lib/site";

const WARMED = "ri.warm";

/** Registers the service worker and asks it, once per tab, to store the main screens. Renders nothing. */
export function ServiceWorker({ lang }: { lang: Lang }) {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;

    const warm = async () => {
      try {
        const registration = await navigator.serviceWorker.ready;
        if ((navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData) return;
        try {
          if (sessionStorage.getItem(WARMED)) return;
          sessionStorage.setItem(WARMED, "1");
        } catch {
          // Storage blocked: warm up on every visit instead.
        }
        registration.active?.postMessage({ type: "warm", urls: warmUrls(lang) });
      } catch {
        // The site works without the service worker.
      }
    };
    const register = () => {
      navigator.serviceWorker.register("/sw.js").then(warm, () => undefined);
    };

    if (document.readyState === "complete") register();
    else window.addEventListener("load", register, { once: true });
    return () => window.removeEventListener("load", register);
  }, [lang]);

  return null;
}
