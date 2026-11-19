import copy
import json
import threading
import zipfile
from datetime import datetime, timezone

import pytest

from reinvent import refresh
from reinvent.errors import CollectError, GenerateError, NothingYet, NoVideoYet, ReinventError
from reinvent.generate import insights
from reinvent.generate.batch import GenerateResult
from reinvent.generate.bedrock import Usage
from reinvent.generate.style import has_hangul
from reinvent.generate.whatsnew import generate_whatsnew as real_generate_whatsnew
from reinvent.generate.abstracts import generate_abstracts as real_generate_abstracts
from reinvent.normalize.whatsnew import publish_whatsnew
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
            count = fields.get(refresh.COUNT_FIELD[name])
            if count is not None:
                ctx.check_count(count)  # like a real step, before it writes anything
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
        "work/whatsnew/2026.json", "work/insights/2026/", "work/rejected/insights/2026/",
        "raw/whatsnew/2026.json",
        "public/data/whatsnew/2026/items/", "public/data/whatsnew/2026/months/",
        "public/data/whatsnew/2026/", "public/data/whatsnew/2026.json",
        "work/abstract/2026/", "raw/catalog/2026/", "public/data/2026/sessions/", "public/data/2026/",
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
    assert "work/abstract/2026/" not in pushed  # it failed before its count guard, so it made nothing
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
    pushed = [prefix for prefix, _, _ in mirror.pushes]
    assert "public/data/2026/" not in pushed and "work/abstract/2026/" not in pushed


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
        "work/whatsnew/2026.json", "work/insights/2026/", "work/rejected/insights/2026/", "raw/whatsnew/2026.json",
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
        "work/rejected/insights/2026/", "public/data/whatsnew/2026.json",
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


# ---- final fix round: records that were paid for, the write-up guard, stopped generations -----


class BucketMirror:
    """A fake bucket kept by the test across runs that each start from an empty folder.

    pull copies out of `bucket`, push copies into it (and removes what the folder no longer has when
    `delete` is set); a prefix in `fail` raises on push like a denied upload.
    """

    def __init__(self, bucket, store, fail=()):
        self.bucket, self.store, self.fail = bucket, store, set(fail)
        self.pushed = []

    def list(self, prefix):
        return sorted(key for key in self.bucket if key.startswith(prefix))

    def pull(self, prefix, *, only=None):
        for key in self.list(prefix):
            if not prefix.endswith("/") and key != prefix:
                continue
            if only and key.rsplit("/", 1)[-1] not in only:
                continue
            self.store.write_bytes(key, self.bucket[key])

    def push(self, prefix, *, delete=False, exclude=None):
        self.pushed.append(prefix)
        if prefix in self.fail:
            raise ReinventError("aws s3 sync failed (exit 1): denied")
        if not prefix.endswith("/"):
            self.bucket[prefix] = self.store.read_bytes(prefix)
            return
        local = set(self.store.list(prefix))
        for key in local:
            self.bucket[key] = self.store.read_bytes(key)
        if delete:
            for key in [key for key in self.bucket if key.startswith(prefix) and key not in local]:
                if key.rsplit("/", 1)[-1] not in (exclude or []):
                    del self.bucket[key]


INSIGHT_ANSWER = {
    "ko": {
        "headline": "새 기능 출시", "benefit": "운영 간소화", "lead": ["새로운 기능이 출시되었습니다."],
        "features": [{"title": "주요 기능", "points": ["기능 하나 지원", "기능 둘 지원"]}],
        "regions": "발표에 명시되지 않음", "pricing": "별도 요금은 발표에 명시되지 않음",
        "oneLine": "새로운 기능을 사용할 수 있습니다.", "takeaway": ["운영 팀에 의미가 있는 변경입니다."],
    },
    "en": {
        "headline": "New feature launch", "benefit": "Simpler operations", "lead": ["A new feature is available."],
        "features": [{"title": "Main features", "points": ["Feature one", "Feature two"]}],
        "regions": "Not stated in the announcement", "pricing": "No separate pricing is stated",
        "oneLine": "A new feature can be used now.", "takeaway": ["Relevant for operations teams."],
    },
}


class PaidModel:
    """Answers title batches and write-up calls offline and records what each call paid for."""

    model = "fake-sonnet"

    def __init__(self, fail_insights=False):
        self.lock = threading.Lock()
        self.titles = []  # one list of announcement ids per title batch
        self.insights = []  # one announcement title per write-up call
        self.fail_insights = fail_insights

    def complete(self, prompt, schema, max_tokens, system=None):
        if schema is insights.SCHEMA:
            title = prompt.split("공지 제목: ", 1)[1].split("\n", 1)[0]
            with self.lock:
                self.insights.append(title)
            if self.fail_insights:
                raise GenerateError("model call failed: ThrottlingException: rate exceeded")
            return copy.deepcopy(INSIGHT_ANSWER), Usage(10, 10)
        answer, _ = KoModel().complete(prompt, schema, max_tokens)
        with self.lock:
            self.titles.append([item["id"] for item in answer["items"]])
        return answer, Usage(10, 10)


def feed(count):
    return {"year": 2026, "from": "2026-10-01", "to": "2026-12-31", "fetchedAt": "x", "items": [
        {"id": f"whats-new-v2#launch-{n}", "date": "2026-11-10", "postedAt": f"2026-11-10T{n // 60 % 24:02d}:{n % 60:02d}:00Z",
         "title": f"Headline {n}", "url": f"https://aws.amazon.com/x{n}", "bodyHtml": "<p>Body text.</p>",
         "products": [], "categories": ["containers"]} for n in range(count)
    ]}


def bucket_run(folder, bucket, model, steps=("whatsnew",), limits=LIMITS, fail=()):
    """One run of the job: an empty folder, the shared bucket."""
    assert not folder.exists()
    store = LocalStore(folder)
    logged = []
    status = refresh.run_refresh(
        store, BucketMirror(bucket, store, fail), 2026, steps=list(steps), model_factory=lambda: model,
        limits=limits, now=NOW, log=logged.append,
    )
    return status, logged


def keys_under(bucket, prefix):
    return sorted(key for key in bucket if key.startswith(prefix))


def test_the_write_up_answer_of_these_tests_is_valid():
    assert insights.insight_problems(INSIGHT_ANSWER, "Headline 1\nBody text.") == []


def test_records_paid_for_in_a_failed_step_reach_the_bucket_and_are_not_bought_again(tmp_path, monkeypatch):
    raw = feed(450)
    monkeypatch.setattr(refresh, "collect_whatsnew", lambda client, year, start, end: copy.deepcopy(raw))
    bucket = {}

    first = PaidModel()
    status, _ = bucket_run(tmp_path / "run1", bucket, first)
    entry = status["steps"]["whatsnew"]
    assert entry["ok"] is False and "only 300 of 450 announcements have Korean text" in entry["error"]
    assert len(first.titles) == 20 and sum(map(len, first.titles)) == 300  # batches of 15, up to the limit
    assert len(first.insights) == 150
    assert len(json.loads(bucket["work/whatsnew/2026.json"])["items"]) == 300
    assert len(keys_under(bucket, "work/insights/2026/")) == 150
    assert keys_under(bucket, "raw/") == [] and keys_under(bucket, "public/data/whatsnew/") == []
    assert json.loads(bucket["public/data/status.json"])["steps"]["whatsnew"]["ok"] is False

    second = PaidModel()
    status, _ = bucket_run(tmp_path / "run2", bucket, second)
    assert status["steps"]["whatsnew"]["ok"] is True
    assert len(second.titles) == 10 and sum(map(len, second.titles)) == 150  # only the ones run 1 left
    assert len(second.insights) == 150 and set(first.insights).isdisjoint(second.insights)
    paid = [public for batch in first.titles + second.titles for public in batch]
    assert sorted(paid) == sorted(f"launch-{n}" for n in range(450))  # every title was bought once
    published = json.loads(bucket["public/data/whatsnew/2026.json"])["items"]
    assert len(published) == 450 and all(has_hangul(item["title"]["ko"]) for item in published)
    assert sum(item["insight"] for item in published) == 300
    assert "raw/whatsnew/2026.json" in bucket


def test_work_records_go_up_before_the_raw_and_public_files(store, no_real_steps):
    no_real_steps()
    mirror = FakeMirror(store)
    run(store, mirror, steps=["whatsnew", "catalog"])
    order = [prefix for prefix, _, _ in mirror.pushes]
    assert order.index("work/insights/2026/") < order.index("raw/whatsnew/2026.json")
    assert order.index("work/rejected/insights/2026/") < order.index("raw/whatsnew/2026.json")
    assert order.index("work/abstract/2026/") < order.index("raw/catalog/2026/")


def test_a_step_that_fails_after_its_count_guard_uploads_its_work_records_only(store, no_real_steps, monkeypatch):
    no_real_steps()

    def step(ctx):
        ctx.check_count(5)
        ctx.store.write_json("work/abstract/2026/ANT101.json", {"key": "ANT101"})
        ctx.store.write_json("raw/catalog/2026/sessions-2026-11-19.json", {"items": []})
        raise RuntimeError("the build broke")

    monkeypatch.setitem(refresh.STEPS, "catalog", step)
    logged = []
    mirror = FakeMirror(store)
    status = refresh.run_refresh(store, mirror, 2026, steps=["catalog"], model_factory=lambda: None, limits=LIMITS,
                                 now=NOW, log=logged.append)
    assert status["steps"]["catalog"]["ok"] is False and "the build broke" in status["steps"]["catalog"]["error"]
    assert [prefix for prefix, _, _ in mirror.pushes] == ["work/abstract/2026/", "public/data/status.json"]
    assert any("work records" in line for line in logged)


def test_a_failed_work_upload_fails_the_step_and_the_other_work_uploads_are_still_tried(tmp_path, monkeypatch):
    raw = feed(3)
    monkeypatch.setattr(refresh, "collect_whatsnew", lambda client, year, start, end: copy.deepcopy(raw))
    bucket = {}
    status, logged = bucket_run(tmp_path / "run", bucket, PaidModel(), fail={"work/whatsnew/2026.json"})
    entry = status["steps"]["whatsnew"]
    assert entry["ok"] is False and entry["error"].startswith("ReinventError: aws s3 sync failed")
    assert len(keys_under(bucket, "work/insights/2026/")) == 3  # tried after the one that failed
    assert keys_under(bucket, "raw/") == [] and keys_under(bucket, "public/data/whatsnew/") == []
    assert any("upload failed" in line for line in logged)


def publish_from_pc(folder, bucket, raw):
    """What a PC publish leaves in the bucket: titles and write-ups for every announcement, the public files."""
    pc = LocalStore(folder)
    pc.write_json("raw/whatsnew/2026.json", raw)
    real_generate_whatsnew(pc, raw, KoModel(), log=lambda text: None)
    insights.generate_insights(pc, raw, PaidModel(), log=lambda text: None)
    publish_whatsnew(pc, raw)
    for key in [*pc.list("raw"), *pc.list("work"), *pc.list("public")]:
        bucket[key] = pc.read_bytes(key)


def test_records_of_an_older_prompt_version_do_not_shrink_the_published_write_ups(tmp_path, monkeypatch):
    raw = feed(40)
    monkeypatch.setattr(refresh, "collect_whatsnew", lambda client, year, start, end: copy.deepcopy(raw))
    bucket = {}
    publish_from_pc(tmp_path / "pc", bucket, raw)
    for key in keys_under(bucket, "work/insights/2026/"):
        bucket[key] = json.dumps({**json.loads(bucket[key]), "promptVersion": "insight-1"}).encode()
    published = {key: bucket[key] for key in keys_under(bucket, "public/data/whatsnew/")}
    assert sum(item["insight"] for item in json.loads(bucket["public/data/whatsnew/2026.json"])["items"]) == 40

    model = PaidModel()
    status, _ = bucket_run(tmp_path / "job", bucket, model, limits={**LIMITS, "insights": 10})
    entry = status["steps"]["whatsnew"]
    assert entry["ok"] is False
    assert "only 10 announcements have a write-up, fewer than 90% of the last run's 40" in entry["error"]
    assert model.titles == [] and len(model.insights) == 10
    assert {key: bucket[key] for key in keys_under(bucket, "public/data/whatsnew/")} == published
    renewed = [key for key in keys_under(bucket, "work/insights/2026/")
               if json.loads(bucket[key])["promptVersion"] == insights.INSIGHT_VERSION]
    assert len(renewed) == 10  # the write-ups this run paid for are kept for the next one


def test_the_write_up_guard_prefers_the_count_of_the_last_status_entry(store, real_whatsnew):
    store.write_json("public/data/status.json", {
        "updatedAt": "x", "steps": {"whatsnew": {"ok": True, "at": "x", "total": 5, "added": 0, "insights": 5}},
    })
    real_whatsnew["insights_result"] = GenerateResult()
    mirror = FakeMirror(store)
    status = run(store, mirror, steps=["whatsnew"])
    entry = status["steps"]["whatsnew"]
    assert entry["ok"] is False and "only 0 announcements have a write-up" in entry["error"]
    assert entry["previous"]["insights"] == 5
    pushed = [prefix for prefix, _, _ in mirror.pushes]
    assert "public/data/whatsnew/2026.json" not in pushed and "work/whatsnew/2026.json" in pushed


def test_the_write_up_guard_lets_ninety_percent_pass(store):
    ctx = refresh.Context("whatsnew", store, 2026, None, LIMITS, NOW, print, {"insights": 10})
    ctx.check_insights(9)
    with pytest.raises(ReinventError, match="fewer than 90%"):
        ctx.check_insights(8)
    refresh.Context("whatsnew", store, 2026, None, LIMITS, NOW, print, {}).check_insights(0)


def test_failed_write_ups_leave_a_mark_in_the_bucket_for_the_next_run(tmp_path, monkeypatch):
    raw = feed(3)
    monkeypatch.setattr(refresh, "collect_whatsnew", lambda client, year, start, end: copy.deepcopy(raw))
    bucket = {"work/rejected/insights/2026/old-one.json": b'{"failed": "earlier"}'}
    status, _ = bucket_run(tmp_path / "run", bucket, PaidModel(fail_insights=True))
    entry = status["steps"]["whatsnew"]
    assert entry["ok"] is True and entry["failed"] == 3
    assert keys_under(bucket, "work/rejected/insights/2026/") == [
        "work/rejected/insights/2026/launch-0.json", "work/rejected/insights/2026/launch-1.json",
        "work/rejected/insights/2026/launch-2.json", "work/rejected/insights/2026/old-one.json",
    ]
    assert "ThrottlingException" in json.loads(bucket["work/rejected/insights/2026/launch-0.json"])["failed"]


def test_a_stopped_generation_is_marked_logged_and_ends_with_exit_code_one(store, real_whatsnew):
    run(store, FakeMirror(store), steps=["whatsnew"])
    real_whatsnew["insights_result"] = GenerateResult(written=0, failed=[f"x{n}" for n in range(10)], stopped=True)
    logged = []
    mirror = FakeMirror(store)
    status = refresh.run_refresh(store, mirror, 2026, steps=["whatsnew"], model_factory=lambda: None, limits=LIMITS,
                                 now=NOW, log=logged.append)
    entry = status["steps"]["whatsnew"]
    assert entry["ok"] is True and entry["stopped"] is True and entry["failed"] == 10
    assert list(entry) == ["ok", "at", "total", "added", "insights", "failed", "stopped"]
    assert any("insights: stopped" in line for line in logged)
    assert "public/data/whatsnew/2026.json" in [prefix for prefix, _, _ in mirror.pushes]
    assert refresh.exit_code(status, ["whatsnew"]) == 1


def test_a_failed_step_keeps_the_marks_of_its_generation(store, real_whatsnew):
    real_whatsnew["titles_result"] = GenerateResult(failed=["a"])
    real_whatsnew["insights_result"] = GenerateResult(failed=["b"], stopped=True)
    status = run(store, FakeMirror(store), steps=["whatsnew"])  # no Korean title, so the step fails
    entry = status["steps"]["whatsnew"]
    assert entry["ok"] is False and entry["failed"] == 2 and entry["stopped"] is True


def test_exit_code_is_one_when_a_generation_stopped():
    assert refresh.exit_code({"steps": {"whatsnew": {"ok": True, "stopped": True}}}, ["whatsnew"]) == 1
    assert refresh.exit_code({"steps": {"whatsnew": {"ok": True, "failed": 3}}}, ["whatsnew"]) == 0


def test_announcements_left_out_for_an_unusable_id_are_counted_in_the_log(store, real_whatsnew):
    real_whatsnew["raw"] = {**RAW_WHATSNEW, "items": RAW_WHATSNEW["items"] + [
        {**RAW_WHATSNEW["items"][0], "id": "whats-new-v2#Not_Usable"},
    ]}
    logged = []
    refresh.run_refresh(store, FakeMirror(store), 2026, steps=["whatsnew"], model_factory=lambda: None, limits=LIMITS,
                        now=NOW, log=logged.append)
    assert any("1 announcement(s) with an unusable id" in line for line in logged)
    logged.clear()
    real_whatsnew.pop("raw")
    refresh.run_refresh(store, FakeMirror(store), 2026, steps=["whatsnew"], model_factory=lambda: None, limits=LIMITS,
                        now=NOW, log=logged.append)
    assert not any("unusable id" in line for line in logged)


def test_videos_of_an_empty_playlist_is_nothing_yet_with_its_own_note(store, monkeypatch):
    def empty(client, key, channel, year):
        raise NoVideoYet("the playlists have no videos yet")

    monkeypatch.setattr(refresh, "collect_videos", empty)
    monkeypatch.setenv("YOUTUBE_API_KEY", "k")
    status = run(store, FakeMirror(store), steps=["videos"])
    assert status["steps"]["videos"] == {"ok": True, "at": STAMP, "videos": 0, "captions": 0, "pending": 0, "note": "no video yet"}
    assert store.read_bytes("public/data/2026/captions-needed.txt") == b""


def test_videos_that_vanish_after_a_run_that_had_some_fail_the_step(store, monkeypatch):
    store.write_json("public/data/status.json", {
        "updatedAt": "x", "steps": {"videos": {"ok": True, "at": "x", "videos": 100, "captions": 90, "pending": 10}},
    })

    def nothing(client, key, channel, year):
        raise NothingYet("no playlist")

    monkeypatch.setattr(refresh, "collect_videos", nothing)
    monkeypatch.setenv("YOUTUBE_API_KEY", "k")
    mirror = FakeMirror(store)
    status = run(store, mirror, steps=["videos"])
    assert status["steps"]["videos"]["ok"] is False and "fewer than 90%" in status["steps"]["videos"]["error"]
    assert [prefix for prefix, _, _ in mirror.pushes] == ["public/data/status.json"]
