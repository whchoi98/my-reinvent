import pytest

from reinvent.errors import GenerateError
from reinvent.generate.bedrock import Usage
from reinvent.generate.facts import FACTS_MAX_TOKENS, FACTS_VERSION, clean_facts, extract_facts, facts_schema, facts_task, named_in
from reinvent.generate.session_prompt import SYSTEM, source_block
from reinvent.normalize.model import Session, Video

VOCABULARY = {
    "topic": {"compute": "Compute", "serverless": "Serverless", "storage": "Storage", "databases": "Databases"},
    "interest": {"cost-optimization": "Cost Optimization", "agentic-ai": "Agentic AI"},
    "role": {"developer-engineer": "Developer / Engineer", "devops-engineer": "DevOps Engineer"},
    "industry": {"financial-services": "Financial Services"},
    "service": {"amazon-ec2": "Amazon EC2", "aws-lambda": "AWS Lambda"},
}


def session(duration=2649):
    return Session(
        key="2025-CMP307", year=2025, code="CMP307", title={"en": "Graviton deep dive", "ko": None},
        abstract={"en": "How Graviton works.", "ko": None}, source_abstract="youtube-description",
        type="breakout-session", level=300, topics=["compute"],
        video=Video("vidCMP30700", "https://www.youtube.com/watch?v=vidCMP30700", duration, "2025-12-07"),
    )


def answer(**changes):
    base = {
        "chapters": [
            {"startSec": 600, "title": "Performance", "points": ["Benchmarks", " "]},
            {"startSec": 0, "title": "Intro", "points": ["Why Arm"]},
        ],
        "claims": [{"text": "Graviton is cheaper", "atSec": 120}],
        "services": [{"name": "amazon ec2", "features": ["Graviton4"]}, {"name": "Made Up Service", "features": []}],
        "customers": [{"name": "Acme", "what": "Moved to Graviton", "atSec": 900}],
        "numbers": [{"value": "40%", "context": "better price performance", "atSec": 130}],
        "demos": [],
        "speakers": [{"name": " Ana Lee ", "title": "Principal SA", "company": "AWS"}, {"name": "", "title": "", "company": ""}],
        "tags": {"topics": ["compute", "compute", "serverless", "storage", "databases"], "interests": ["cost-optimization"],
                 "roles": ["developer-engineer"], "industries": ["made-up"]},
    }
    base.update(changes)
    return base


class FakeModel:
    model = "fake-sonnet"

    def __init__(self, reply):
        self.reply = reply
        self.calls = []

    def complete(self, prompt, schema, max_tokens, system=None):
        self.calls.append({"prompt": prompt, "schema": schema, "max_tokens": max_tokens, "system": system})
        return self.reply, Usage(1000, 200)


def test_source_block_carries_the_session_the_description_and_the_transcript():
    block = source_block(session(), "[00:00] Hello.")
    assert "key: 2025-CMP307" in block and "title: Graviton deep dive" in block
    assert "duration: 44:09" in block
    assert "<description>\nHow Graviton works.\n</description>" in block
    assert block.endswith("<transcript>\n[00:00] Hello.\n</transcript>")


def test_the_schema_limits_tags_to_the_vocabulary():
    tags = facts_schema(VOCABULARY)["properties"]["tags"]["properties"]
    assert tags["topics"]["items"]["enum"] == ["compute", "databases", "serverless", "storage"]
    assert tags["industries"]["items"]["enum"] == ["financial-services"]
    assert "enum" not in facts_schema({})["properties"]["tags"]["properties"]["topics"]["items"]


def test_the_task_lists_the_service_names():
    assert "AWS Lambda; Amazon EC2" in facts_task(VOCABULARY)


def test_clean_facts_orders_chapters_and_keeps_known_tags():
    facts, problems = clean_facts(answer(), VOCABULARY, 2649)
    assert problems == []
    assert [chapter["startSec"] for chapter in facts["chapters"]] == [0, 600]
    assert facts["chapters"][1]["points"] == ["Benchmarks"]
    assert facts["tags"] == {"topics": ["compute", "serverless", "storage"], "interests": ["cost-optimization"],
                             "roles": ["developer-engineer"], "industries": []}
    assert facts["serviceIds"] == ["amazon-ec2"]
    assert facts["speakers"] == [{"name": "Ana Lee", "title": "Principal SA", "company": "AWS"}]


def test_clean_facts_drops_chapters_outside_the_video_and_repeats():
    chapters = [{"startSec": 0, "title": "Intro", "points": []}, {"startSec": 0, "title": "Again", "points": []},
                {"startSec": 9999, "title": "Late", "points": []}, {"startSec": 30, "title": " ", "points": []}]
    facts, problems = clean_facts(answer(chapters=chapters), VOCABULARY, 2649)
    assert [chapter["title"] for chapter in facts["chapters"]] == ["Intro"]
    assert problems == []


def test_clean_facts_reports_an_answer_without_chapters():
    _, problems = clean_facts(answer(chapters=[]), VOCABULARY, 2649)
    assert problems == ["no usable chapter"]


def test_extract_facts_sends_the_source_first_and_the_shared_system_prompt():
    model = FakeModel(answer())
    facts, usage = extract_facts(model, session(), "[00:00] Hello.", VOCABULARY)
    call = model.calls[0]
    assert call["prompt"].startswith("<session>") and call["system"] == SYSTEM
    assert call["max_tokens"] == FACTS_MAX_TOKENS
    assert facts["serviceIds"] == ["amazon-ec2"] and usage.input_tokens == 1000


def test_extract_facts_fails_with_the_tokens_it_spent():
    with pytest.raises(GenerateError, match="no usable chapter") as raised:
        extract_facts(FakeModel(answer(chapters=[])), session(), "[00:00] Hello.", VOCABULARY)
    assert raised.value.usage.output_tokens == 200


def test_clean_facts_skips_odd_chapters_blank_features_and_extra_claims():
    claims = [{"text": f"Claim {n}", "atSec": n} for n in range(20)]
    services = [{"name": "Amazon EC2", "features": ["Graviton4", " ", ""]}]
    chapters = ["bad", {"startSec": 0, "title": "Intro", "points": []}]
    facts, _ = clean_facts(answer(chapters=chapters, claims=claims, services=services), VOCABULARY, 2649)
    assert [chapter["title"] for chapter in facts["chapters"]] == ["Intro"]
    assert facts["services"][0]["features"] == ["Graviton4"] and len(facts["claims"]) == 12


def test_the_facts_version_marks_the_speaker_check():
    assert FACTS_VERSION == "facts-3"


def test_a_speaker_named_in_the_transcript_stays_and_a_title_it_does_not_spell_out_is_blanked():
    model = FakeModel(answer())
    facts, _ = extract_facts(model, session(), "[00:00] I am Ana Lee from AWS.", VOCABULARY)
    assert facts["speakers"] == [{"name": "Ana Lee", "title": "", "company": "AWS"}]


def test_a_title_must_appear_as_whole_words():
    reply = answer(speakers=[{"name": "Ana Lee", "title": "SA", "company": "Acme"}])
    facts, _ = extract_facts(FakeModel(reply), session(), "[00:00] I am Ana Lee. Usage went up at Acme Corp.", VOCABULARY)
    assert facts["speakers"] == [{"name": "Ana Lee", "title": "", "company": "Acme"}]


def test_a_speaker_named_nowhere_is_dropped():
    facts, _ = extract_facts(FakeModel(answer()), session(), "[00:00] Hello.", VOCABULARY)
    assert facts["speakers"] == []


def test_a_speaker_named_in_the_description_stays():
    described = session()
    described.abstract["en"] = "Presented by Ana Lee, Principal SA."
    facts, _ = extract_facts(FakeModel(answer()), described, "[00:00] Hello.", VOCABULARY)
    assert facts["speakers"] == [{"name": "Ana Lee", "title": "Principal SA", "company": ""}]


def test_speaker_names_match_without_case_or_spacing():
    speakers = [{"name": "ana   LEE", "title": "principal\nsa", "company": "Aws"}]
    assert named_in("Hi, I am Ana Lee,\n Principal  SA at AWS", speakers) == speakers
