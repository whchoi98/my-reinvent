import type { MetadataRoute } from "next";

import { THEME_COLOR } from "@/lib/pwa";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "re:Invent 세션 안내",
    short_name: "re:Invent 안내",
    description: "AWS re:Invent 세션과 일정, What's New를 정리한 비공식 안내",
    lang: "ko",
    start_url: "/ko",
    scope: "/",
    display: "standalone",
    background_color: THEME_COLOR,
    theme_color: THEME_COLOR,
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
