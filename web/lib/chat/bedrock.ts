import { AnthropicBedrock } from "@anthropic-ai/bedrock-sdk";
import type { MessageParam, Tool } from "@anthropic-ai/sdk/resources/messages";

import type { ChatModel } from "./agent";

export const CHAT_MODEL = "global.anthropic.claude-haiku-5-5";
const MAX_OUTPUT_TOKENS = 1500;

/** The spend is computed with Haiku 5.5 prices, so only a Haiku 5.5 model id may replace the default. */
export function chatModelFromEnv(value: string | undefined): string {
  if (!value) return CHAT_MODEL;
  if (value.includes("claude-haiku-5-5")) return value;
  console.error("chat: CHAT_MODEL is ignored because it is not a claude-haiku-5-5 model");
  return CHAT_MODEL;
}

type Client = Pick<AnthropicBedrock, "messages">;

/** The client is created on the first turn, so importing this module needs no credentials. */
export function bedrockModel(region: string, model: string = CHAT_MODEL, client?: Client): ChatModel {
  let made: Client | undefined = client;
  return {
    async turn({ system, messages, tools, allowTools, onText, onUsage, signal }) {
      made ??= new AnthropicBedrock({ awsRegion: region, maxRetries: 1, timeout: 60_000 });
      const stream = made.messages.stream(
        {
          model,
          max_tokens: MAX_OUTPUT_TOKENS,
          system,
          messages: messages as MessageParam[],
          tools: tools as Tool[],
          ...(allowTools ? {} : { tool_choice: { type: "none" } }),
          thinking: { type: "disabled" },
          output_config: { effort: "low" },
        },
        { signal },
      );
      // The API states the output tokens only when a message ends. Until then the characters produced
      // stand in for them (one token per character, a deliberate over-estimate, never above the turn's limit).
      let produced = 0;
      stream.on("text", (text: string) => {
        produced += text.length;
        onText(text);
      });
      stream.on("inputJson", (partial: string) => {
        produced += partial.length;
      });
      // Usage is reported while the stream runs, so a call that is cut off is still counted.
      let inputSeen = 0;
      stream.on("streamEvent", (event) => {
        if (event.type === "message_start") {
          inputSeen = event.message.usage.input_tokens;
          onUsage?.(inputSeen, event.message.usage.output_tokens);
        } else if (event.type === "message_delta") {
          inputSeen = event.usage.input_tokens ?? inputSeen;
          onUsage?.(inputSeen, event.usage.output_tokens);
        }
      });
      let message;
      try {
        message = await stream.finalMessage();
      } catch (error) {
        const usage = stream.currentMessage?.usage;
        const input = usage?.input_tokens ?? inputSeen;
        const output = Math.max(usage?.output_tokens ?? 0, Math.min(MAX_OUTPUT_TOKENS, produced));
        if (usage || input > 0 || output > 0) onUsage?.(input, output);
        throw error;
      }
      const toolCalls = message.content.flatMap((block) =>
        block.type === "tool_use" ? [{ id: block.id, name: block.name, input: block.input }] : [],
      );
      const stop = message.stop_reason === "end_turn" ? "end_turn" : message.stop_reason === "tool_use" ? "tool_use" : "other";
      return {
        stop,
        content: message.content,
        toolCalls,
        inputTokens: message.usage.input_tokens,
        outputTokens: message.usage.output_tokens,
        stopReason: message.stop_reason ?? undefined,
      };
    },
  };
}
