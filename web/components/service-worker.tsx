"use client";

import { useEffect } from "react";

import { keepFresh } from "@/lib/data";
import { warmMonthUrls, warmUrls } from "@/lib/pwa";
import { type Lang, YEARS, newsIndexUrl } from "@/lib/site";

const WARMED = "ri.warm";

/**
 * Registers the service worker and asks it, once per tab, to store the main screens, and then the month files
 * of the default What's New list, which only each year's index names. It also keeps the data of the open page
 * current: the worker answers data from its stored copy, so the page reads again what the worker names as
 * changed (see keepFresh). Renders nothing.
 */
export function ServiceWorker({ lang }: { lang: Lang }) {
  // In every build and browser: a page left open reads its files again when it comes back to the front.
  useEffect(() => keepFresh(), []);

  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;

    const warm = async () => {
      try {
        const registration = await navigator.serviceWorker.ready;
        if ((navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData) return;
        let warmed = false;
        try {
          warmed = sessionStorage.getItem(WARMED) === "1";
        } catch {
          // Storage blocked: warm up on every visit instead.
        }
        const worker = registration.active;
        if (warmed || !worker) return;
        worker.postMessage({ type: "warm", urls: warmUrls(lang) });
        try {
          sessionStorage.setItem(WARMED, "1");
        } catch {
          // Storage blocked: nothing to remember.
        }
        const months = await Promise.all(YEARS.map(async (year) => {
          try {
            const response = await fetch(newsIndexUrl(year));
            return response.ok ? warmMonthUrls(await response.json()) : [];
          } catch {
            return []; // An index that did not come names no month; a later tab tries again.
          }
        }));
        const urls = months.flat();
        if (urls.length > 0) worker.postMessage({ type: "warm", urls });
      } catch {
        // The site works without the service worker.
      }
    };
    const register = () => {
      try {
        // Reading navigator.serviceWorker itself throws in some browsers when site data is blocked.
        navigator.serviceWorker.register("/sw.js").then(warm, () => undefined);
      } catch {
        // The site works without the service worker.
      }
    };

    // A new version of the worker takes over an open tab after it has deleted the caches of the old one.
    // The warm-up above went to the old worker, so it is asked again. Not on a first install: that tab had
    // no worker before and its warm-up already reached the new one.
    let updated: (() => void) | undefined;
    try {
      if (navigator.serviceWorker.controller) {
        updated = () => {
          try {
            sessionStorage.removeItem(WARMED);
          } catch {
            // Storage blocked: the warm-up runs anyway.
          }
          void warm();
        };
        navigator.serviceWorker.addEventListener("controllerchange", updated);
      }
    } catch {
      // The site works without the service worker.
    }

    if (document.readyState === "complete") register();
    else window.addEventListener("load", register, { once: true });
    return () => {
      window.removeEventListener("load", register);
      try {
        if (updated) navigator.serviceWorker.removeEventListener("controllerchange", updated);
      } catch {
        // Nothing to remove.
      }
    };
  }, [lang]);

  return null;
}
