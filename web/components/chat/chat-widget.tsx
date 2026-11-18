"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { ChatPanel } from "@/components/chat/chat-panel";
import { fitMessages, streamChat, type ChatFailure } from "@/lib/chat/client";
import {
  bigBox, clampBox, defaultBox, loadBox, loadMessages, saveBox, saveMessages,
  type Box, type SavedBox, type View,
} from "@/lib/chat/local";
import type { ChatMessage, ToolName } from "@/lib/chat/types";
import { hasPrefs } from "@/lib/recommend";
import type { Lang } from "@/lib/site";
import { text } from "@/lib/text";
import { usePrefs } from "@/lib/use-stored";

const viewport = (): View => ({ w: window.innerWidth, h: window.innerHeight });

/**
 * The floating AI assistant: a launcher and, when opened, a window that can be moved, resized and
 * enlarged. It lives in the root layout, so the window and the conversation survive navigation.
 * Nothing is read from browser storage before the first effect, so the server render is just the launcher.
 */
export function ChatWidget({ lang }: { lang: Lang }) {
  const t = text(lang);
  const [prefs] = usePrefs();
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<View>({ w: 1280, h: 800 });
  const [saved, setSaved] = useState<SavedBox | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [streaming, setStreaming] = useState(false);
  const [status, setStatus] = useState<ToolName | null>(null);
  const [error, setError] = useState<ChatFailure | null>(null);
  const [ready, setReady] = useState(false);
  const launcher = useRef<HTMLButtonElement>(null);
  const request = useRef<AbortController | null>(null);
  const wasOpen = useRef(false);

  useEffect(() => {
    setSaved(loadBox());
    setMessages(loadMessages());
    setReady(true);
    return () => request.current?.abort();
  }, []);
  useEffect(() => {
    if (ready && !streaming) saveMessages(messages);
  }, [ready, streaming, messages]);
  useEffect(() => {
    if (!open) {
      if (wasOpen.current) launcher.current?.focus();
      wasOpen.current = false;
      return;
    }
    wasOpen.current = true;
    const onResize = () => setView(viewport());
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [open]);

  const openWindow = () => {
    setView(viewport());
    setOpen(true);
  };

  const ask = useCallback(
    async (history: ChatMessage[]) => {
      const controller = new AbortController();
      request.current = controller;
      setMessages([...history, { role: "assistant", content: "" }]);
      setStreaming(true);
      setStatus(null);
      setError(null);
      const result = await streamChat(
        { lang, messages: fitMessages(history), ...(hasPrefs(prefs) ? { prefs } : {}) },
        {
          signal: controller.signal,
          onEvent(event) {
            if (event.type === "status") setStatus(event.tool);
            if (event.type === "text") {
              setStatus(null);
              setMessages((now) => now.map((m, i) => (i === now.length - 1 ? { ...m, content: m.content + event.text } : m)));
            }
          },
        },
      );
      if (request.current !== controller) return;
      request.current = null;
      setStreaming(false);
      setStatus(null);
      if (!result.ok) setError(result.code);
      // An answer that never started leaves no empty bubble.
      setMessages((now) => (now.at(-1)?.content === "" ? now.slice(0, -1) : now));
    },
    [lang, prefs],
  );

  const send = (question: string) => {
    if (streaming) return;
    void ask([...messages, { role: "user", content: question }]);
  };
  const retry = () => {
    const last = messages.map((m) => m.role).lastIndexOf("user");
    if (last >= 0 && !streaming) void ask(messages.slice(0, last + 1));
  };
  const reset = () => {
    request.current?.abort();
    request.current = null;
    setStreaming(false);
    setStatus(null);
    setError(null);
    setMessages([]);
  };
  const stop = () => request.current?.abort();

  const big = saved?.big === true;
  const normal: Box = clampBox(saved ?? defaultBox(view), view);
  const box = big ? bigBox(view) : normal;
  const changeBox = (next: Box, commit: boolean) => {
    const value = { ...next, big: false };
    setSaved(value);
    if (commit) saveBox(value);
  };
  const toggleBig = () => {
    const value = { ...normal, big: !big };
    setSaved(value);
    saveBox(value);
  };

  if (!open) {
    return (
      <button ref={launcher} type="button" className="chat-fab" aria-label={t.chatOpen} onClick={openWindow}>
        <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20.5l1.4-4.6A8 8 0 1 1 21 12z" />
        </svg>
      </button>
    );
  }
  return (
    <ChatPanel
      lang={lang}
      messages={messages}
      streaming={streaming}
      status={status}
      error={error}
      box={box}
      big={big}
      onBox={changeBox}
      onToggleBig={toggleBig}
      onClose={() => setOpen(false)}
      onSend={send}
      onStop={stop}
      onRetry={retry}
      onReset={reset}
    />
  );
}
