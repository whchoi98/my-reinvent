from types import SimpleNamespace

import pytest

from reinvent.errors import GenerateError
from reinvent.generate.bedrock import BedrockJson

SCHEMA = {"type": "object"}


class FakeClient:
    def __init__(self, response=None, error=None):
        self.calls = []
        self.response = response
        self.error = error
        self.messages = SimpleNamespace(create=self.create)

    def create(self, **kwargs):
        self.calls.append(kwargs)
        if self.error:
            raise self.error
        return self.response


def reply(text, stop_reason="end_turn"):
    return SimpleNamespace(
        usage=SimpleNamespace(input_tokens=11, output_tokens=4), stop_reason=stop_reason,
        content=[SimpleNamespace(type="text", text=text)],
    )


def test_a_good_answer_is_parsed_and_the_call_carries_the_schema():
    client = FakeClient(reply('{"items": []}'))
    answer, usage = BedrockJson("m", "r", client=client).complete("hello", SCHEMA, 99)
    assert answer == {"items": []}
    assert (usage.input_tokens, usage.output_tokens) == (11, 4)
    assert client.calls == [{
        "model": "m", "max_tokens": 99, "messages": [{"role": "user", "content": "hello"}],
        "output_config": {"effort": "low", "format": {"type": "json_schema", "schema": SCHEMA}},
    }]


def test_any_client_error_becomes_a_generate_error():
    model = BedrockJson("m", "r", client=FakeClient(error=RuntimeError("no credentials")))
    with pytest.raises(GenerateError, match="RuntimeError"):
        model.complete("hello", SCHEMA, 99)


def test_a_cut_off_answer_reports_its_tokens():
    model = BedrockJson("m", "r", client=FakeClient(reply("{", "max_tokens")))
    with pytest.raises(GenerateError, match="max_tokens") as raised:
        model.complete("hello", SCHEMA, 99)
    assert (raised.value.usage.input_tokens, raised.value.usage.output_tokens) == (11, 4)


def test_an_answer_that_is_not_json_reports_its_tokens():
    model = BedrockJson("m", "r", client=FakeClient(reply("not json")))
    with pytest.raises(GenerateError, match="not JSON") as raised:
        model.complete("hello", SCHEMA, 99)
    assert raised.value.usage.input_tokens == 11
