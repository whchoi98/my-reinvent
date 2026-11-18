from reinvent.normalize.model import Session
from reinvent.transcript import caption_key, paragraphs, render, source_hash, stamp


def event(ms, text, **extra):
    return {"tStartMs": ms, "dDurationMs": 2000, "segs": [{"utf8": text}], **extra}


def session(abstract="The abstract."):
    return Session(key="2025-CMP307", year=2025, code="CMP307", title={"en": "Graviton", "ko": None},
                   abstract={"en": abstract, "ko": None}, source_abstract="youtube-description")


def test_stamp_formats():
    assert [stamp(0), stamp(585), stamp(3600), stamp(7384)] == ["00:00", "09:45", "1:00:00", "2:03:04"]


def test_a_paragraph_closes_at_the_first_sentence_end_after_thirty_seconds():
    json3 = {"events": [
        event(0, "- [Ana] Hello."), event(4000, "This is\nthe first part"), event(31000, "and it ends here."),
        event(33000, "Second part."), event(40000, "Still second"),
    ]}
    assert paragraphs(json3) == [
        (0, "- [Ana] Hello. This is the first part and it ends here."),
        (33, "Second part. Still second"),
    ]


def test_speech_without_sentence_ends_is_cut_after_seventy_five_seconds():
    rows = paragraphs({"events": [event(second * 1000, f"word{second}") for second in range(0, 160, 10)]})
    assert [at for at, _ in rows] == [0, 90]
    assert rows[0][1].endswith("word80")


def test_rolling_automatic_events_and_broken_rows_are_skipped():
    json3 = {"events": [
        {"tStartMs": 0, "id": 1},
        {"tStartMs": 10, "wWinId": 1, "segs": [{"utf8": "hello"}, {"utf8": " world", "tOffsetMs": 300}]},
        {"tStartMs": 900, "wWinId": 1, "aAppend": 1, "segs": [{"utf8": "\n"}]},
        {"tStartMs": 1000, "segs": "bad"},
        "bad",
    ]}
    assert paragraphs(json3) == [(0, "hello world")]


def test_an_event_with_a_broken_start_is_skipped_and_curly_quotes_end_a_sentence():
    json3 = {"events": [event("later", "skipped"), event(0, "Start here."), event(31_000, "That was it.”"), event(40_000, "Next.")]}
    assert paragraphs(json3) == [(0, "Start here. That was it.”"), (40, "Next.")]


def test_render_puts_the_start_time_before_each_paragraph():
    assert render([(0, "One."), (3725, "Two.")]) == "[00:00] One.\n[1:02:05] Two."


def test_source_hash_follows_the_description_and_the_caption():
    first = source_hash(session(), b"caption")
    assert len(first) == 16
    assert source_hash(session(), b"caption") == first
    assert source_hash(session(), b"other caption") != first
    assert source_hash(session("Another abstract."), b"caption") != first


def test_caption_key():
    assert caption_key(2025, "vidCMP30700") == "raw/youtube/2025/captions/vidCMP30700.json3"
