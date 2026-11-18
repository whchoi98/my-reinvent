from datetime import datetime, timezone

import pytest

from reinvent.errors import ReinventError
from reinvent.generate.store import abstract_key, detail_key, facts_key, input_hash
from reinvent.normalize.model import Normalized, Session, SessionTime, Speaker, Video
from reinvent.normalize.publish import build_facets, index_entry, pick, publish_sessions, session_detail
from reinvent.store import LocalStore
from reinvent.transcript import caption_key, source_hash

NOW = datetime(2026, 11, 18, 3, 0, tzinfo=timezone.utc)


def catalog_session():
    return Session(
        key="2026-ANT319", year=2026, code="ANT319",
        title={"en": "Tips for querying Apache Iceberg", "ko": None},
        abstract={"en": "Learn practical strategies. Walk away with a plan.", "ko": None},
        source_abstract="catalog", type="chalk-talk", level=300,
        topics=["analytics"], services=["amazon-redshift"], roles=["data-engineer"],
        industries=["financial-services"], interests=["cost-optimization"], features=["discussion"],
        times=[
            SessionTime("2026-11-30", "16:00", "17:00", "mgm-grand", "MGM Grand | Level 3 | Premier 311"),
            SessionTime("2026-12-02", "10:00", "11:00", "venetian", "Venetian | Level 2 | Titian 2204"),
        ],
        speakers=[Speaker("Nita Shah", "AWS", "Sr. WW SSA SQL Analytics")],
        new_launch=True,
    )


def video_session():
    return Session(
        key="2025-CMP307", year=2025, code="CMP307",
        title={"en": "Graviton", "ko": "그래비톤"},
        abstract={"en": "The abstract.", "ko": None},
        source_abstract="youtube-description", type="breakout-session", level=300, topics=["compute"],
        video=Video("vidCMP30700", "https://www.youtube.com/watch?v=vidCMP30700", 2649, "2025-12-07"),
    )


LABELS_2026 = {
    "type": {"chalk-talk": "Chalk talk"},
    "topic": {"analytics": "Analytics"},
    "service": {"amazon-redshift": "Amazon Redshift"},
    "role": {"data-engineer": "Data Engineer"},
    "industry": {"financial-services": "Financial Services"},
    "interest": {"cost-optimization": "Cost Optimization"},
    "feature": {"discussion": "Discussion"},
    "venue": {"mgm-grand": "MGM Grand", "venetian": "Venetian"},
}


def test_pick_falls_back_to_english():
    assert pick({"en": "Graviton", "ko": "그래비톤"}, "ko") == "그래비톤"
    assert pick({"en": "Graviton", "ko": None}, "ko") == "Graviton"
    assert pick({"en": None, "ko": None}, "en") == ""


def test_index_entry_for_a_catalog_session():
    assert index_entry(catalog_session(), "ko") == {
        "key": "2026-ANT319",
        "code": "ANT319",
        "title": "Tips for querying Apache Iceberg",
        "titleOriginal": "Tips for querying Apache Iceberg",
        "oneLine": "Learn practical strategies.",
        "type": "chalk-talk",
        "level": 300,
        "topics": ["analytics"],
        "services": ["amazon-redshift"],
        "roles": ["data-engineer"],
        "industries": ["financial-services"],
        "interests": ["cost-optimization"],
        "times": [
            {"date": "2026-11-30", "start": "16:00", "end": "17:00", "venue": "mgm-grand",
             "room": "MGM Grand | Level 3 | Premier 311"},
            {"date": "2026-12-02", "start": "10:00", "end": "11:00", "venue": "venetian",
             "room": "Venetian | Level 2 | Titian 2204"},
        ],
        "speakers": ["Nita Shah"],
        "video": None,
        "hasDetail": False,
        "newLaunch": True,
    }


def test_index_entry_keeps_the_original_title_in_every_language():
    korean = index_entry(video_session(), "ko")
    assert korean["title"] == "Graviton"
    assert korean["titleOriginal"] == "Graviton"
    assert korean["video"] == {"id": "vidCMP30700", "durationSec": 2649}
    assert korean["times"] == [] and korean["speakers"] == []
    assert index_entry(video_session(), "en")["title"] == "Graviton"


def test_abstract_text_may_be_korean_but_the_title_never_is():
    session = video_session()
    session.abstract = {"en": "The abstract. More.", "ko": "초록입니다. 더 있습니다."}
    assert index_entry(session, "ko")["oneLine"] == "초록입니다."
    assert index_entry(session, "en")["oneLine"] == "The abstract."
    detail = session_detail(session, has_transcript=False)
    assert detail["abstract"] == {"ko": "초록입니다. 더 있습니다.", "en": "The abstract. More."}
    assert detail["title"] == {"ko": "Graviton", "en": "Graviton"}


def test_facets_list_used_values_with_names_in_the_language():
    normalized = Normalized(2026, [catalog_session()], LABELS_2026)
    korean = build_facets(normalized, "ko")
    assert sorted(korean) == ["day", "industry", "interest", "level", "role", "service", "topic", "type", "venue"]
    assert korean["topic"] == [{"id": "analytics", "label": "분석"}]
    assert korean["service"] == [{"id": "amazon-redshift", "label": "Amazon Redshift"}]
    assert korean["type"] == [{"id": "chalk-talk", "label": "초크 토크"}]
    assert korean["level"] == [{"id": 300, "label": "300 – 고급"}]
    assert korean["venue"] == [{"id": "mgm-grand", "label": "MGM Grand"}, {"id": "venetian", "label": "Venetian"}]
    assert korean["day"] == [
        {"id": "2026-11-30", "label": "11월 30일 (월)"},
        {"id": "2026-12-02", "label": "12월 2일 (수)"},
    ]
    english = build_facets(normalized, "en")
    assert english["topic"] == [{"id": "analytics", "label": "Analytics"}]
    assert english["day"][0] == {"id": "2026-11-30", "label": "Mon, Nov 30"}


def test_session_detail_shape():
    detail = session_detail(video_session(), has_transcript=True)
    assert detail == {
        "key": "2025-CMP307",
        "year": 2025,
        "code": "CMP307",
        "title": {"ko": "Graviton", "en": "Graviton"},
        "oneLine": {"ko": "The abstract.", "en": "The abstract."},
        "abstract": {"ko": "The abstract.", "en": "The abstract."},
        "type": "breakout-session",
        "level": 300,
        "tags": {"topics": ["compute"], "services": [], "roles": [], "industries": [], "interests": []},
        "speakers": [],
        "times": [],
        "video": {"id": "vidCMP30700", "url": "https://www.youtube.com/watch?v=vidCMP30700",
                  "durationSec": 2649, "publishedAt": "2025-12-07", "thumb": None},
        "summary": None,
        "detail": None,
        "chapters": [],
        "whatsNew": [],
        "related": [],
        "download": None,
        "source": {"abstract": "youtube-description", "transcript": True},
        "generated": None,
    }
    catalog = session_detail(catalog_session(), has_transcript=False)
    assert catalog["speakers"] == [{"name": "Nita Shah", "company": "AWS", "title": "Sr. WW SSA SQL Analytics"}]
    assert catalog["video"] is None
    assert catalog["source"] == {"abstract": "catalog", "transcript": False}


def test_publish_writes_both_indexes_and_one_file_per_session(tmp_path):
    store = LocalStore(tmp_path)
    store.write_json("raw/youtube/2025/captions/_index.json", {"vidCMP30700": {"lang": "en", "asr": False, "events": 9}})
    other = video_session()
    other.key, other.code, other.video = "2025-yt-vidNOCAP000", None, Video("vidNOCAP000", "u", 60, "2025-12-08")
    publish_sessions(store, Normalized(2025, [video_session(), other], {"type": {"breakout-session": "Breakout session"},
                                                                         "topic": {"compute": "Compute"}}), now=NOW)

    korean = store.read_json("public/data/2025/index.ko.json")
    assert (korean["year"], korean["lang"], korean["generatedAt"]) == (2025, "ko", "2026-11-18T03:00:00+00:00")
    assert [s["key"] for s in korean["sessions"]] == ["2025-CMP307", "2025-yt-vidNOCAP000"]
    assert korean["facets"]["topic"] == [{"id": "compute", "label": "컴퓨팅"}]
    assert store.read_json("public/data/2025/index.en.json")["lang"] == "en"
    assert store.read_json("public/data/2025/sessions/2025-CMP307.json")["source"]["transcript"] is True
    assert store.read_json("public/data/2025/sessions/2025-yt-vidNOCAP000.json")["source"]["transcript"] is False
    assert store.list("public/data/2025") == [
        "public/data/2025/index.en.json",
        "public/data/2025/index.ko.json",
        "public/data/2025/labels.en.json",
        "public/data/2025/labels.ko.json",
        "public/data/2025/sessions/2025-CMP307.json",
        "public/data/2025/sessions/2025-yt-vidNOCAP000.json",
    ]


def test_publish_writes_the_facet_names_alone_for_each_language(tmp_path):
    store = LocalStore(tmp_path)
    publish_sessions(store, Normalized(2026, [catalog_session()], LABELS_2026), now=NOW)
    for lang in ("ko", "en"):
        labels = store.read_json(f"public/data/2026/labels.{lang}.json")
        index = store.read_json(f"public/data/2026/index.{lang}.json")
        assert set(labels) == {"year", "lang", "generatedAt", "facets"}
        assert (labels["year"], labels["lang"], labels["generatedAt"]) == (2026, lang, "2026-11-18T03:00:00+00:00")
        assert labels["facets"] == index["facets"]
    assert store.read_json("public/data/2026/labels.en.json")["facets"]["venue"] == [
        {"id": "mgm-grand", "label": "MGM Grand"}, {"id": "venetian", "label": "Venetian"},
    ]


def test_publish_removes_detail_files_of_sessions_that_are_gone(tmp_path):
    store = LocalStore(tmp_path)
    store.write_json("public/data/2025/sessions/2025-OLD999.json", {"key": "2025-OLD999"})
    store.write_json("public/data/2026/sessions/2026-KEEP01.json", {"key": "2026-KEEP01"})
    publish_sessions(store, Normalized(2025, [video_session()], {}), now=NOW)
    assert store.list("public/data/2025/sessions") == ["public/data/2025/sessions/2025-CMP307.json"]
    assert store.exists("public/data/2026/sessions/2026-KEEP01.json")


def test_publish_refuses_an_empty_session_list(tmp_path):
    store = LocalStore(tmp_path)
    store.write_json("public/data/2025/sessions/2025-OLD999.json", {"key": "2025-OLD999"})
    with pytest.raises(ReinventError, match="no sessions to publish for 2025"):
        publish_sessions(store, Normalized(2025, [], {}), now=NOW)
    assert store.exists("public/data/2025/sessions/2025-OLD999.json")


def generated_for(session):
    return {"key": session.key, "inputHash": input_hash(session), "promptVersion": "abstract-ko-1",
            "model": "global.anthropic.claude-sonnet-5-5", "at": "2026-11-18T09:00:00+00:00",
            "oneLine": {"ko": "Apache Iceberg 질의를 빠르게 하는 요령"},
            "summary": {"ko": {"text": "요약 문장입니다.", "points": ["하나", "둘", "셋"]}}}


def test_index_entry_uses_the_generated_korean_one_liner():
    session = catalog_session()
    generated = generated_for(session)
    assert index_entry(session, "ko", generated)["oneLine"] == "Apache Iceberg 질의를 빠르게 하는 요령"
    assert index_entry(session, "en", generated)["oneLine"] == "Learn practical strategies."
    assert index_entry(session, "ko")["oneLine"] == "Learn practical strategies."


def test_session_detail_carries_generated_text_and_thumbnail():
    session = video_session()
    detail = session_detail(session, False, generated_for(session), "/img/2025/2025-CMP307.jpg")
    assert detail["oneLine"] == {"ko": "Apache Iceberg 질의를 빠르게 하는 요령", "en": "The abstract."}
    assert detail["summary"] == {"ko": {"text": "요약 문장입니다.", "points": ["하나", "둘", "셋"]}, "en": None}
    assert detail["generated"] == {"model": "global.anthropic.claude-sonnet-5-5",
                                   "at": "2026-11-18T09:00:00+00:00", "promptVersion": "abstract-ko-1"}
    assert detail["video"]["thumb"] == "/img/2025/2025-CMP307.jpg"


def test_session_detail_without_generated_text():
    detail = session_detail(video_session(), False)
    assert detail["oneLine"] == {"ko": "The abstract.", "en": "The abstract."}
    assert detail["summary"] is None
    assert detail["generated"] is None
    assert detail["video"]["thumb"] is None


def test_publish_merges_fresh_text_and_ignores_stale_text(tmp_path):
    store = LocalStore(tmp_path)
    session = catalog_session()
    store.write_json(abstract_key(2026, session.key), generated_for(session))
    publish_sessions(store, Normalized(2026, [session], LABELS_2026), now=NOW)
    assert store.read_json("public/data/2026/index.ko.json")["sessions"][0]["oneLine"].startswith("Apache Iceberg 질의")
    assert store.read_json("public/data/2026/sessions/2026-ANT319.json")["summary"]["ko"]["points"] == ["하나", "둘", "셋"]

    session.abstract["en"] = "The catalog changed this abstract. It is new."
    publish_sessions(store, Normalized(2026, [session], LABELS_2026), now=NOW)
    assert store.read_json("public/data/2026/index.ko.json")["sessions"][0]["oneLine"] == "The catalog changed this abstract."
    assert store.read_json("public/data/2026/sessions/2026-ANT319.json")["summary"] is None


def test_publish_keeps_text_from_an_older_prompt_version_while_regeneration_is_pending(tmp_path):
    store = LocalStore(tmp_path)
    session = catalog_session()
    record = generated_for(session)
    record["promptVersion"] = "abstract-ko-0"
    store.write_json(abstract_key(2026, session.key), record)
    publish_sessions(store, Normalized(2026, [session], LABELS_2026), now=NOW)
    assert store.read_json("public/data/2026/index.ko.json")["sessions"][0]["oneLine"].startswith("Apache Iceberg 질의")
    assert store.read_json("public/data/2026/sessions/2026-ANT319.json")["summary"]["ko"]["points"] == ["하나", "둘", "셋"]


def test_publish_points_at_a_stored_thumbnail(tmp_path):
    store = LocalStore(tmp_path)
    session = video_session()
    store.write_bytes("public/img/2025/2025-CMP307.jpg", b"jpeg")
    publish_sessions(store, Normalized(2025, [session], {}), now=NOW)
    assert store.read_json("public/data/2025/sessions/2025-CMP307.json")["video"]["thumb"] == "/img/2025/2025-CMP307.jpg"


VOCABULARY = {
    "topic": {"architecture": "Architecture"}, "interest": {"cost-optimization": "Cost Optimization"},
    "role": {"developer-engineer": "Developer / Engineer"}, "service": {"amazon-ec2": "Amazon EC2"},
}


def written_records(store, session, caption=b"caption"):
    source = source_hash(session, caption)
    store.write_json("raw/youtube/2025/captions/_index.json", {session.video.id: {"lang": "en", "asr": False, "events": 2}})
    store.write_bytes(caption_key(2025, session.video.id), caption)
    store.write_json(facts_key(2025, session.key), {
        "key": session.key, "inputHash": source, "promptVersion": "facts-1",
        "facts": {
            "serviceIds": ["amazon-ec2"],
            "speakers": [{"name": "Ana Lee", "title": "Principal SA", "company": "AWS"}],
            "tags": {"topics": ["compute", "architecture"], "interests": ["cost-optimization"],
                     "roles": ["developer-engineer"], "industries": []},
        },
    })
    store.write_json(detail_key(2025, session.key), {
        "key": session.key, "inputHash": source, "promptVersion": "detail-1", "model": "m", "at": "2026-11-18T03:00:00+00:00",
        "oneLine": {"ko": "한 줄 소개", "en": "One line."},
        "summary": {"ko": {"text": "요약입니다.", "points": ["하나"]}, "en": {"text": "Summary.", "points": ["One"]}},
        "chapters": [{"startSec": 0, "title": {"ko": "소개", "en": "Intro"}}],
        "detail": {"ko": "## 소개\n[00:00](#t=0)\n\n본문입니다.", "en": "## Intro\n[00:00](#t=0)\n\nBody."},
        "removed": [], "styleFixed": False,
    })


def test_publish_merges_the_write_up_of_a_session_with_a_caption(tmp_path):
    store = LocalStore(tmp_path / "data")
    session = video_session()
    written_records(store, session)
    labels = {"topic": {"compute": "Compute"}, "type": {"breakout-session": "Breakout session"}}
    counts = publish_sessions(store, Normalized(2025, [session], labels), vocabulary=VOCABULARY, now=NOW)
    assert counts == {"sessions": 1, "merged": 1, "notCurrent": 0, "rejected": 0}
    for lang, line in (("ko", "한 줄 소개"), ("en", "One line.")):
        entry = store.read_json(f"public/data/2025/index.{lang}.json")["sessions"][0]
        assert entry["oneLine"] == line and entry["hasDetail"] is True
        assert entry["topics"] == ["compute", "architecture"] and entry["services"] == ["amazon-ec2"]
        assert entry["roles"] == ["developer-engineer"] and entry["interests"] == ["cost-optimization"]
    detail = store.read_json("public/data/2025/sessions/2025-CMP307.json")
    assert detail["oneLine"] == {"ko": "한 줄 소개", "en": "One line."}
    assert detail["summary"]["en"] == {"text": "Summary.", "points": ["One"]}
    assert detail["detail"]["ko"].startswith("## 소개") and detail["chapters"][0]["title"]["en"] == "Intro"
    assert detail["speakers"] == [{"name": "Ana Lee", "company": "AWS", "title": "Principal SA"}]
    assert detail["tags"]["services"] == ["amazon-ec2"]
    assert detail["generated"] == {"model": "m", "at": "2026-11-18T03:00:00+00:00", "promptVersion": "detail-1"}
    facets = store.read_json("public/data/2025/labels.en.json")["facets"]
    assert {"id": "amazon-ec2", "label": "Amazon EC2"} in facets["service"]
    assert {"id": "architecture", "label": "Architecture"} in facets["topic"]
    assert {"id": "compute", "label": "Compute"} in facets["topic"]
    assert session.topics == ["compute"] and session.speakers == []  # the input is not changed


def test_publish_ignores_a_write_up_of_another_caption(tmp_path):
    store = LocalStore(tmp_path / "data")
    session = video_session()
    written_records(store, session)
    store.write_bytes(caption_key(2025, session.video.id), b"a newer caption")
    counts = publish_sessions(store, Normalized(2025, [session], {}), now=NOW)
    assert counts == {"sessions": 1, "merged": 0, "notCurrent": 1, "rejected": 0}
    detail = store.read_json("public/data/2025/sessions/2025-CMP307.json")
    assert detail["detail"] is None and detail["chapters"] == [] and detail["summary"] is None
    entry = store.read_json("public/data/2025/index.ko.json")["sessions"][0]
    assert entry["hasDetail"] is False and entry["services"] == []


def test_publish_needs_the_facts_and_the_write_up_together(tmp_path):
    store = LocalStore(tmp_path / "data")
    session = video_session()
    written_records(store, session)
    store.delete(facts_key(2025, session.key))
    counts = publish_sessions(store, Normalized(2025, [session], {}), now=NOW)
    assert counts == {"sessions": 1, "merged": 0, "notCurrent": 1, "rejected": 0}
    assert store.read_json("public/data/2025/sessions/2025-CMP307.json")["detail"] is None


def test_a_session_keeps_the_speakers_it_already_has(tmp_path):
    store = LocalStore(tmp_path / "data")
    session = video_session()
    session.speakers = [Speaker("Known Speaker", "AWS", None)]
    written_records(store, session)
    publish_sessions(store, Normalized(2025, [session], {}), now=NOW)
    detail = store.read_json("public/data/2025/sessions/2025-CMP307.json")
    assert [speaker["name"] for speaker in detail["speakers"]] == ["Known Speaker"]


@pytest.mark.parametrize("lang, text", [
    ("ko", "## 소개\n[00:00](#t=0)\n\n[문서](https://example.com)를 봅니다."),
    ("en", "## Intro\n[00:00](#t=0)\n\n[late](#t=99999)."),
])
def test_a_current_write_up_with_a_bad_link_is_rejected_and_not_merged(tmp_path, lang, text):
    store = LocalStore(tmp_path / "data")
    session = video_session()
    written_records(store, session)
    record = store.read_json(detail_key(2025, session.key))
    record["detail"][lang] = text
    store.write_json(detail_key(2025, session.key), record)
    counts = publish_sessions(store, Normalized(2025, [session], {}), now=NOW)
    assert counts == {"sessions": 1, "merged": 0, "notCurrent": 0, "rejected": 1}
    assert store.read_json("public/data/2025/sessions/2025-CMP307.json")["detail"] is None
    assert store.read_json("public/data/2025/index.ko.json")["sessions"][0]["hasDetail"] is False


def test_publish_counts_nothing_without_a_write_up(tmp_path):
    counts = publish_sessions(LocalStore(tmp_path), Normalized(2025, [video_session()], {}), now=NOW)
    assert counts == {"sessions": 1, "merged": 0, "notCurrent": 0, "rejected": 0}
