"use client";

import { useEffect, useRef, useState, type ComponentType } from "react";

import type { Lang } from "@/lib/site";
import { text } from "@/lib/text";

type WindowProps = { lang: Lang; open: boolean; onClose(): void };

// The window (panel, messages, Markdown) is a separate chunk, fetched when it is first opened. The import is
// made here, not by next/dynamic, so a chunk that cannot be fetched (offline, or an old tab after a deploy)
// shows a small message with a retry instead of taking the page down.
const loadWindow = () => import("@/components/chat/chat-window");

const OPEN_KEY = "ri.chat.open";

/** Shown in the window's place when its code could not be loaded. */
export function ChatLoadFailed({ lang, onRetry, onClose }: { lang: Lang; onRetry(): void; onClose(): void }) {
  const t = text(lang);
  return (
    <section className="chat-fail" role="alert">
      <p>{t.chatLoadFailed}</p>
      <div>
        <button type="button" className="btn btn-primary" onClick={onRetry}>{t.chatRetry}</button>
        <button type="button" className="btn" onClick={onClose}>{t.chatClose}</button>
      </div>
    </section>
  );
}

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
  const [WindowView, setWindowView] = useState<ComponentType<WindowProps> | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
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
    if (!loaded) return;
    let current = true;
    loadWindow().then(
      (module) => current && setWindowView(() => module.default),
      () => current && setFailed(true),
    );
    return () => {
      current = false;
    };
  }, [loaded, attempt]);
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
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20.5l1.4-4.6A8 8 0 1 1 21 12z" />
          </svg>
          <span className="chat-fab-label">{t.chatLabel}</span>
        </button>
      )}
      {loaded && WindowView && <WindowView lang={lang} open={open} onClose={() => setOpen(false)} />}
      {loaded && !WindowView && failed && open && (
        <ChatLoadFailed
          lang={lang}
          onRetry={() => {
            setFailed(false);
            setAttempt((n) => n + 1);
          }}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}
