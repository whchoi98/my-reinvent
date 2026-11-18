export const THEME_KEY = "ri.theme";

export type Theme = "light" | "dark";

/** The theme to switch to, given the attribute on <html> (if any) and the system setting. */
export function nextTheme(current: string | undefined, systemDark: boolean): Theme {
  const dark = current === "dark" || (current !== "light" && systemDark);
  return dark ? "light" : "dark";
}

/** Runs in <head> before the first paint, so a stored choice never flashes the other theme. */
export const THEME_SCRIPT =
  `try{var t=localStorage.getItem("${THEME_KEY}");if(t==="light"||t==="dark")document.documentElement.dataset.theme=t}catch(e){}`;
