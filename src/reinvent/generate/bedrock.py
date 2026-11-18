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

    def complete(self, prompt: str, schema: dict, max_tokens: int) -> tuple[dict, Usage]: ...


class BedrockJson:
    """Sonnet on Bedrock, answering with JSON that follows a schema."""

    def __init__(self, model: str, region: str) -> None:
        from anthropic import AnthropicBedrock  # imported here so the tests need no AWS setup

        self.model = model
        self._client = AnthropicBedrock(aws_region=region)

    def complete(self, prompt: str, schema: dict, max_tokens: int) -> tuple[dict, Usage]:
        import anthropic

        try:
            response = self._client.messages.create(
                model=self.model,
                max_tokens=max_tokens,
                messages=[{"role": "user", "content": prompt}],
                output_config={"format": {"type": "json_schema", "schema": schema}},
            )
        except anthropic.APIError as error:
            raise GenerateError(f"model call failed: {type(error).__name__}: {error}") from None
        usage = Usage(response.usage.input_tokens, response.usage.output_tokens)
        if response.stop_reason != "end_turn":
            raise GenerateError(f"the model stopped with {response.stop_reason}")
        text = next((block.text for block in response.content if block.type == "text"), "")
        try:
            return json.loads(text), usage
        except json.JSONDecodeError as error:
            raise GenerateError(f"the model answer is not JSON: {error}") from None
