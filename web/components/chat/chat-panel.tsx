"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";

import { MessageList } from "@/components/chat/chat-message";
import type { ChatFailure } from "@/lib/chat/client";
import { isBlankText } from "@/lib/chat/validate";
import { FULL_SCREEN_BELOW, KEY_STEP, clampBox, resizeBox, type Box } from "@/lib/chat/local";
import type { ChatMessage, ToolName } from "@/lib/chat/types";
import type { Lang } from "@/lib/site";
import { text, type Text } from "@/lib/text";

export type ChatPanelProps = {
  lang: Lang;
  messages: ChatMessage[];
  streaming: boolean;
  status: ToolName | null;
  error: ChatFailure | null;
  /** Where the window is now (the enlarged box while `big`). */
  box: Box;
  big: boolean;
  /** `commit` is true when a move or resize is finished and worth remembering. */
  onBox(box: Box, commit: boolean): void;
  onToggleBig(): void;
  onClose(): void;
  onSend(question: string): void;
  onStop(): void;
  onRetry(): void;
  onReset(): void;
};

const TOOL_TEXT: Record<ToolName, keyof Text> = {
  search_sessions: "chatToolSearch",
  get_session: "chatToolSession",
  search_whats_new: "chatToolNews",
  aws_knowledge: "chatToolDocs",
};
const ERROR_TEXT: Record<ChatFailure, keyof Text> = {
  rate: "chatErrRate",
  budget: "chatErrBudget",
  blocked: "chatErrBlocked",
  offline: "chatErrOffline",
  failed: "chatErrFailed",
  invalid: "chatErrFailed",
};
const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

/** Whether the window fills the screen (a phone), kept up to date when the browser window changes size. */
function usePhone(): boolean {
  const [phone, setPhone] = useState(() => typeof window !== "undefined" && window.innerWidth < FULL_SCREEN_BELOW);
  useEffect(() => {
    const update = () => setPhone(window.innerWidth < FULL_SCREEN_BELOW);
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);
  return phone;
}

const view = () => ({ w: window.innerWidth, h: window.innerHeight });
const fullScreen = () => window.innerWidth < FULL_SCREEN_BELOW;

function Icon({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

/** The chat window: header (drag handle), conversation, input line and a resize grip. */
export function ChatPanel(props: ChatPanelProps) {
  const { lang, messages, streaming, status, error, box, big, onBox } = props;
  const t = text(lang);
  const [draft, setDraft] = useState("");
  const input = useRef<HTMLTextAreaElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const phone = usePhone();
  const close = useRef(props.onClose);
  close.current = props.onClose;
  const [arrived, setArrived] = useState(false);
  const wasStreaming = useRef(streaming);
  const gesture = useRef<{ kind: "move" | "size"; px: number; py: number; start: Box } | null>(null);

  useEffect(() => input.current?.focus(), []);
  // The screen reader hears that an answer finished, once, instead of every chunk of it.
  useEffect(() => {
    if (streaming) setArrived(false);
    else if (wasStreaming.current && !error && messages.at(-1)?.role === "assistant" && messages.at(-1)?.content) setArrived(true);
    if (messages.length === 0) setArrived(false);
    wasStreaming.current = streaming;
  }, [streaming, error, messages]);
  // Esc closes the window wherever the focus is, except while an input method is composing text.
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape" && !event.isComposing) close.current();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
  useEffect(() => {
    const el = list.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [messages, status, error]);
  useEffect(() => {
    const el = input.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
  }, [draft]);

  const begin = (kind: "move" | "size") => (event: PointerEvent<HTMLElement>) => {
    if (big || fullScreen() || event.button !== 0 || (event.target as Element).closest("button")) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    gesture.current = { kind, px: event.clientX, py: event.clientY, start: box };
  };
  const drag = (event: PointerEvent<HTMLElement>) => {
    const g = gesture.current;
    if (!g) return;
    const dx = event.clientX - g.px;
    const dy = event.clientY - g.py;
    onBox(g.kind === "move" ? clampBox({ ...g.start, x: g.start.x + dx, y: g.start.y + dy }, view()) : resizeBox(g.start, dx, dy, view()), false);
  };
  const end = () => {
    if (gesture.current) onBox(box, true);
    gesture.current = null;
  };
  const arrow = (event: KeyboardEvent<HTMLElement>) => {
    const step = ARROWS[event.key];
    if (!step || big || fullScreen() || event.target !== event.currentTarget) return;
    event.preventDefault();
    onBox(clampBox({ ...box, x: box.x + step[0] * KEY_STEP, y: box.y + step[1] * KEY_STEP }, view()), true);
  };

  const submit = () => {
    const question = draft.trim();
    if (isBlankText(question) || streaming) return;
    setDraft("");
    stick.current = true;
    props.onSend(question);
  };
  const press = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submit();
    }
  };
  const ask = (question: string) => {
    props.onSend(question);
    input.current?.focus();
  };
  const reset = () => {
    props.onReset();
    input.current?.focus();
  };
  const examples = [t.chatEx1, t.chatEx2, t.chatEx3].filter((example) => !isBlankText(example));
  const announcement = streaming && status ? (t[TOOL_TEXT[status]] as string) : error ? (t[ERROR_TEXT[error]] as string) : arrived ? t.chatArrived : "";
  const style = { "--cx": `${box.x}px`, "--cy": `${box.y}px`, "--cw": `${box.w}px`, "--ch": `${box.h}px` } as React.CSSProperties;

  return (
    <section
      className={big ? "chat-win" : "chat-win sizable"}
      role="dialog"
      aria-label={t.chatName}
      style={style}
    >
      <header className="chat-head">
        <div
          className="chat-drag"
          {...(phone ? {} : { tabIndex: 0, role: "group", "aria-label": t.chatMove })}
          onPointerDown={begin("move")}
          onPointerMove={drag}
          onPointerUp={end}
          onPointerCancel={end}
          onKeyDown={arrow}
        >
          <strong>{t.chatName}</strong>
          <span>{t.chatSub}</span>
        </div>
        <div className="chat-tools">
          {messages.length > 0 && (
            <button type="button" className="chat-tool chat-new" onClick={reset}>{t.chatNew}</button>
          )}
          <button
            type="button"
            className="chat-tool chat-big"
            aria-pressed={big}
            aria-label={big ? t.chatRestore : t.chatEnlarge}
            title={big ? t.chatRestore : t.chatEnlarge}
            onClick={props.onToggleBig}
          >
            <Icon d={big ? "M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" : "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"} />
          </button>
          <button type="button" className="chat-tool" aria-label={t.chatClose} title={t.chatClose} onClick={props.onClose}>
            <Icon d="M6 6l12 12M18 6L6 18" />
          </button>
        </div>
      </header>
      <p className="chat-note">{t.chatNotice}</p>
      <p className="sr" role="status">{announcement}</p>
      <div
        className="chat-list"
        ref={list}
        onScroll={(event) => {
          const el = event.currentTarget;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
        }}
        onClick={(event) => {
          // On a phone the window covers the page, so following a link closes it.
          if (fullScreen() && (event.target as Element).closest("a")) props.onClose();
        }}
      >
        {messages.length === 0 && (
          <div className="chat-intro">
            <p>{t.chatIntro}</p>
            {examples.map((example) => (
              <button key={example} type="button" className="chat-ex" onClick={() => ask(example)}>{example}</button>
            ))}
          </div>
        )}
        <MessageList messages={messages} />
        {streaming && status && <p className="chat-status">{t[TOOL_TEXT[status]] as string}</p>}
        {error && (
          <div className="cm cm-bot chat-error">
            <p>{t[ERROR_TEXT[error]] as string}</p>
            <button type="button" className="btn" onClick={props.onRetry}>{t.chatRetry}</button>
          </div>
        )}
      </div>
      <form
        className="chat-form"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <textarea
          ref={input}
          rows={1}
          value={draft}
          maxLength={1000}
          aria-label={t.chatInputLabel}
          placeholder={t.chatInputPh}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={press}
        />
        {streaming ? (
          <button type="button" className="btn" aria-label={t.chatStop} onClick={props.onStop}>
            <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true"><rect x="5" y="5" width="14" height="14" rx="2" /></svg>
            <span>{t.chatStop}</span>
          </button>
        ) : (
          <button type="submit" className="btn btn-primary" aria-label={t.chatSend} disabled={isBlankText(draft)}>
            <span>{t.chatSend}</span>
          </button>
        )}
      </form>
      {!big && (
        <div
          className="chat-grip"
          aria-hidden="true"
          title={t.chatResize}
          onPointerDown={begin("size")}
          onPointerMove={drag}
          onPointerUp={end}
          onPointerCancel={end}
        />
      )}
    </section>
  );
}
