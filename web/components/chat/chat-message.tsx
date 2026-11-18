import { Markdown } from "@/components/detail/markdown";
import type { ChatMessage } from "@/lib/chat/types";

/** One message: the visitor's words as plain text on the right, the assistant's answer as Markdown on the left. */
export function Bubble({ message }: { message: ChatMessage }) {
  if (message.role === "user") {
    return (
      <div className="cm cm-user">
        <p>{message.content}</p>
      </div>
    );
  }
  return (
    <div className="cm cm-bot">
      <Markdown source={message.content} insideLinks />
    </div>
  );
}
