"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { ChatPanel } from "@/components/chat/chat-panel";
import { applyEvent, fitRequest, streamChat, type ChatFailure } from "@/lib/chat/client";
import {
  bigBox, clampBox, defaultBox, loadBox, loadMessages, saveBox, saveMessages,
  type Box, type SavedBox, type View,
} from "@/lib/chat/local";
import type { ChatMessage, ToolName } from "@/lib/chat/types";
import { hasPrefs } from "@/lib/recommend";
import type { Lang } from "@/lib/site";
import { usePrefs } from "@/lib/use-stored";

const viewport = (): View => ({ w: window.innerWidth, h: window.innerHeight });

/**
 * The assistant's window and its conversation. It is loaded when the window is first opened and then stays
 * mounted (hidden while closed), so an answer keeps arriving and the conversation survives navigation.
 */
export default function ChatWindow({ lang, open, onClose }: { lang: Lang; open: boolean; onClose(): void }) {
  const [prefs] = usePrefs();
  const [view, setView] = useState<View>(viewport);
  const [saved, setSaved] = useState<SavedBox | null>(loadBox);
  const [messages, setMessages] = useState<ChatMessage[]>(loadMessages);
  const [streaming, setStreaming] = useState(false);
  const [status, setStatus] = useState<ToolName | null>(null);
  const [error, setError] = useState<ChatFailure | null>(null);
  const request = useRef<AbortController | null>(null);

  // This component only ever renders in the browser (it is loaded on demand), so storage can be read at once.
  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => {
    if (!streaming) saveMessages(messages);
  }, [streaming, messages]);
  useEffect(() => {
    if (!open) return;
    setView(viewport());
    const onResize = () => setView(viewport());
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [open]);

  const ask = useCallback(
    async (history: ChatMessage[]) => {
      const controller = new AbortController();
      request.current = controller;
      setMessages([...history, { role: "assistant", content: "" }]);
      setStreaming(true);
      setStatus(null);
      setError(null);
      const result = await streamChat(
        fitRequest({ lang, messages: history, ...(hasPrefs(prefs) ? { prefs } : {}) }),
        {
          signal: controller.signal,
          onEvent(event) {
            if (event.type === "status") setStatus(event.tool);
            if (event.type === "text") setStatus(null);
            if (event.type === "text" || event.type === "reset") {
              setMessages((now) => now.map((m, i) => (i === now.length - 1 ? { ...m, content: applyEvent(m.content, event) } : m)));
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

  if (!open) return null;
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
      onClose={onClose}
      onSend={send}
      onStop={stop}
      onRetry={retry}
      onReset={reset}
    />
  );
}
