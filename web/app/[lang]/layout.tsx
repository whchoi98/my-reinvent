import "pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css";
import "../globals.css";

import type { Metadata, Viewport } from "next";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { ChatWidget } from "@/components/chat/chat-widget";
import { ServiceWorker } from "@/components/service-worker";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { THEME_COLOR, THEME_COLOR_DARK } from "@/lib/pwa";
import { LANGS, isLang } from "@/lib/site";
import { text } from "@/lib/text";
import { THEME_SCRIPT } from "@/lib/theme";

export const dynamicParams = false;

export function generateStaticParams() {
  return LANGS.map((lang) => ({ lang }));
}

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: THEME_COLOR },
    { media: "(prefers-color-scheme: dark)", color: THEME_COLOR_DARK },
  ],
  viewportFit: "cover",
};

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang } = await params;
  if (!isLang(lang)) return { title: "re:Invent" };
  const title = text(lang).title;
  return {
    title: { default: title, template: `%s | ${title}` },
    appleWebApp: { capable: true, title, statusBarStyle: "black-translucent" },
  };
}

export default async function RootLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  if (!isLang(lang)) notFound();
  return (
    <html lang={lang} suppressHydrationWarning>
      <head>
        <meta name="color-scheme" content="light dark" />
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>
        <a className="skip" href="#main">{text(lang).skipToContent}</a>
        <SiteHeader lang={lang} />
        {children}
        <SiteFooter lang={lang} />
        <ServiceWorker lang={lang} />
        <ChatWidget lang={lang} />
      </body>
    </html>
  );
}
