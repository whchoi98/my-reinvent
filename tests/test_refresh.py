import json
import zipfile
from datetime import datetime, timezone

import pytest

from reinvent import refresh
from reinvent.errors import CollectError, NothingYet, ReinventError
from reinvent.generate.batch import GenerateResult
from reinvent.generate.whatsnew import generate_whatsnew as real_generate_whatsnew
from reinvent.generate.abstracts import generate_abstracts as real_generate_abstracts
from reinvent.store import LocalStore

NOW = datetime(2026, 11, 19, 0, 5, 41, tzinfo=timezone.utc)
STAMP = "2026-11-19T00:05:41+00:00"
LIMITS = {"titles": 300, "insights": 150, "abstracts": 400}


class FakeMirror:
    """Records what is asked of the bucket. `remote` maps keys to bytes and feeds pull and list."""

    def __init__(self, store, events=None, remote=None):
        self.store = store
        self.events = events if events is not None else []
        self.remote = remote or {}
        self.pulls = []
        self.pushes = []

    def list(self, prefix):
        return sorted(key for key in self.remote if key.startswith(prefix))

    def pull(self, prefix, *, only=None):
        self.pulls.append((prefix, only))
        for key in self.list(prefix):
            if prefix.endswith("/") and only and key.rsplit("/", 1)[-1] not in only:
                continue
            if not prefix.endswith("/") and key != prefix:
                continue
            self.store.write_bytes(key, self.remote[key])

    def push(self, prefix, *, delete=False, exclude=None):
        self.events.append(("push", prefix))
        self.pushes.append((prefix, delete, exclude))


class KoModel:
    """Answers every batch with valid Korean text, so a real generator and the Korean guard can run offline."""

    model = "fake-ko"

    def complete(self, prompt, schema, max_tokens, system=None):
        rows = json.loads(prompt.rsplit("\n", 1)[1])
        items = []
        for row in rows:
            if "id" in row:
                items.append({"id": row["id"], "title": "새로운 기능이 출시되었습니다", "category": "other",
                              "summary": "이 기능은 고객이 서비스를 더 쉽게 사용하도록 돕는 새로운 기능입니다. 자세한 내용은 공지에서 확인합니다."})
            else:
                items.append({"key": row["key"], "oneLine": "데이터 분석 쿼리를 빠르게 만드는 방법 소개",
                              "text": "이 세션은 데이터 분석 쿼리를 빠르게 만드는 실전 방법을 다룹니다. 예제를 함께 살펴봅니다.",
                              "points": ["쿼리 설계 원칙", "성능 측정 방법"]})
        from reinvent.generate.bedrock import Usage
        return {"items": items}, Usage()


@pytest.fixture
def store(tmp_path):
    return LocalStore(tmp_path / "data")


@pytest.fixture
def no_real_steps(monkeypatch):
    """Replace the real steps with ones that write the files their pushes name."""
    calls = []

    def make(name, fields, raises=None):
        def step(ctx):
            calls.append(name)
            if raises:
                raise raises
            for prefix, _ in refresh.pushes(name, ctx.year):  # leave what the real step would leave
                ctx.store.write_bytes(prefix + "part" if prefix.endswith("/") else prefix, b"{}")
            return dict(fields)
        return step

    def install(whatsnew=None, catalog=None, videos=None, raises=None):
        defaults = {
            "whatsnew": {"total": 452, "added": 2, "insights": 452},
            "catalog": {"sessions": 1975, "added": 3, "removed": 1, "changed": 12},
            "videos": {"videos": 0, "captions": 0, "pending": 0, "note": "no playlist yet"},
        }
        for name, given in (("whatsnew", whatsnew), ("catalog", catalog), ("videos", videos)):
            monkeypatch.setitem(refresh.STEPS, name, make(name, given or defaults[name], (raises or {}).get(name)))
        return calls

    return install


def run(store, mirror, steps=("whatsnew", "catalog", "videos"), **kwargs):
    return refresh.run_refresh(
        store, mirror, 2026, steps=list(steps), model_factory=lambda: pytest.fail("a model was created"),
        limits=LIMITS, now=NOW, log=lambda text: None, **kwargs,
    )


def test_all_steps_succeed_then_everything_is_pushed_and_the_status_goes_last(store, no_real_steps):
    events = []
    calls = no_real_steps()
    mirror = FakeMirror(store, events)
    status = run(store, mirror)
    assert calls == ["whatsnew", "catalog", "videos"]
    assert status == {
        "updatedAt": STAMP,
        "steps": {
            "whatsnew": {"ok": True, "at": STAMP, "total": 452, "added": 2, "insights": 452},
            "catalog": {"ok": True, "at": STAMP, "sessions": 1975, "added": 3, "removed": 1, "changed": 12},
            "videos": {"ok": True, "at": STAMP, "videos": 0, "captions": 0, "pending": 0, "note": "no playlist yet"},
        },
    }
    assert list(status["steps"]["whatsnew"]) == ["ok", "at", "total", "added", "insights"]
    assert [event[1] for event in events] == [
        "raw/whatsnew/2026.json", "work/whatsnew/2026.json", "work/insights/2026/",
        "public/data/whatsnew/2026/items/", "public/data/whatsnew/2026/months/",
        "public/data/whatsnew/2026/", "public/data/whatsnew/2026.json",
        "raw/catalog/2026/", "work/abstract/2026/", "public/data/2026/sessions/", "public/data/2026/",
        "raw/youtube/2026/", "public/data/2026/captions-needed.txt",
        "public/data/status.json",
    ]
    assert [prefix for prefix, delete, _ in mirror.pushes if delete] == ["public/data/whatsnew/2026/", "public/data/2026/"]
    assert store.read_json("public/data/status.json") == status
    pushes = {prefix: (delete, exclude) for prefix, delete, exclude in mirror.pushes}
    assert pushes["public/data/whatsnew/2026/"] == (True, None)
    assert pushes["public/data/2026/"] == (True, ["captions-needed.txt"])
    assert pushes["raw/catalog/2026/"] == (False, None)


def test_every_push_waits_until_all_steps_have_finished(store, no_real_steps, monkeypatch):
    events = []
    no_real_steps()
    for name in ("whatsnew", "catalog", "videos"):
        inner = refresh.STEPS[name]
        monkeypatch.setitem(refresh.STEPS, name, lambda ctx, inner=inner, name=name: (events.append(("step", name)), inner(ctx))[1])
    run(store, FakeMirror(store, events))
    kinds = [event[0] for event in events]
    assert kinds == ["step"] * 3 + ["push"] * (len(kinds) - 3)


def test_a_failing_step_is_not_pushed_and_the_others_are(store, no_real_steps):
    store.write_json("public/data/status.json", {
        "updatedAt": "2026-11-18T18:00:00+00:00",
        "steps": {"catalog": {"ok": True, "at": "x", "sessions": 1900, "added": 0, "removed": 0, "changed": 0}},
    })
    no_real_steps(raises={"catalog": CollectError("the catalog answered nonsense")})
    mirror = FakeMirror(store)
    status = run(store, mirror)
    entry = status["steps"]["catalog"]
    assert entry == {
        "ok": False, "at": STAMP, "error": "CollectError: the catalog answered nonsense",
        "previous": {"sessions": 1900, "added": 0, "removed": 0, "changed": 0},
    }
    pushed = [prefix for prefix, _, _ in mirror.pushes]
    assert "raw/catalog/2026/" not in pushed and "public/data/2026/" not in pushed
    assert "raw/whatsnew/2026.json" in pushed and "raw/youtube/2026/" in pushed
    assert pushed[-1] == "public/data/status.json"
    assert status["steps"]["whatsnew"]["ok"] is True
    assert refresh.exit_code(status, ["whatsnew", "catalog", "videos"]) == 1


def test_a_failed_step_keeps_the_counts_of_the_last_good_run_across_failures(store, no_real_steps):
    store.write_json("public/data/status.json", {
        "updatedAt": "x",
        "steps": {"catalog": {"ok": False, "at": "x", "error": "E: y", "previous": {"sessions": 1900}}},
    })
    no_real_steps(raises={"catalog": RuntimeError("again")})
    status = run(store, FakeMirror(store))
    assert status["steps"]["catalog"]["previous"] == {"sessions": 1900}


def test_a_count_below_ninety_percent_of_the_last_one_fails_the_step(store, no_real_steps):
    store.write_json("public/data/status.json", {
        "updatedAt": "x",
        "steps": {"catalog": {"ok": True, "at": "x", "sessions": 2000, "added": 0, "removed": 0, "changed": 0}},
    })
    no_real_steps(catalog={"sessions": 1799, "added": 0, "removed": 0, "changed": 0})
    mirror = FakeMirror(store)
    status = run(store, mirror)
    assert status["steps"]["catalog"]["ok"] is False
    assert status["steps"]["catalog"]["error"].startswith("ReinventError: ")
    assert status["steps"]["catalog"]["previous"]["sessions"] == 2000
    assert "public/data/2026/" not in [prefix for prefix, _, _ in mirror.pushes]


def test_exactly_ninety_percent_and_a_first_run_pass(store, no_real_steps):
    store.write_json("public/data/status.json", {
        "updatedAt": "x",
        "steps": {"catalog": {"ok": True, "at": "x", "sessions": 2000, "added": 0, "removed": 0, "changed": 0}},
    })
    no_real_steps(catalog={"sessions": 1800, "added": 0, "removed": 0, "changed": 0}, whatsnew={"total": 1, "added": 1, "insights": 0})
    status = run(store, FakeMirror(store))
    assert all(entry["ok"] for entry in status["steps"].values())
    assert refresh.exit_code(status, ["whatsnew", "catalog", "videos"]) == 0


def test_the_check_function_that_steps_use_reads_the_last_good_count(store, no_real_steps, monkeypatch):
    store.write_json("public/data/status.json", {
        "updatedAt": "x", "steps": {"whatsnew": {"ok": True, "at": "x", "total": 100, "added": 0, "insights": 0}},
    })
    seen = []

    def step(ctx):
        ctx.check_count(89)
        seen.append("not reached")

    no_real_steps()
    monkeypatch.setitem(refresh.STEPS, "whatsnew", step)
    status = run(store, FakeMirror(store), steps=["whatsnew"])
    assert seen == [] and status["steps"]["whatsnew"]["ok"] is False


def test_a_partial_run_keeps_the_status_of_the_other_steps(store, no_real_steps):
    previous = {"ok": True, "at": "2026-11-18T18:00:00+00:00", "sessions": 1975, "added": 3, "removed": 1, "changed": 12}
    store.write_json("public/data/status.json", {"updatedAt": "old", "steps": {"catalog": previous}})
    calls = no_real_steps()
    mirror = FakeMirror(store)
    status = run(store, mirror, steps=["whatsnew"])
    assert calls == ["whatsnew"]
    assert status["steps"]["catalog"] == previous
    assert "videos" not in status["steps"]
    assert status["updatedAt"] == STAMP
    assert [prefix for prefix, _, _ in mirror.pushes] == [
        "raw/whatsnew/2026.json", "work/whatsnew/2026.json", "work/insights/2026/",
        "public/data/whatsnew/2026/items/", "public/data/whatsnew/2026/months/",
        "public/data/whatsnew/2026/", "public/data/whatsnew/2026.json", "public/data/status.json",
    ]


def test_no_push_downloads_and_builds_but_uploads_nothing(store, no_real_steps):
    no_real_steps()
    mirror = FakeMirror(store)
    status = run(store, mirror, push=False)
    assert mirror.pushes == []
    assert mirror.pulls
    assert store.read_json("public/data/status.json") == status


def test_only_what_the_steps_need_is_downloaded(store, no_real_steps):
    no_real_steps()
    mirror = FakeMirror(store, remote={
        "raw/catalog/2026/sessions-2026-11-17.json": b"{}",
        "raw/catalog/2026/sessions-2026-11-18.json": b"{}",
    })
    run(store, mirror)
    prefixes = [prefix for prefix, _ in mirror.pulls]
    assert prefixes[0] == "public/data/status.json"
    for wanted in (
        "public/data/2026/index.en.json", "raw/whatsnew/2026.json", "work/whatsnew/2026.json", "work/insights/2026/",
        "raw/catalog/2026/", "work/abstract/2026/", "raw/youtube/2026/", "inbox/captions/2026/",
    ):
        assert wanted in prefixes
    assert ("raw/catalog/2026/", ["sessions-2026-11-18.json"]) in mirror.pulls
    assert len(prefixes) == len(set(prefixes))


def test_a_partial_run_downloads_nothing_for_the_other_steps(store, no_real_steps):
    no_real_steps()
    mirror = FakeMirror(store)
    run(store, mirror, steps=["videos"])
    prefixes = [prefix for prefix, _ in mirror.pulls]
    assert "raw/whatsnew/2026.json" not in prefixes and "work/insights/2026/" not in prefixes
    assert "inbox/captions/2026/" in prefixes


def test_an_unknown_step_is_refused(store, no_real_steps):
    no_real_steps()
    with pytest.raises(ReinventError, match="unknown step"):
        run(store, FakeMirror(store), steps=["whatsnew", "nope"])


def test_the_error_text_never_holds_the_youtube_key(store, no_real_steps, monkeypatch):
    monkeypatch.setenv("YOUTUBE_API_KEY", "AIzaSECRETKEY123")
    no_real_steps(raises={"videos": RuntimeError("403 for https://www.googleapis.com/youtube/v3/playlists?part=snippet&key=AIzaSECRETKEY123&x=1 " + "z" * 400)})
    logged = []
    status = refresh.run_refresh(
        store, FakeMirror(store), 2026, steps=["videos"], model_factory=lambda: None, limits=LIMITS, now=NOW, log=logged.append,
    )
    error = status["steps"]["videos"]["error"]
    assert "AIzaSECRETKEY123" not in error and "***" in error
    assert error.startswith("RuntimeError: 403 for ") and len(error) <= len("RuntimeError: ") + 200
    assert "AIzaSECRETKEY123" not in json.dumps(status) and "AIzaSECRETKEY123" not in "\n".join(logged)


def test_a_key_in_a_url_is_hidden_even_when_the_variable_is_unset(store, no_real_steps, monkeypatch):
    monkeypatch.delenv("YOUTUBE_API_KEY", raising=False)
    no_real_steps(raises={"videos": RuntimeError("boom ?key=AIzaOTHER&part=x")})
    status = run(store, FakeMirror(store), steps=["videos"])
    assert "AIzaOTHER" not in status["steps"]["videos"]["error"]


def test_limits_come_from_the_environment_with_a_fallback():
    assert refresh.limits_from_env({}) == LIMITS
    assert refresh.limits_from_env({"REFRESH_MAX_TITLES": "10", "REFRESH_MAX_INSIGHTS": "0", "REFRESH_MAX_ABSTRACTS": "abc"}) == {
        "titles": 10, "insights": 150, "abstracts": 400,
    }
    assert refresh.limits_from_env({"REFRESH_MAX_TITLES": "-5", "REFRESH_MAX_INSIGHTS": " 7 "})["titles"] == 300


def test_the_model_is_created_only_when_it_is_used():
    made = []

    class Model:
        model = "m"

        def complete(self, *args, **kwargs):
            return {"ok": True}, None

    lazy = refresh.LazyModel(lambda: made.append(1) or Model())
    assert made == []
    assert lazy.complete("p", {}, 1) == ({"ok": True}, None) and made == [1]
    assert lazy.model == "m" and made == [1]


# ---- the real steps, with the network and the model replaced ----------------------------------

RAW_WHATSNEW = {"year": 2026, "from": "2026-10-01", "to": "2026-12-31", "fetchedAt": "x", "items": [
    {"id": f"whats-new-v2#launch-{n}", "date": "2026-11-1%d" % n, "postedAt": "2026-11-1%dT17:00:00Z" % n,
     "title": f"Headline {n}", "url": f"https://aws.amazon.com/x{n}", "bodyHtml": "<p>Body.</p>",
     "products": ["amazon-eks"], "categories": ["containers"]} for n in range(5)
]}


@pytest.fixture
def real_whatsnew(monkeypatch):
    seen = {"limits": {}}

    def fake_collect(client, year, start, end):
        seen["window"] = (year, start.isoformat(), end.isoformat())
        return json.loads(json.dumps(seen.get("raw", RAW_WHATSNEW)))

    def titles(store, raw, model, *, limit=None, **kwargs):
        seen["limits"]["titles"] = limit
        if "titles_result" in seen:
            return seen["titles_result"]
        return real_generate_whatsnew(store, raw, KoModel(), limit=limit, **kwargs)

    def insights(store, raw, model, *, limit=None, **kwargs):
        seen["limits"]["insights"] = limit
        return seen.get("insights_result", GenerateResult())

    monkeypatch.setattr(refresh, "collect_whatsnew", fake_collect)
    monkeypatch.setattr(refresh, "generate_whatsnew", titles)
    monkeypatch.setattr(refresh, "generate_insights", insights)
    return seen


def test_whatsnew_collects_checks_generates_with_limits_and_builds(store, real_whatsnew):
    status = run(store, FakeMirror(store), steps=["whatsnew"])
    entry = status["steps"]["whatsnew"]
    assert entry == {"ok": True, "at": STAMP, "total": 5, "added": 5, "insights": 0}
    assert real_whatsnew["window"] == (2026, "2026-10-01", "2026-12-31")
    assert real_whatsnew["limits"] == {"titles": 300, "insights": 150}
    assert store.exists("raw/whatsnew/2026.json")
    assert store.exists("public/data/whatsnew/2026.json")


def test_whatsnew_counts_what_is_new_since_the_last_collection(store, real_whatsnew):
    run(store, FakeMirror(store), steps=["whatsnew"])
    real_whatsnew["raw"] = {**RAW_WHATSNEW, "items": RAW_WHATSNEW["items"] + [
        {**RAW_WHATSNEW["items"][0], "id": "whats-new-v2#launch-new", "title": "Fresh"},
    ]}
    status = run(store, FakeMirror(store), steps=["whatsnew"])
    assert status["steps"]["whatsnew"]["total"] == 6 and status["steps"]["whatsnew"]["added"] == 1


def test_whatsnew_with_a_collapsed_feed_fails_before_any_generation(store, real_whatsnew):
    run(store, FakeMirror(store), steps=["whatsnew"])
    real_whatsnew["raw"] = {**RAW_WHATSNEW, "items": RAW_WHATSNEW["items"][:2]}
    real_whatsnew["limits"].clear()
    status = run(store, FakeMirror(store), steps=["whatsnew"])
    assert status["steps"]["whatsnew"]["ok"] is False
    assert real_whatsnew["limits"] == {}
    assert status["steps"]["whatsnew"]["previous"]["total"] == 5


def test_whatsnew_failures_among_successes_are_counted_not_fatal(store, real_whatsnew):
    run(store, FakeMirror(store), steps=["whatsnew"])  # Korean text exists from here on
    real_whatsnew["titles_result"] = GenerateResult(written=3, failed=["a", "b"])
    real_whatsnew["insights_result"] = GenerateResult(written=1, failed=["c"])
    status = run(store, FakeMirror(store), steps=["whatsnew"])
    entry = status["steps"]["whatsnew"]
    assert entry["ok"] is True and entry["failed"] == 3
    assert list(entry) == ["ok", "at", "total", "added", "insights", "failed"]


def test_whatsnew_where_every_generation_fails_still_builds_and_pushes(store, real_whatsnew):
    run(store, FakeMirror(store), steps=["whatsnew"])
    store.write_bytes("work/insights/2026/seed.json", b"{}")
    real_whatsnew["titles_result"] = GenerateResult(written=0, failed=["a", "b"])
    real_whatsnew["insights_result"] = GenerateResult(written=0, failed=["x"])
    mirror = FakeMirror(store)
    status = run(store, mirror, steps=["whatsnew"])
    assert status["steps"]["whatsnew"]["ok"] is True and status["steps"]["whatsnew"]["failed"] == 3
    pushed = [prefix for prefix, _, _ in mirror.pushes]
    assert "work/insights/2026/" in pushed and "public/data/whatsnew/2026.json" in pushed and "raw/whatsnew/2026.json" in pushed
    assert refresh.exit_code(status, ["whatsnew"]) == 0


def test_whatsnew_with_nothing_to_generate_is_a_success_and_needs_no_model(store, real_whatsnew):
    run(store, FakeMirror(store), steps=["whatsnew"])
    real_whatsnew["titles_result"] = GenerateResult(written=0, skipped=0, failed=[])
    status = run(store, FakeMirror(store), steps=["whatsnew"])
    assert status["steps"]["whatsnew"]["ok"] is True  # the model_factory in run() fails the test if it is called


def catalog_item(code, title="A talk", start="16:00", room="MGM Grand | Level 3"):
    return {
        "code": code, "title": title, "abstract": "Learn practical strategies for querying large Apache Iceberg tables on AWS.", "type": "Chalk talk",
        "times": [{"date": "2026-11-30", "startTime": start, "endTime": "17:00", "room": room}],
        "attributevalues": [{"attribute_id": "Topic", "value": "Analytics"}],
        "participants": [],
    }


@pytest.fixture
def real_catalog(monkeypatch):
    monkeypatch.setenv("CATALOG_API_PROFILE_ID", "profile")
    monkeypatch.setenv("CATALOG_WIDGET_ID", "widget")
    seen = {"items": [catalog_item("ANT101"), catalog_item("ANT102"), catalog_item("ANT103")], "limits": []}

    def fake_collect(client, profile, widget):
        seen["ids"] = (profile, widget)
        return {"total": len(seen["items"]), "items": json.loads(json.dumps(seen["items"]))}

    def abstracts(store, normalized, model, *, limit=None, **kwargs):
        seen["limits"].append(limit)
        if "abstracts_result" in seen:
            return seen["abstracts_result"]
        return real_generate_abstracts(store, normalized, KoModel(), limit=limit, **kwargs)

    monkeypatch.setattr(refresh, "collect_sessions", fake_collect)
    monkeypatch.setattr(refresh, "generate_abstracts", abstracts)
    return seen


def test_catalog_collects_a_dated_snapshot_builds_and_counts_the_changes(store, real_catalog):
    first = run(store, FakeMirror(store), steps=["catalog"])
    assert first["steps"]["catalog"] == {"ok": True, "at": STAMP, "sessions": 3, "added": 3, "removed": 0, "changed": 0}
    assert real_catalog["ids"] == ("profile", "widget")
    assert real_catalog["limits"] == [400]
    assert store.exists("raw/catalog/2026/sessions-2026-11-19.json")
    assert len(store.read_json("public/data/2026/index.en.json")["sessions"]) == 3

    real_catalog["items"] = [
        catalog_item("ANT101"),  # same
        catalog_item("ANT102", start="09:00"),  # time moved
        catalog_item("ANT104"),  # new (ANT103 is gone)
    ]
    second = run(store, FakeMirror(store), steps=["catalog"])
    assert second["steps"]["catalog"] == {"ok": True, "at": STAMP, "sessions": 3, "added": 1, "removed": 1, "changed": 1}


def test_catalog_counts_a_changed_title_and_a_changed_room(store, real_catalog):
    run(store, FakeMirror(store), steps=["catalog"])
    real_catalog["items"] = [
        catalog_item("ANT101", title="A new title"), catalog_item("ANT102", room="Venetian | Level 2"), catalog_item("ANT103"),
    ]
    status = run(store, FakeMirror(store), steps=["catalog"])
    assert status["steps"]["catalog"]["changed"] == 2 and status["steps"]["catalog"]["added"] == 0


def test_catalog_uses_the_newest_snapshot_for_the_build_not_an_older_file(store, real_catalog):
    store.write_json("raw/catalog/2026/sessions-2026-11-18.json", {"total": 0, "items": []})
    run(store, FakeMirror(store), steps=["catalog"])
    assert len(store.read_json("public/data/2026/index.en.json")["sessions"]) == 3


def test_catalog_failures_among_successes_are_counted(store, real_catalog):
    run(store, FakeMirror(store), steps=["catalog"])
    real_catalog["abstracts_result"] = GenerateResult(written=2, failed=["x"])
    status = run(store, FakeMirror(store), steps=["catalog"])
    assert status["steps"]["catalog"]["failed"] == 1 and status["steps"]["catalog"]["ok"] is True


def test_catalog_where_a_whole_batch_fails_still_builds_and_pushes(store, real_catalog):
    run(store, FakeMirror(store), steps=["catalog"])
    real_catalog["abstracts_result"] = GenerateResult(written=0, failed=["a", "b", "c"])
    mirror = FakeMirror(store)
    status = run(store, mirror, steps=["catalog"])
    assert status["steps"]["catalog"]["ok"] is True and status["steps"]["catalog"]["failed"] == 3
    pushed = [prefix for prefix, _, _ in mirror.pushes]
    assert "public/data/2026/" in pushed and "work/abstract/2026/" in pushed


def test_catalog_pulls_the_newest_snapshot_only(store, real_catalog):
    mirror = FakeMirror(store, remote={
        "raw/catalog/2026/sessions-2026-11-17.json": b"{}", "raw/catalog/2026/sessions-2026-11-18.json": b"{}",
    })
    run(store, mirror, steps=["catalog"])
    assert ("raw/catalog/2026/", ["sessions-2026-11-18.json"]) in mirror.pulls
    assert not store.exists("raw/catalog/2026/sessions-2026-11-17.json")


VIDEO = {"id": "vidAAAAAAA1", "url": "https://www.youtube.com/watch?v=vidAAAAAAA1", "title": "AWS re:Invent 2026 - X (ANT101)",
         "description": "d", "publishedAt": "2026-12-07T11:28:32Z", "durationSec": 100, "hasCaption": True,
         "viewCount": 1, "playlists": ["AWS re:Invent 2026 - Analytics"]}
VIDEO_B = {**VIDEO, "id": "vidBBBBBBB2", "url": "https://www.youtube.com/watch?v=vidBBBBBBB2"}


def test_videos_before_the_playlist_exists_is_a_success_with_a_note_and_an_empty_list(store, monkeypatch):
    def nothing(client, key, channel, year):
        raise NothingYet("no playlist")

    monkeypatch.setattr(refresh, "collect_videos", nothing)
    monkeypatch.setenv("YOUTUBE_API_KEY", "k")
    mirror = FakeMirror(store)
    status = run(store, mirror, steps=["videos"])
    assert status["steps"]["videos"] == {"ok": True, "at": STAMP, "videos": 0, "captions": 0, "pending": 0, "note": "no playlist yet"}
    assert store.read_bytes("public/data/2026/captions-needed.txt") == b""
    assert "public/data/2026/captions-needed.txt" in [prefix for prefix, _, _ in mirror.pushes]


def caption_zip_free(store):
    content = json.dumps({"events": [{"tStartMs": 0, "segs": [{"utf8": "hello world this is a caption"}]}]})
    store.write_bytes("inbox/captions/2026/vidAAAAAAA1.en.json3", content.encode())


def test_videos_imports_inbox_captions_and_lists_the_rest(store, monkeypatch):
    monkeypatch.setattr(refresh, "collect_videos", lambda client, key, channel, year: {"year": year, "playlists": [{"id": "p", "title": "t"}], "videos": [VIDEO, VIDEO_B]})
    monkeypatch.setenv("YOUTUBE_API_KEY", "k")
    caption_zip_free(store)
    status = run(store, FakeMirror(store), steps=["videos"])
    assert status["steps"]["videos"] == {"ok": True, "at": STAMP, "videos": 2, "captions": 1, "pending": 1}
    assert store.exists("raw/youtube/2026/captions/vidAAAAAAA1.json3")
    assert store.read_bytes("public/data/2026/captions-needed.txt") == b"https://www.youtube.com/watch?v=vidBBBBBBB2\n"
    assert store.exists("raw/youtube/2026/videos.json")


def test_videos_with_no_inbox_still_writes_the_list(store, monkeypatch):
    monkeypatch.setattr(refresh, "collect_videos", lambda client, key, channel, year: {"year": year, "playlists": [], "videos": [VIDEO]})
    monkeypatch.setenv("YOUTUBE_API_KEY", "k")
    status = run(store, FakeMirror(store), steps=["videos"])
    assert status["steps"]["videos"]["pending"] == 1
    assert store.read_bytes("public/data/2026/captions-needed.txt").decode().count("\n") == 1


def test_videos_without_a_key_fails_the_step(store, monkeypatch, tmp_path):
    monkeypatch.delenv("YOUTUBE_API_KEY", raising=False)
    monkeypatch.setenv("REINVENT_CONFIG_DIR", str(tmp_path / "none"))
    status = run(store, FakeMirror(store), steps=["videos"])
    assert status["steps"]["videos"]["ok"] is False
    assert status["steps"]["videos"]["error"].startswith("ConfigError: ")


def test_exit_code_looks_only_at_the_steps_that_ran():
    status = {"updatedAt": "x", "steps": {"whatsnew": {"ok": False}, "catalog": {"ok": True}}}
    assert refresh.exit_code(status, ["catalog"]) == 0
    assert refresh.exit_code(status, ["whatsnew", "catalog"]) == 1


def test_a_failed_upload_turns_the_step_into_a_failure_and_the_status_says_so(store, no_real_steps):
    no_real_steps()

    class BreakingMirror(FakeMirror):
        def push(self, prefix, **options):
            if prefix == "raw/catalog/2026/":
                raise ReinventError("aws s3 sync failed (exit 1): denied")
            super().push(prefix, **options)

    mirror = BreakingMirror(store)
    status = run(store, mirror)
    assert status["steps"]["catalog"]["ok"] is False
    assert status["steps"]["catalog"]["error"].startswith("ReinventError: aws s3 sync failed")
    assert status["steps"]["whatsnew"]["ok"] and status["steps"]["videos"]["ok"]
    assert store.read_json("public/data/status.json") == status
    assert mirror.pushes[-1][0] == "public/data/status.json"


# ---- fix round 1 ----------------------------------------------------------------------------


class FailingPullMirror(FakeMirror):
    def __init__(self, store, failing, message="aws s3 sync failed (exit 1): denied", **kwargs):
        super().__init__(store, **kwargs)
        self.failing, self.message = failing, message

    def pull(self, prefix, *, only=None):
        if prefix == self.failing:
            raise ReinventError(self.message)
        super().pull(prefix, only=only)


def test_a_failed_download_fails_only_the_step_that_needs_it(store, no_real_steps):
    no_real_steps()
    store.write_json("public/data/status.json", {
        "updatedAt": "x", "steps": {"catalog": {"ok": True, "at": "x", "sessions": 1900, "added": 0, "removed": 0, "changed": 0}},
    })
    mirror = FailingPullMirror(store, "work/abstract/2026/")
    status = run(store, mirror)
    assert status["steps"]["catalog"]["ok"] is False
    assert status["steps"]["catalog"]["previous"]["sessions"] == 1900
    assert status["steps"]["whatsnew"]["ok"] and status["steps"]["videos"]["ok"]
    pushed = [prefix for prefix, _, _ in mirror.pushes]
    assert "raw/catalog/2026/" not in pushed and "raw/whatsnew/2026.json" in pushed and "raw/youtube/2026/" in pushed
    assert pushed[-1] == "public/data/status.json"


def test_a_failed_download_of_the_status_file_stops_the_whole_run(store, no_real_steps):
    calls = no_real_steps()
    mirror = FailingPullMirror(store, "public/data/status.json")
    with pytest.raises(ReinventError):
        run(store, mirror)
    assert mirror.pushes == [] and calls == []


def test_the_thumbnail_folder_is_not_downloaded(store, no_real_steps):
    no_real_steps()
    mirror = FakeMirror(store)
    run(store, mirror)
    assert not any(prefix.startswith("public/img") for prefix, _ in mirror.pulls)
    for wanted in ("work/detail/2026/", "work/facts/2026/", "raw/youtube/2026/"):
        assert wanted in [prefix for prefix, _ in mirror.pulls]


def test_a_mirror_error_with_a_role_and_an_account_number_does_not_reach_status_or_log(store, no_real_steps):
    no_real_steps()
    message = ("aws s3 sync failed (exit 1): AccessDenied User: arn:aws:sts::123456789012:assumed-role/pipeline-role/session-1 "
               "is not authorized, account 123456789012")
    logged = []
    status = refresh.run_refresh(
        store, FailingPullMirror(store, "work/abstract/2026/", message), 2026, steps=["catalog"],
        model_factory=lambda: None, limits=LIMITS, now=NOW, log=logged.append,
    )
    text = json.dumps(status) + "\n".join(logged)
    assert "123456789012" not in text and "assumed-role" not in text and "pipeline-role" not in text
    assert "arn:***" in status["steps"]["catalog"]["error"]
    assert "123456789012" not in json.dumps(store.read_json("public/data/status.json"))


def test_the_bucket_name_is_hidden_when_it_appears_in_an_error(store, no_real_steps, monkeypatch):
    monkeypatch.setenv("CONTENT_BUCKET", "very-private-bucket")
    no_real_steps(raises={"videos": RuntimeError("cannot reach s3://very-private-bucket/raw")})
    status = run(store, FakeMirror(store), steps=["videos"])
    assert "very-private-bucket" not in json.dumps(status)


def test_catalog_access_values_in_an_error_are_hidden(store, real_catalog, monkeypatch):
    monkeypatch.setenv("CATALOG_API_PROFILE_ID", "PROFILE-SECRET-77")
    monkeypatch.setenv("CATALOG_WIDGET_ID", "WIDGET-SECRET-88")

    def broken(client, profile, widget):
        raise CollectError(f"the catalog refused {profile} and {widget}")

    monkeypatch.setattr(refresh, "collect_sessions", broken)
    logged = []
    status = refresh.run_refresh(
        store, FakeMirror(store), 2026, steps=["catalog"], model_factory=lambda: None, limits=LIMITS, now=NOW, log=logged.append,
    )
    text = json.dumps(status) + "\n".join(logged)
    assert "PROFILE-SECRET-77" not in text and "WIDGET-SECRET-88" not in text
    assert "the catalog refused" in status["steps"]["catalog"]["error"]


def test_the_youtube_key_from_the_config_file_is_hidden_too(store, monkeypatch, tmp_path):
    monkeypatch.delenv("YOUTUBE_API_KEY", raising=False)
    monkeypatch.setenv("REINVENT_CONFIG_DIR", str(tmp_path / "cfg"))
    (tmp_path / "cfg").mkdir()
    (tmp_path / "cfg/youtube_api_key").write_text("FILEKEY-12345")

    def broken(client, key, channel, year):
        raise CollectError(f"quota exceeded for FILEKEY-12345")

    monkeypatch.setattr(refresh, "collect_videos", broken)
    status = run(store, FakeMirror(store), steps=["videos"])
    assert "FILEKEY-12345" not in json.dumps(status)


def test_only_the_event_year_can_be_refreshed(store, no_real_steps):
    no_real_steps()
    mirror = FakeMirror(store)
    with pytest.raises(ReinventError, match="2026"):
        refresh.run_refresh(store, mirror, 2025, steps=["whatsnew"], model_factory=lambda: None, limits=LIMITS, now=NOW, log=print)
    assert mirror.pulls == [] and mirror.pushes == []


def test_a_first_run_uses_the_published_list_as_the_baseline_for_the_catalog(store, real_catalog):
    published = {"sessions": [{"key": f"k{n}", "title": "t", "times": []} for n in range(1000)]}
    real_catalog["items"] = [catalog_item(f"ANT{n:03d}") for n in range(800)]
    mirror = FakeMirror(store, remote={"public/data/2026/index.en.json": json.dumps(published).encode()})
    status = run(store, mirror, steps=["catalog"])
    assert status["steps"]["catalog"]["ok"] is False
    assert "fewer than 90%" in status["steps"]["catalog"]["error"]
    assert "public/data/2026/" not in [prefix for prefix, _, _ in mirror.pushes]


def test_a_first_run_uses_the_stored_raw_list_as_the_baseline_for_whatsnew(store, real_whatsnew):
    big = {**RAW_WHATSNEW, "items": [{**RAW_WHATSNEW["items"][0], "id": f"whats-new-v2#launch-{n}"} for n in range(100)]}
    mirror = FakeMirror(store, remote={"raw/whatsnew/2026.json": json.dumps(big).encode()})
    status = run(store, mirror, steps=["whatsnew"])
    assert status["steps"]["whatsnew"]["ok"] is False and real_whatsnew["limits"] == {}


def test_a_catalog_without_korean_text_is_not_pushed(store, real_catalog):
    real_catalog["abstracts_result"] = GenerateResult()
    mirror = FakeMirror(store)
    status = run(store, mirror, steps=["catalog"])
    assert status["steps"]["catalog"]["ok"] is False and "Korean" in status["steps"]["catalog"]["error"]
    assert "public/data/2026/" not in [prefix for prefix, _, _ in mirror.pushes]


def test_announcements_without_korean_titles_are_not_pushed(store, real_whatsnew):
    real_whatsnew["titles_result"] = GenerateResult()
    mirror = FakeMirror(store)
    status = run(store, mirror, steps=["whatsnew"])
    assert status["steps"]["whatsnew"]["ok"] is False and "Korean" in status["steps"]["whatsnew"]["error"]
    assert "public/data/whatsnew/2026.json" not in [prefix for prefix, _, _ in mirror.pushes]


def test_the_korean_share_is_three_quarters():
    refresh.require_korean("x", 3, 4)
    with pytest.raises(ReinventError):
        refresh.require_korean("x", 2, 4)
    with pytest.raises(ReinventError):
        refresh.require_korean("x", 0, 0)


def test_abstract_records_in_the_bucket_keep_the_korean_one_liners_in_the_build(store, real_catalog, tmp_path):
    maker = LocalStore(tmp_path / "maker")
    run(maker, FakeMirror(maker), steps=["catalog"])  # writes real abstract records
    remote = {key: maker.read_bytes(key) for key in maker.list("work/abstract/2026")}
    assert remote
    real_catalog["abstracts_result"] = GenerateResult(written=0, failed=["nothing new"])
    mirror = FakeMirror(store, remote=remote)
    status = run(store, mirror, steps=["catalog"])
    assert status["steps"]["catalog"]["ok"] is True
    sessions = store.read_json("public/data/2026/index.ko.json")["sessions"]
    assert sessions and all("데이터 분석" in entry["oneLine"] for entry in sessions)


def test_files_go_up_before_the_lists_that_point_at_them(store, no_real_steps):
    no_real_steps()
    mirror = FakeMirror(store)
    run(store, mirror)
    order = [prefix for prefix, _, _ in mirror.pushes]
    assert order.index("public/data/whatsnew/2026/items/") < order.index("public/data/whatsnew/2026/") < order.index("public/data/whatsnew/2026.json")
    assert order.index("public/data/2026/sessions/") < order.index("public/data/2026/")
    assert {prefix: delete for prefix, delete, _ in mirror.pushes if delete} == {"public/data/whatsnew/2026/": True, "public/data/2026/": True}
