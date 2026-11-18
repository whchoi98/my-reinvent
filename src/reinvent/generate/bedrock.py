from __future__ import annotations

import json
from dataclasses import dataclass
from typing import Protocol

from reinvent.errors import GenerateError


@dataclass
class Usage:
    input_tokens: int = 0
    output_tokens: int = 0

    def add(self, other: "Usage") -> None:
        self.input_tokens += other.input_tokens
        self.output_tokens += other.output_tokens


class JsonModel(Protocol):
    model: str

    def complete(
        self, prompt: str, schema: dict, max_tokens: int, system: str | None = None
    ) -> tuple[dict, Usage]: ...


class BedrockJson:
    """Sonnet on Bedrock, answering with JSON that follows a schema.

    Sonnet 5.5 thinks before it answers and thinking counts toward `max_tokens`. Content
    generation runs at low effort, where the model keeps thinking short or skips it.
    """

    def __init__(self, model: str, region: str, client=None, effort: str = "low") -> None:
        self.model = model
        self._effort = effort
        if client is None:
            from anthropic import AnthropicBedrock  # imported here so the tests need no AWS setup

            client = AnthropicBedrock(aws_region=region)
        self._client = client

    def complete(
        self, prompt: str, schema: dict, max_tokens: int, system: str | None = None
    ) -> tuple[dict, Usage]:
        request: dict = {
            "model": self.model,
            "max_tokens": max_tokens,
            "messages": [{"role": "user", "content": prompt}],
            "output_config": {"effort": self._effort, "format": {"type": "json_schema", "schema": schema}},
        }
        if system:
            request["system"] = system
        try:
            # Streamed: a long answer would otherwise run into the request timeout.
            with self._client.messages.stream(**request) as stream:
                response = stream.get_final_message()
        except Exception as error:
            raise GenerateError(f"model call failed: {type(error).__name__}: {error}") from None
        usage = Usage(response.usage.input_tokens, response.usage.output_tokens)
        if response.stop_reason != "end_turn":
            raise GenerateError(f"the model stopped with {response.stop_reason}", usage)
        text = next((block.text for block in response.content if block.type == "text"), "")
        try:
            return json.loads(text), usage
        except json.JSONDecodeError as error:
            raise GenerateError(f"the model answer is not JSON: {error}", usage) from None
