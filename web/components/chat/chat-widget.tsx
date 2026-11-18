"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";

import type { Lang } from "@/lib/site";
import { text } from "@/lib/text";

// The window (panel, messages, Markdown) is a separate chunk, fetched when it is first opened.
const ChatWindow = dynamic(() => import("@/components/chat/chat-window"), { ssr: false });

const OPEN_KEY = "ri.chat.open";

/**
 * The floating AI assistant's launcher. It lives in the root layout, so it survives navigation. Nothing is
 * read from browser storage before the first effect, so the server render is just the launcher. If the
 * window was open before a reload, it opens again once its code has arrived.
 */
export function ChatWidget({ lang }: { lang: Lang }) {
  const t = text(lang);
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [ready, setReady] = useState(false);
  const launcher = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);

  useEffect(() => {
    try {
      if (window.sessionStorage.getItem(OPEN_KEY) === "1") {
        setLoaded(true);
        setOpen(true);
      }
    } catch {
      // Storage blocked: start closed.
    }
    setReady(true);
  }, []);
  useEffect(() => {
    if (!ready) return;
    try {
      if (open) window.sessionStorage.setItem(OPEN_KEY, "1");
      else window.sessionStorage.removeItem(OPEN_KEY);
    } catch {
      // Nothing to remember.
    }
    // Closing returns the focus to the launcher.
    if (!open && wasOpen.current) launcher.current?.focus();
    wasOpen.current = open;
  }, [ready, open]);

  return (
    <>
      {!open && (
        <button
          ref={launcher}
          type="button"
          className="chat-fab"
          aria-label={t.chatOpen}
          onClick={() => {
            setLoaded(true);
            setOpen(true);
          }}
        >
          <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20.5l1.4-4.6A8 8 0 1 1 21 12z" />
          </svg>
        </button>
      )}
      {loaded && <ChatWindow lang={lang} open={open} onClose={() => setOpen(false)} />}
    </>
  );
}
