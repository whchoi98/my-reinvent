import { AnthropicBedrock } from "@anthropic-ai/bedrock-sdk";

import type { ChatModel } from "./agent";

export const CHAT_MODEL = "global.anthropic.claude-haiku-5-5";

/** The client is created on the first turn, so importing this module needs no credentials. */
export function bedrockModel(region: string, model: string = CHAT_MODEL): ChatModel {
  let client: AnthropicBedrock | undefined;
  return {
    async turn({ system, messages, tools, onText }) {
      client ??= new AnthropicBedrock({ awsRegion: region });
      const stream = client.messages.stream({
        model,
        max_tokens: 1500,
        system,
        messages: messages as never,
        ...(tools ? { tools: tools as never } : {}),
        thinking: { type: "disabled" },
        output_config: { effort: "low" },
      } as never);
      stream.on("text", (text: string) => onText(text));
      const message = await stream.finalMessage();
      const toolCalls = message.content.flatMap((block) =>
        block.type === "tool_use" ? [{ id: block.id, name: block.name, input: block.input }] : [],
      );
      const stop = message.stop_reason === "end_turn" ? "end_turn" : message.stop_reason === "tool_use" ? "tool_use" : "other";
      return { stop, content: message.content, toolCalls, inputTokens: message.usage.input_tokens, outputTokens: message.usage.output_tokens };
    },
  };
}
