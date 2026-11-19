import json
import zipfile
from datetime import datetime, timezone

import httpx
import pytest

from reinvent.cli import main
from reinvent.store import LocalStore

CATALOG_ITEM = {
    "code": "ANT319-R",
    "title": "Tips for querying Apache Iceberg",
    "abstract": "Learn practical strategies.",
    "type": "Chalk talk",
    "times": [{"date": "2026-11-30", "startTime": "16:00", "endTime": "17:00", "room": "MGM Grand | Level 3"}],
    "attributevalues": [{"attribute_id": "Topic", "value": "Analytics"}],
    "participants": [],
}

VIDEOS = {"year": 2025, "videos": [{
    "id": "vidCMP30700",
    "url": "https://www.youtube.com/watch?v=vidCMP30700",
    "title": "AWS re:Invent 2025 - Graviton (CMP307)",
    "description": "The abstract.\n\nLearn more:\n",
    "publishedAt": "2025-12-07T11:28:32Z",
    "durationSec": 2649,
    "hasCaption": True,
    "viewCount": 10,
    "playlists": ["AWS re:Invent 2025 - Compute"],
}]}

WHATSNEW = {"year": 2025, "from": "2025-11-01", "to": "2025-12-05", "fetchedAt": "x", "items": [{
    "id": "whats-new-v2#launch-a", "date": "2025-11-20", "postedAt": "2025-11-20T17:00:00Z",
    "title": "Headline", "url": "https://aws.amazon.com/x", "bodyHtml": "<p>Body.</p>",
    "products": ["amazon-eks"], "categories": ["containers"],
}]}


def run(tmp_path, *args):
    return main(["--data-dir", str(tmp_path), *args])


def test_build_uses_the_latest_catalog_snapshot(tmp_path, capsys):
    store = LocalStore(tmp_path)
    store.write_json("raw/catalog/2026/sessions-2026-11-17.json", {"total": 0, "items": []})
    store.write_json("raw/catalog/2026/sessions-2026-11-18.json", {"total": 1, "items": [CATALOG_ITEM]})
    assert run(tmp_path, "build", "--year", "2026") == 0
    output = capsys.readouterr().out
    assert "sessions: 1" in output and "write-ups" not in output
    index = store.read_json("public/data/2026/index.ko.json")
    assert [s["key"] for s in index["sessions"]] == ["2026-ANT319"]
    assert store.exists("public/data/2026/sessions/2026-ANT319.json")


def test_build_falls_back_to_videos(tmp_path):
    store = LocalStore(tmp_path)
    store.write_json("raw/youtube/2025/videos.json", VIDEOS)
    assert run(tmp_path, "build", "--year", "2025") == 0
    assert store.read_json("public/data/2025/sessions/2025-CMP307.json")["video"]["id"] == "vidCMP30700"


def test_build_without_raw_data_fails_with_a_message(tmp_path, capsys):
    assert run(tmp_path, "build", "--year", "2025") == 1
    assert "error: no raw data for 2025" in capsys.readouterr().err


def test_import_captions_reports_counts(tmp_path, capsys):
    store = LocalStore(tmp_path)
    store.write_json("raw/youtube/2025/videos.json", VIDEOS)
    bundle = tmp_path / "captions-2025.zip"
    with zipfile.ZipFile(bundle, "w") as archive:
        archive.writestr("vidCMP30700.en.json3", json.dumps({"events": [{"segs": [{"utf8": "hello"}]}]}))
    assert run(tmp_path, "import-captions", "--year", "2025", str(bundle)) == 0
    assert "imported: 1" in capsys.readouterr().out
    assert store.exists("raw/youtube/2025/captions/vidCMP30700.json3")
    assert run(tmp_path, "build", "--year", "2025") == 0
    assert store.read_json("public/data/2025/sessions/2025-CMP307.json")["source"]["transcript"] is True


def test_import_captions_needs_the_video_list(tmp_path, capsys):
    assert run(tmp_path, "import-captions", "--year", "2025", str(tmp_path)) == 1
    assert "collect-youtube" in capsys.readouterr().err


def test_build_whatsnew(tmp_path, capsys):
    store = LocalStore(tmp_path)
    store.write_json("raw/whatsnew/2025.json", WHATSNEW)
    assert run(tmp_path, "build-whatsnew", "--year", "2025") == 0
    assert "what's new items: 1 in 1 categories, 1 months, 0 insights" in capsys.readouterr().out
    assert store.read_json("public/data/whatsnew/2025.json")["items"][0]["id"] == "launch-a"
    assert store.read_json("public/data/whatsnew/2025/index.json")["total"] == 1
    assert store.exists("public/data/whatsnew/2025/items/launch-a.json")
    assert run(tmp_path, "build-whatsnew", "--year", "2026") == 1


def test_collect_catalog_skips_when_today_is_already_collected(tmp_path, capsys, monkeypatch):
    today = datetime.now(timezone.utc).date().isoformat()
    store = LocalStore(tmp_path)
    store.write_json(f"raw/catalog/2026/sessions-{today}.json", {"total": 1, "items": [CATALOG_ITEM]})
    # No access values are available: if the command tried to fetch, it would fail with a ConfigError.
    monkeypatch.setenv("REINVENT_CONFIG_DIR", str(tmp_path / "no-config"))
    monkeypatch.delenv("CATALOG_API_PROFILE_ID", raising=False)
    monkeypatch.delenv("CATALOG_WIDGET_ID", raising=False)
    assert run(tmp_path, "collect-catalog", "--year", "2026") == 0
    assert "already collected today" in capsys.readouterr().out


def test_import_captions_reports_a_missing_bundle(tmp_path, capsys):
    store = LocalStore(tmp_path)
    store.write_json("raw/youtube/2025/videos.json", VIDEOS)
    assert run(tmp_path, "import-captions", "--year", "2025", str(tmp_path / "missing.zip")) == 1
    assert "does not exist" in capsys.readouterr().err


def test_import_captions_reports_an_unusable_bundle(tmp_path, capsys):
    store = LocalStore(tmp_path)
    store.write_json("raw/youtube/2025/videos.json", VIDEOS)
    plain = tmp_path / "captions.txt"
    plain.write_text("not an archive")
    assert run(tmp_path, "import-captions", "--year", "2025", str(plain)) == 1
    assert "not a folder" in capsys.readouterr().err


def test_network_error_prints_one_line(tmp_path, capsys, monkeypatch):
    def failing(*args, **kwargs):
        raise httpx.ConnectError("connection refused")

    monkeypatch.setattr("reinvent.cli.collect_whatsnew", failing)
    assert run(tmp_path, "collect-whatsnew", "--year", "2025") == 1
    err = capsys.readouterr().err
    assert "error: ConnectError: connection refused" in err
    assert "Traceback" not in err


def test_generate_abstracts_writes_work_files(tmp_path, monkeypatch, capsys):
    from reinvent import cli
    from reinvent.generate.bedrock import Usage

    store = LocalStore(tmp_path)
    store.write_json("raw/catalog/2026/sessions-2026-11-18.json", {"total": 1, "items": [{
        "code": "AIM333", "title": "Build agents that remember", "type": "Chalk talk",
        "abstract": "Learn how to give agents short-term and long-term memory with a managed service.",
        "attributevalues": [], "times": [], "participants": [],
    }]})

    class Fake:
        model = "fake-sonnet"

        def complete(self, prompt, schema, max_tokens):
            return {"items": [{"key": "2026-AIM333", "oneLine": "에이전트에 기억을 더하는 방법",
                               "text": "에이전트에 단기 기억과 장기 기억을 더하는 방법을 다룹니다.",
                               "points": ["단기 기억", "장기 기억"]}]}, Usage(10, 5)

    monkeypatch.setattr(cli, "sonnet", lambda: Fake())
    assert cli.main(["--data-dir", str(tmp_path), "generate-abstracts", "--year", "2026"]) == 0
    assert "written: 1" in capsys.readouterr().out
    assert store.read_json("work/abstract/2026/2026-AIM333.json")["oneLine"]["ko"] == "에이전트에 기억을 더하는 방법"
    assert cli.main(["--data-dir", str(tmp_path), "build", "--year", "2026"]) == 0
    assert store.read_json("public/data/2026/index.ko.json")["sessions"][0]["oneLine"] == "에이전트에 기억을 더하는 방법"


def test_generate_whatsnew_then_build(tmp_path, monkeypatch, capsys):
    from reinvent import cli
    from reinvent.generate.bedrock import Usage

    store = LocalStore(tmp_path)
    store.write_json("raw/whatsnew/2026.json", {"year": 2026, "from": "2026-11-01", "to": "2026-12-04", "fetchedAt": "x", "items": [{
        "id": "whats-new-v2#launch-a", "date": "2026-11-17", "postedAt": "2026-11-17T18:00:00Z",
        "title": "Introducing A", "url": "https://aws.amazon.com/a/",
        "bodyHtml": "<p>A is new. It helps.</p>", "products": [], "categories": [],
    }]})

    class Fake:
        model = "fake-sonnet"

        def complete(self, prompt, schema, max_tokens):
            return {"items": [{"id": "launch-a", "title": "A 출시",
                               "summary": "A가 새로 나왔습니다. 여러 작업에 쓰는 시간을 줄이는 데 도움이 됩니다.", "category": "compute"}]}, Usage(10, 5)

    monkeypatch.setattr(cli, "sonnet", lambda: Fake())
    assert cli.main(["--data-dir", str(tmp_path), "generate-whatsnew", "--year", "2026"]) == 0
    assert cli.main(["--data-dir", str(tmp_path), "build-whatsnew", "--year", "2026"]) == 0
    item = store.read_json("public/data/whatsnew/2026.json")["items"][0]
    assert (item["title"]["ko"], item["categories"]) == ("A 출시", ["compute"])


def test_collect_thumbnails_reports_counts(tmp_path, monkeypatch, capsys):
    from reinvent import cli
    from reinvent.collectors.thumbnails import ThumbResult

    store = LocalStore(tmp_path)
    store.write_json("raw/catalog/2026/sessions-2026-11-18.json", {"total": 1, "items": [{
        "code": "AIM333", "title": "T", "type": "Chalk talk", "abstract": "A.",
        "attributevalues": [], "times": [], "participants": [],
    }]})
    monkeypatch.setattr(cli, "collect_thumbnails", lambda *args, **options: ThumbResult(saved=3, kept=2, missing=["x"]))
    assert cli.main(["--data-dir", str(tmp_path), "collect-thumbnails", "--year", "2026"]) == 0
    assert "thumbnails saved: 3  kept: 2  missing: 1" in capsys.readouterr().out


def test_generate_rejects_a_batch_size_that_is_too_large_or_small(tmp_path, monkeypatch, capsys):
    from reinvent import cli

    store = LocalStore(tmp_path)
    store.write_json("raw/catalog/2026/sessions-2026-11-18.json", {"total": 1, "items": [CATALOG_ITEM]})
    store.write_json("raw/whatsnew/2026.json", {"year": 2026, "items": []})

    def no_model():
        raise AssertionError("the model must not be created")

    monkeypatch.setattr(cli, "sonnet", no_model)
    assert run(tmp_path, "generate-abstracts", "--year", "2026", "--batch-size", "40") == 1
    assert "error: --batch-size must be between 1 and 25" in capsys.readouterr().err
    assert run(tmp_path, "generate-abstracts", "--year", "2026", "--batch-size", "0") == 1
    assert "between 1 and 25" in capsys.readouterr().err
    assert run(tmp_path, "generate-whatsnew", "--year", "2026", "--batch-size", "31") == 1
    assert "error: --batch-size must be between 1 and 30" in capsys.readouterr().err


def test_generate_abstracts_refuses_a_year_without_catalog_abstracts(tmp_path, monkeypatch, capsys):
    from reinvent import cli

    LocalStore(tmp_path).write_json("raw/youtube/2025/videos.json", VIDEOS)
    monkeypatch.setattr(cli, "sonnet", lambda: (_ for _ in ()).throw(AssertionError("no model call")))
    assert run(tmp_path, "generate-abstracts", "--year", "2025") == 1
    err = capsys.readouterr().err
    assert err.startswith("error: generate-abstracts works from catalog abstracts; 2025 comes from video descriptions")


def test_generate_abstracts_fails_when_nothing_was_written(tmp_path, monkeypatch, capsys):
    from reinvent import cli
    from reinvent.errors import GenerateError

    LocalStore(tmp_path).write_json("raw/catalog/2026/sessions-2026-11-18.json", {"total": 1, "items": [{
        "code": "AIM333", "title": "Build agents that remember", "type": "Chalk talk",
        "abstract": "Learn how to give agents short-term and long-term memory with a managed service.",
        "attributevalues": [], "times": [], "participants": [],
    }]})

    class Failing:
        model = "fake-sonnet"

        def complete(self, prompt, schema, max_tokens):
            raise GenerateError("the model refused")

    monkeypatch.setattr(cli, "sonnet", lambda: Failing())
    assert run(tmp_path, "generate-abstracts", "--year", "2026") == 1
    err = capsys.readouterr().err
    assert err.startswith("error: nothing was written")
    assert len(err.strip().splitlines()) == 1


def test_generate_sessions_writes_work_records(tmp_path, monkeypatch, capsys):
    from session_samples import CAPTION, ScriptedModel

    from reinvent import cli

    store = LocalStore(tmp_path)
    store.write_json("raw/youtube/2025/videos.json", VIDEOS)
    store.write_json("raw/catalog/2026/sessions-2026-11-18.json", {"total": 1, "items": [CATALOG_ITEM]})
    store.write_json("raw/youtube/2025/captions/_index.json", {"vidCMP30700": {"lang": "en", "asr": False, "events": 2}})
    store.write_bytes("raw/youtube/2025/captions/vidCMP30700.json3", CAPTION)
    monkeypatch.setattr(cli, "sonnet", lambda: ScriptedModel())
    assert cli.main(["--data-dir", str(tmp_path), "generate-sessions", "--year", "2025", "--keys", "2025-CMP307"]) == 0
    assert "written: 1" in capsys.readouterr().out
    assert store.read_json("work/detail/2025/2025-CMP307.json")["oneLine"]["ko"].startswith("Graviton")
    assert store.read_json("work/facts/2025/2025-CMP307.json")["facts"]["tags"]["topics"] == []


def test_generate_sessions_needs_the_catalog_for_its_tag_names(tmp_path, monkeypatch, capsys):
    from reinvent import cli

    LocalStore(tmp_path).write_json("raw/youtube/2025/videos.json", VIDEOS)
    monkeypatch.setattr(cli, "sonnet", lambda: (_ for _ in ()).throw(AssertionError("no model call")))
    assert cli.main(["--data-dir", str(tmp_path), "generate-sessions", "--year", "2025"]) == 1
    assert "catalog" in capsys.readouterr().err


def test_generate_sessions_refuses_an_unknown_key(tmp_path, monkeypatch, capsys):
    from session_samples import ScriptedModel

    from reinvent import cli

    store = LocalStore(tmp_path)
    store.write_json("raw/youtube/2025/videos.json", VIDEOS)
    store.write_json("raw/catalog/2026/sessions-2026-11-18.json", {"total": 1, "items": [CATALOG_ITEM]})
    monkeypatch.setattr(cli, "sonnet", lambda: ScriptedModel())
    assert cli.main(["--data-dir", str(tmp_path), "generate-sessions", "--year", "2025", "--keys", "2025-NOPE"]) == 1
    assert "2025-NOPE" in capsys.readouterr().err


@pytest.mark.parametrize("keys", ["", " , "])
def test_generate_sessions_refuses_empty_keys(tmp_path, monkeypatch, capsys, keys):
    from reinvent import cli

    store = LocalStore(tmp_path)
    store.write_json("raw/youtube/2025/videos.json", VIDEOS)
    store.write_json("raw/catalog/2026/sessions-2026-11-18.json", {"total": 1, "items": [CATALOG_ITEM]})
    monkeypatch.setattr(cli, "sonnet", lambda: (_ for _ in ()).throw(AssertionError("no model call")))
    assert cli.main(["--data-dir", str(tmp_path), "generate-sessions", "--year", "2025", "--keys", keys]) == 1
    assert "--keys was given but names no session" in capsys.readouterr().err


@pytest.mark.parametrize("limit", ["0", "-1"])
def test_generate_sessions_needs_a_positive_limit(tmp_path, monkeypatch, capsys, limit):
    from reinvent import cli

    store = LocalStore(tmp_path)
    store.write_json("raw/youtube/2025/videos.json", VIDEOS)
    store.write_json("raw/catalog/2026/sessions-2026-11-18.json", {"total": 1, "items": [CATALOG_ITEM]})
    monkeypatch.setattr(cli, "sonnet", lambda: (_ for _ in ()).throw(AssertionError("no model call")))
    assert cli.main(["--data-dir", str(tmp_path), "generate-sessions", "--year", "2025", "--limit", limit]) == 1
    assert "--limit must be at least 1" in capsys.readouterr().err


@pytest.mark.parametrize("count", ["0", "-1"])
def test_generate_sessions_needs_a_positive_failure_limit(tmp_path, monkeypatch, capsys, count):
    from reinvent import cli

    store = LocalStore(tmp_path)
    store.write_json("raw/youtube/2025/videos.json", VIDEOS)
    store.write_json("raw/catalog/2026/sessions-2026-11-18.json", {"total": 1, "items": [CATALOG_ITEM]})
    monkeypatch.setattr(cli, "sonnet", lambda: (_ for _ in ()).throw(AssertionError("no model call")))
    assert cli.main(["--data-dir", str(tmp_path), "generate-sessions", "--year", "2025", "--stop-after-failures", count]) == 1
    assert "--stop-after-failures must be at least 1" in capsys.readouterr().err


def test_generate_sessions_passes_the_failure_limit(tmp_path, monkeypatch):
    from reinvent import cli
    from reinvent.generate.batch import GenerateResult

    store = LocalStore(tmp_path)
    store.write_json("raw/youtube/2025/videos.json", VIDEOS)
    store.write_json("raw/catalog/2026/sessions-2026-11-18.json", {"total": 1, "items": [CATALOG_ITEM]})
    seen = []

    def fake(*args, **options):
        seen.append(options["stop_after_failures"])
        return GenerateResult()

    monkeypatch.setattr(cli, "sonnet", lambda: None)
    monkeypatch.setattr(cli, "generate_sessions", fake)
    for extra in ([], ["--stop-after-failures", "3"]):
        assert cli.main(["--data-dir", str(tmp_path), "generate-sessions", "--year", "2025", *extra]) == 0
    assert seen == [10, 3]


def test_build_names_generated_tags_with_the_catalog_vocabulary(tmp_path, monkeypatch, capsys):
    from session_samples import CAPTION, ScriptedModel

    from reinvent import cli

    store = LocalStore(tmp_path)
    store.write_json("raw/youtube/2025/videos.json", VIDEOS)
    store.write_json("raw/catalog/2026/sessions-2026-11-18.json", {"total": 1, "items": [{
        **CATALOG_ITEM, "attributevalues": [{"attribute_id": "Topic", "value": "Compute"}],
    }]})
    store.write_json("raw/youtube/2025/captions/_index.json", {"vidCMP30700": {"lang": "en", "asr": False, "events": 2}})
    store.write_bytes("raw/youtube/2025/captions/vidCMP30700.json3", CAPTION)
    monkeypatch.setattr(cli, "sonnet", lambda: ScriptedModel())
    assert cli.main(["--data-dir", str(tmp_path), "generate-sessions", "--year", "2025"]) == 0
    assert run(tmp_path, "build", "--year", "2025") == 0
    assert capsys.readouterr().out.splitlines()[-2:] == ["sessions: 1", "write-ups: merged 1, not current 0, rejected 0"]
    entry = store.read_json("public/data/2025/index.ko.json")["sessions"][0]
    assert entry["hasDetail"] is True and entry["oneLine"].startswith("Graviton")
    assert store.read_json("public/data/2025/sessions/2025-CMP307.json")["chapters"][1]["startSec"] == 600


def test_collect_whatsnew_uses_the_window_of_the_event(tmp_path, monkeypatch):
    from datetime import date

    seen = []

    def fake(client, year, start, end):
        seen.append((year, start, end))
        return {"year": year, "from": start.isoformat(), "to": end.isoformat(), "fetchedAt": "x", "items": []}

    monkeypatch.setattr("reinvent.cli.collect_whatsnew", fake)
    assert run(tmp_path, "collect-whatsnew", "--year", "2025") == 0
    assert run(tmp_path, "collect-whatsnew", "--year", "2026") == 0
    assert seen == [(2025, date(2025, 1, 1), date(2025, 12, 31)), (2026, date(2026, 10, 1), date(2026, 12, 31))]


def test_generate_insights_passes_its_options(tmp_path, monkeypatch, capsys):
    from reinvent import cli
    from reinvent.generate.batch import GenerateResult

    store = LocalStore(tmp_path)
    store.write_json("raw/whatsnew/2025.json", WHATSNEW)
    seen = {}

    def fake(store_, raw, model, **options):
        seen.update(raw=raw, model=model, **options)
        return GenerateResult(written=2)

    monkeypatch.setattr(cli, "sonnet", lambda: "the-model")
    monkeypatch.setattr(cli, "generate_insights", fake)
    assert run(tmp_path, "generate-insights", "--year", "2025", "--keys", "a, b,", "--limit", "5",
               "--concurrency", "3", "--stop-after-failures", "4") == 0
    assert seen["raw"] == WHATSNEW and seen["model"] == "the-model"
    assert (seen["keys"], seen["limit"], seen["concurrency"], seen["stop_after_failures"]) == (["a", "b"], 5, 3, 4)
    assert "written: 2" in capsys.readouterr().out
    assert run(tmp_path, "generate-insights", "--year", "2025") == 0
    assert (seen["keys"], seen["limit"], seen["concurrency"], seen["stop_after_failures"]) == (None, None, 6, 10)


def test_generate_insights_fails_when_the_run_stopped(tmp_path, monkeypatch, capsys):
    from reinvent import cli
    from reinvent.generate.batch import GenerateResult

    LocalStore(tmp_path).write_json("raw/whatsnew/2025.json", WHATSNEW)
    monkeypatch.setattr(cli, "sonnet", lambda: "the-model")
    monkeypatch.setattr(cli, "generate_insights",
                        lambda *args, **options: GenerateResult(written=3, failed=["a", "b", "c", "d"], stopped=True))
    assert run(tmp_path, "generate-insights", "--year", "2025", "--stop-after-failures", "4") == 1
    captured = capsys.readouterr()
    assert "written: 3  skipped: 0  failed: 4" in captured.out
    assert "failed keys: a, b, c, d" in captured.out
    assert captured.err.strip() == "error: stopped after 4 failures in a row; fix the cause and run again"


def test_build_whatsnew_reports_announcements_with_an_unusable_id(tmp_path, capsys):
    store = LocalStore(tmp_path)
    fine = WHATSNEW["items"][0]
    bad = ["dot.name", "../escape", "x" * 161, "a/b"]
    raw = {**WHATSNEW, "items": [fine, *({**fine, "id": f"whats-new-v2#{name}"} for name in bad)]}
    store.write_json("raw/whatsnew/2025.json", raw)
    assert run(tmp_path, "build-whatsnew", "--year", "2025") == 0
    output = capsys.readouterr().out
    assert "what's new items: 1 in 1 categories, 1 months, 0 insights" in output
    assert "skipped 4 announcements with an unusable id: 'dot.name', '../escape', '" + "x" * 40 + "'\n" in output
    assert "a/b" not in output
    assert [item["id"] for item in store.read_json("public/data/whatsnew/2025.json")["items"]] == ["launch-a"]


def test_generate_insights_needs_the_collected_announcements(tmp_path, monkeypatch, capsys):
    from reinvent import cli

    monkeypatch.setattr(cli, "sonnet", lambda: (_ for _ in ()).throw(AssertionError("no model call")))
    assert run(tmp_path, "generate-insights", "--year", "2026") == 1
    err = capsys.readouterr().err
    assert "raw/whatsnew/2026.json is missing" in err and "collect-whatsnew --year 2026" in err


@pytest.mark.parametrize("option, value, message", [
    ("--limit", "0", "--limit must be at least 1"),
    ("--concurrency", "0", "--concurrency must be at least 1"),
    ("--stop-after-failures", "0", "--stop-after-failures must be at least 1"),
    ("--keys", " , ", "--keys was given but names no announcement"),
])
def test_generate_insights_refuses_bad_options(tmp_path, monkeypatch, capsys, option, value, message):
    from reinvent import cli

    LocalStore(tmp_path).write_json("raw/whatsnew/2025.json", WHATSNEW)
    monkeypatch.setattr(cli, "sonnet", lambda: (_ for _ in ()).throw(AssertionError("no model call")))
    assert run(tmp_path, "generate-insights", "--year", "2025", option, value) == 1
    assert message in capsys.readouterr().err


def collect_catalog_with(tmp_path, monkeypatch, total):
    monkeypatch.setattr("reinvent.cli.config.catalog_ids", lambda year: ("profile", "widget"))
    monkeypatch.setattr("reinvent.cli.collect_sessions", lambda client, profile, widget: {"total": total, "items": []})


def test_collect_catalog_refresh_overwrites_todays_file(tmp_path, capsys, monkeypatch):
    today = datetime.now(timezone.utc).date().isoformat()
    store = LocalStore(tmp_path)
    key = f"raw/catalog/2026/sessions-{today}.json"
    store.write_json(key, {"total": 1, "items": [CATALOG_ITEM]})
    collect_catalog_with(tmp_path, monkeypatch, 7)
    assert run(tmp_path, "collect-catalog", "--year", "2026", "--refresh") == 0
    assert "catalog sessions: 7" in capsys.readouterr().out
    assert store.read_json(key)["total"] == 7


def test_collect_catalog_without_refresh_keeps_todays_file(tmp_path, capsys, monkeypatch):
    today = datetime.now(timezone.utc).date().isoformat()
    store = LocalStore(tmp_path)
    key = f"raw/catalog/2026/sessions-{today}.json"
    store.write_json(key, {"total": 1, "items": [CATALOG_ITEM]})
    collect_catalog_with(tmp_path, monkeypatch, 7)
    assert run(tmp_path, "collect-catalog", "--year", "2026") == 0
    assert "already collected today" in capsys.readouterr().out
    assert store.read_json(key)["total"] == 1


def test_refresh_is_only_a_collect_catalog_option(tmp_path, capsys):
    with pytest.raises(SystemExit):
        run(tmp_path, "collect-youtube", "--year", "2026", "--refresh")
    assert "unrecognized arguments: --refresh" in capsys.readouterr().err


def test_collect_youtube_without_a_playlist_ends_with_an_error_line(tmp_path, capsys, monkeypatch):
    from reinvent.errors import NothingYet

    def nothing_yet(*args, **options):
        raise NothingYet("no re:Invent 2026 playlist found on channel X")

    monkeypatch.setattr("reinvent.cli.config.youtube_api_key", lambda: "KEY")
    monkeypatch.setattr("reinvent.cli.collect_videos", nothing_yet)
    assert run(tmp_path, "collect-youtube", "--year", "2026") == 1
    assert capsys.readouterr().err.startswith("error: no re:Invent 2026 playlist")


def stored_videos(tmp_path, ids, with_captions):
    store = LocalStore(tmp_path)
    store.write_json("raw/youtube/2026/videos.json", {"videos": [{"id": video_id} for video_id in ids]})
    for video_id in with_captions:
        store.write_bytes(f"raw/youtube/2026/captions/{video_id}.json3", b"{}")
    return store


def test_pending_captions_lists_videos_without_a_caption_in_list_order(tmp_path, capsys):
    store = stored_videos(tmp_path, ["c", "a", "b", "d"], ["a", "d"])
    assert run(tmp_path, "pending-captions", "--year", "2026") == 0
    assert capsys.readouterr().out == "pending captions: 2 of 4 videos\n"
    assert store.read_bytes("public/data/2026/captions-needed.txt") == (
        b"https://www.youtube.com/watch?v=c\nhttps://www.youtube.com/watch?v=b\n"
    )


def test_pending_captions_is_empty_when_every_video_has_one(tmp_path, capsys):
    store = stored_videos(tmp_path, ["a"], ["a"])
    assert run(tmp_path, "pending-captions", "--year", "2026") == 0
    assert capsys.readouterr().out == "pending captions: 0 of 1 videos\n"
    assert store.read_bytes("public/data/2026/captions-needed.txt") == b""


def test_pending_captions_without_a_video_list_writes_an_empty_file(tmp_path, capsys):
    assert run(tmp_path, "pending-captions", "--year", "2026") == 0
    assert capsys.readouterr().out == "pending captions: 0 of 0 videos\n"
    assert LocalStore(tmp_path).read_bytes("public/data/2026/captions-needed.txt") == b""


def test_pending_captions_replaces_a_stale_list(tmp_path):
    store = stored_videos(tmp_path, ["a"], [])
    store.write_bytes("public/data/2026/captions-needed.txt", b"https://www.youtube.com/watch?v=old\n")
    assert run(tmp_path, "pending-captions", "--year", "2026") == 0
    assert store.read_bytes("public/data/2026/captions-needed.txt") == b"https://www.youtube.com/watch?v=a\n"


def test_pending_videos_returns_ids_and_the_total(tmp_path):
    from reinvent.cli import pending_videos

    store = stored_videos(tmp_path, ["a", "b"], ["b"])
    assert pending_videos(store, 2026) == (["a"], 2)
    assert pending_videos(LocalStore(tmp_path / "empty"), 2026) == ([], 0)


def test_refresh_needs_the_bucket_name(tmp_path, capsys, monkeypatch):
    monkeypatch.delenv("CONTENT_BUCKET", raising=False)
    assert run(tmp_path, "refresh", "--year", "2026") == 1
    assert "CONTENT_BUCKET" in capsys.readouterr().err


def test_refresh_passes_its_options_on_and_returns_the_exit_code_of_the_steps(tmp_path, monkeypatch):
    from reinvent import refresh

    monkeypatch.setenv("CONTENT_BUCKET", "some-bucket")
    monkeypatch.setenv("REFRESH_MAX_TITLES", "12")
    seen = {}

    def fake(store, mirror, year, **kwargs):
        seen.update(year=year, mirror=mirror, **kwargs)
        return {"updatedAt": "x", "steps": {"whatsnew": {"ok": True}, "catalog": {"ok": False}}}

    monkeypatch.setattr(refresh, "run_refresh", fake)
    assert run(tmp_path, "refresh", "--year", "2026", "--steps", "whatsnew, catalog", "--no-push") == 1
    assert seen["year"] == 2026 and seen["steps"] == ["whatsnew", "catalog"] and seen["push"] is False
    assert seen["limits"] == {"titles": 12, "insights": 150, "abstracts": 400}
    assert run(tmp_path, "refresh", "--year", "2026", "--steps", "whatsnew") == 0
    assert seen["steps"] == ["whatsnew"] and seen["push"] is True


def test_refresh_refuses_an_unknown_step_without_touching_the_bucket(tmp_path, capsys, monkeypatch):
    monkeypatch.setenv("CONTENT_BUCKET", "some-bucket")
    from reinvent import cli
    from reinvent.mirror import AwsCliMirror

    def no_aws(command, **kwargs):
        raise AssertionError("aws was called")

    monkeypatch.setattr(cli, "AwsCliMirror", lambda bucket, root: AwsCliMirror(bucket, root, run=no_aws))
    assert run(tmp_path, "refresh", "--year", "2026", "--steps", "nope") == 1
    assert "unknown step" in capsys.readouterr().err


def test_refresh_refuses_a_year_other_than_the_event_year(tmp_path, capsys, monkeypatch):
    from reinvent import cli
    from reinvent.mirror import AwsCliMirror

    def no_aws(command, **kwargs):
        raise AssertionError("aws was called")

    monkeypatch.setenv("CONTENT_BUCKET", "some-bucket")
    monkeypatch.setattr(cli, "AwsCliMirror", lambda bucket, root: AwsCliMirror(bucket, root, run=no_aws))
    assert run(tmp_path, "refresh", "--year", "2025") == 1
    assert "2026" in capsys.readouterr().err


@pytest.mark.parametrize("error", [
    "reinvent",
    "http",
])
def test_the_fatal_error_line_of_refresh_hides_what_must_not_be_printed(tmp_path, capsys, monkeypatch, error):
    from reinvent import refresh
    from reinvent.errors import ReinventError

    monkeypatch.setenv("CONTENT_BUCKET", "very-private-bucket")
    monkeypatch.setenv("YOUTUBE_API_KEY", "AIzaFATALKEY")
    monkeypatch.setenv("CATALOG_API_PROFILE_ID", "PROFILE-FATAL-1")
    monkeypatch.setenv("CATALOG_WIDGET_ID", "WIDGET-FATAL-2")
    message = ("aws s3 cp failed (exit 1): User: arn:aws:sts::123456789012:assumed-role/job-role/s1 cannot read "
               "s3://very-private-bucket/public/data/status.json (account 123456789012) AIzaFATALKEY PROFILE-FATAL-1 WIDGET-FATAL-2")

    def broken(store, mirror, year, **kwargs):
        raise ReinventError(message) if error == "reinvent" else httpx.ConnectError(message)

    monkeypatch.setattr(refresh, "run_refresh", broken)
    assert run(tmp_path, "refresh", "--year", "2026") == 1
    err = capsys.readouterr().err
    assert err.startswith("error: ") and "cannot read" in err and "arn:***" in err
    for value in ("123456789012", "assumed-role", "very-private-bucket", "AIzaFATALKEY", "PROFILE-FATAL-1", "WIDGET-FATAL-2"):
        assert value not in err


def test_the_error_line_of_other_commands_is_left_as_it_is(tmp_path, capsys, monkeypatch):
    monkeypatch.setenv("CONTENT_BUCKET", "bucket-name-shown")
    assert run(tmp_path, "build", "--year", "2026") == 1
    assert "no raw data for 2026" in capsys.readouterr().err
