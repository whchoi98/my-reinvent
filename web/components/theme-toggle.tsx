"use client";

import { THEME_KEY, nextTheme } from "@/lib/theme";
import type { Lang } from "@/lib/site";
import { text } from "@/lib/text";

/** The server does not know the theme, so both labels and icons are rendered and the stylesheet shows one. */
export function ThemeToggle({ lang }: { lang: Lang }) {
  const t = text(lang);

  function toggle() {
    const root = document.documentElement;
    const theme = nextTheme(root.dataset.theme, matchMedia("(prefers-color-scheme: dark)").matches);
    root.dataset.theme = theme;
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      // Storage may be blocked; the choice then lasts until the page reloads.
    }
  }

  return (
    <button type="button" className="theme" aria-label={t.themeSwitch} onClick={toggle}>
      <svg className="icon-moon" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
        <path d="M13.5 9.6A5.8 5.8 0 0 1 6.4 2.5a5.8 5.8 0 1 0 7.1 7.1Z" />
      </svg>
      <svg className="icon-sun" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
        <circle cx="8" cy="8" r="3" />
        <path d="M8 1v2M8 13v2M1 8h2M13 8h2M3 3l1.4 1.4M11.6 11.6 13 13M3 13l1.4-1.4M11.6 4.4 13 3" />
      </svg>
      <span className="to-dark">{t.toDark}</span>
      <span className="to-light">{t.toLight}</span>
    </button>
  );
}
