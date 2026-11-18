import { memo } from "react";

import { Markdown } from "@/components/detail/markdown";
import type { ChatMessage } from "@/lib/chat/types";

/** One message: the visitor's words as plain text on the right, the assistant's answer as Markdown on the left. */
export const Bubble = memo(function Bubble({ message }: { message: ChatMessage }) {
  if (message.role === "user") {
    return (
      <div className="cm cm-user">
        <p>{message.content}</p>
      </div>
    );
  }
  return (
    <div className="cm cm-bot">
      <Markdown source={message.content} insideLinks awsLinks />
    </div>
  );
});

/**
 * The conversation. Typing, dragging and resizing re-render the window but not this list; while an answer
 * streams, only the message that grows renders again, because the others keep the same object.
 */
export const MessageList = memo(function MessageList({ messages }: { messages: ChatMessage[] }) {
  return (
    <>
      {messages.map((message, index) =>
        message.role === "assistant" && message.content === "" ? null : <Bubble key={index} message={message} />,
      )}
    </>
  );
});
