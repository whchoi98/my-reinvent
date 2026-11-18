import type { Lang } from "../site";
import { en } from "./en";
import { ko, type Text } from "./ko";

export type { Text };

const TEXTS: Record<Lang, Text> = { ko, en };

export function text(lang: Lang): Text {
  return TEXTS[lang];
}
