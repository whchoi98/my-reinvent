from reinvent.normalize.whatsnew import build_whatsnew, category_label, publish_whatsnew
from reinvent.store import LocalStore


def raw_item(name, *, date="2025-11-20", categories=("containers",), products=("amazon-eks",), body="<p>First sentence. Second sentence. Third sentence.</p>"):
    return {
        "id": f"whats-new-v2#{name}",
        "date": date,
        "postedAt": f"{date}T17:00:00Z",
        "title": f"Headline {name}",
        "url": f"https://aws.amazon.com/about-aws/whats-new/2025/11/{name}",
        "bodyHtml": body,
        "products": list(products),
        "categories": list(categories),
    }


RAW = {
    "year": 2025,
    "from": "2025-11-01",
    "to": "2025-12-05",
    "fetchedAt": "2026-11-18T03:00:00+00:00",
    "items": [
        raw_item("launch-a"),
        raw_item("launch-b", categories=("containers", "compute")),
        raw_item("launch-c", categories=(), products=()),
    ],
}


def test_category_label_known_and_unknown():
    assert category_label("containers") == {"ko": "컨테이너", "en": "Containers"}
    assert category_label("other") == {"ko": "기타", "en": "Other"}
    assert category_label("brand-new-area") == {"ko": "Brand new area", "en": "Brand new area"}


def test_build_whatsnew_shapes_items_and_counts_categories():
    public = build_whatsnew(RAW)
    assert public["year"] == 2025
    assert public["range"] == {"from": "2025-11-01", "to": "2025-12-05"}
    assert public["categories"] == [
        {"id": "containers", "label": {"ko": "컨테이너", "en": "Containers"}, "count": 2},
        {"id": "compute", "label": {"ko": "컴퓨팅", "en": "Compute"}, "count": 1},
        {"id": "other", "label": {"ko": "기타", "en": "Other"}, "count": 1},
    ]
    assert public["items"][0] == {
        "id": "launch-a",
        "date": "2025-11-20",
        "url": "https://aws.amazon.com/about-aws/whats-new/2025/11/launch-a",
        "title": {"ko": "Headline launch-a", "en": "Headline launch-a"},
        "summary": {"ko": "First sentence. Second sentence.", "en": "First sentence. Second sentence."},
        "categories": ["containers"],
        "products": ["amazon-eks"],
        "sessions": [],
        "insight": False,
    }
    assert public["items"][1]["categories"] == ["containers", "compute"]
    assert public["items"][2]["categories"] == ["other"]
    assert public["items"][2]["products"] == []


def test_publish_whatsnew_writes_the_year_file(tmp_path):
    store = LocalStore(tmp_path)
    counts = publish_whatsnew(store, RAW)
    assert counts == {"items": 3, "categories": 3, "months": 1, "insights": 0, "skipped": 0}
    assert store.read_json("public/data/whatsnew/2025.json") == build_whatsnew(RAW)
    assert len(store.read_json("public/data/whatsnew/2025.json")["items"]) == 3


def test_generated_korean_text_and_category_are_merged():
    from reinvent.generate.whatsnew import item_hash
    from reinvent.normalize.whatsnew import build_whatsnew

    tagged = {"id": "whats-new-v2#launch-a", "date": "2026-11-17", "title": "Introducing A",
              "url": "https://aws.amazon.com/a/", "bodyHtml": "<p>A is new. It helps.</p>",
              "products": ["amazon-emr"], "categories": ["analytics"]}
    untagged = {**tagged, "id": "whats-new-v2#launch-b", "title": "Introducing B", "categories": []}
    stale = {**tagged, "id": "whats-new-v2#launch-c", "title": "Introducing C"}
    generated = {
        "launch-a": {"inputHash": item_hash(tagged), "title": "A 출시", "summary": "A가 나왔습니다. 도움이 됩니다.", "category": "compute"},
        "launch-b": {"inputHash": item_hash(untagged), "title": "B 출시", "summary": "B가 나왔습니다. 도움이 됩니다.", "category": "compute"},
        "launch-c": {"inputHash": "0000000000000000", "title": "옛 제목", "summary": "옛 요약입니다.", "category": "compute"},
    }
    public = build_whatsnew({"year": 2026, "from": "2026-11-01", "to": "2026-12-04", "items": [tagged, untagged, stale]}, generated)
    first, second, third = public["items"]
    assert first["title"] == {"ko": "A 출시", "en": "Introducing A"}
    assert first["summary"]["ko"] == "A가 나왔습니다. 도움이 됩니다."
    assert first["summary"]["en"] == "A is new. It helps."
    assert first["categories"] == ["analytics"]
    assert second["categories"] == ["compute"]
    assert third["title"] == {"ko": "Introducing C", "en": "Introducing C"}
    assert [category["id"] for category in public["categories"]] == ["analytics", "compute"]


def insight_of(label):
    one = {"headline": label, "benefit": "b", "lead": ["l"], "features": [], "regions": "", "pricing": "", "oneLine": "o", "takeaway": ["t"]}
    return one


def insight_record(entry, label, *, input_hash=None):
    from reinvent.generate.insights import INSIGHT_VERSION, insight_hash

    return {"inputHash": input_hash or insight_hash(entry), "promptVersion": INSIGHT_VERSION, "model": "m",
            "at": "2026-11-18T00:00:00+00:00", "ko": insight_of(f"{label} ko"), "en": insight_of(f"{label} en")}


def two_month_raw():
    items = [
        raw_item("dec-b", date="2025-12-02"),
        raw_item("dec-a", date="2025-12-01", categories=("compute",)),
        raw_item("nov-b", date="2025-11-20", categories=()),
        raw_item("nov-a", date="2025-11-10"),
    ]
    items[0]["postedAt"] = "2025-12-02T18:00:00Z"
    return {"year": 2025, "from": "2025-11-01", "to": "2025-12-05", "fetchedAt": "2026-11-18T03:00:00+00:00", "items": items}


def seed(store, raw):
    from reinvent.generate.insights import insight_key
    by_id = {entry["id"].split("#")[-1]: entry for entry in raw["items"]}
    store.write_json(insight_key(2025, "dec-b"), insight_record(by_id["dec-b"], "dec-b"))
    store.write_json(insight_key(2025, "nov-a"), insight_record(by_id["nov-a"], "nov-a", input_hash="0000000000000000"))
    store.write_json(insight_key(2025, "nov-b"), insight_record(by_id["nov-b"], "nov-b"))


def test_publish_writes_index_months_and_details(tmp_path):
    store = LocalStore(tmp_path)
    raw = two_month_raw()
    seed(store, raw)
    counts = publish_whatsnew(store, raw)
    assert counts == {"items": 4, "categories": 3, "months": 2, "insights": 2, "skipped": 0}

    listing = store.read_json("public/data/whatsnew/2025.json")
    assert [item["id"] for item in listing["items"]] == ["dec-b", "dec-a", "nov-b", "nov-a"]
    assert [item["insight"] for item in listing["items"]] == [True, False, True, False]
    assert list(listing["items"][0]) == ["id", "date", "url", "title", "summary", "categories", "products", "sessions", "insight"]

    index = store.read_json("public/data/whatsnew/2025/index.json")
    assert index["year"] == 2025
    assert index["range"] == {"from": "2025-11-01", "to": "2025-12-05"}
    assert index["updatedAt"] == "2026-11-18T03:00:00+00:00"
    assert index["total"] == 4
    assert index["categories"] == listing["categories"]
    assert index["months"] == [{"id": "2025-12", "count": 2}, {"id": "2025-11", "count": 2}]
    assert index["latest"] == listing["items"]


def test_index_latest_holds_at_most_eight_items(tmp_path):
    store = LocalStore(tmp_path)
    raw = {**RAW, "items": [raw_item(f"launch-{n}") for n in range(10)]}
    publish_whatsnew(store, raw)
    index = store.read_json("public/data/whatsnew/2025/index.json")
    assert [item["id"] for item in index["latest"]] == [f"launch-{n}" for n in range(8)]
    assert index["total"] == 10


def test_month_files_hold_only_that_month_newest_first(tmp_path):
    store = LocalStore(tmp_path)
    raw = two_month_raw()
    # Raw order is not trusted inside a month: the later postedAt must come first.
    raw["items"][1]["postedAt"] = "2025-12-02T19:00:00Z"
    publish_whatsnew(store, raw)
    december = store.read_json("public/data/whatsnew/2025/months/2025-12.json")
    assert december["year"] == 2025 and december["month"] == "2025-12"
    assert [item["id"] for item in december["items"]] == ["dec-a", "dec-b"]
    november = store.read_json("public/data/whatsnew/2025/months/2025-11.json")
    assert [item["id"] for item in november["items"]] == ["nov-b", "nov-a"]


def test_detail_files_carry_the_insight_only_when_current(tmp_path):
    store = LocalStore(tmp_path)
    raw = two_month_raw()
    seed(store, raw)
    publish_whatsnew(store, raw)
    with_insight = store.read_json("public/data/whatsnew/2025/items/dec-b.json")
    assert list(with_insight) == ["id", "year", "date", "url", "title", "summary", "categories", "products", "insight", "sessions"]
    assert with_insight["id"] == "dec-b" and with_insight["year"] == 2025 and with_insight["date"] == "2025-12-02"
    assert with_insight["insight"] == {"ko": insight_of("dec-b ko"), "en": insight_of("dec-b en")}
    assert with_insight["sessions"] == []
    listing = {item["id"]: item for item in store.read_json("public/data/whatsnew/2025.json")["items"]}
    assert with_insight["title"] == listing["dec-b"]["title"]
    assert with_insight["summary"] == listing["dec-b"]["summary"]
    assert store.read_json("public/data/whatsnew/2025/items/nov-a.json")["insight"] is None
    assert store.read_json("public/data/whatsnew/2025/items/dec-a.json")["insight"] is None


def test_republish_removes_files_of_gone_items_and_empty_months(tmp_path):
    store = LocalStore(tmp_path)
    raw = two_month_raw()
    publish_whatsnew(store, raw)
    store.write_json("public/data/whatsnew/2025/items/orphan.json", {"id": "orphan"})
    store.write_json("public/data/whatsnew/2026.json", {"keep": True})
    store.write_json("public/data/whatsnew/2025/notes.json", {})
    smaller = {**raw, "items": [item for item in raw["items"] if not item["date"].startswith("2025-11")]}
    publish_whatsnew(store, smaller)
    assert not store.exists("public/data/whatsnew/2025/months/2025-11.json")
    assert not store.exists("public/data/whatsnew/2025/items/nov-a.json")
    assert not store.exists("public/data/whatsnew/2025/items/orphan.json")
    assert not store.exists("public/data/whatsnew/2025/notes.json")
    assert store.exists("public/data/whatsnew/2025/months/2025-12.json")
    assert store.exists("public/data/whatsnew/2025/items/dec-a.json")
    assert store.read_json("public/data/whatsnew/2026.json") == {"keep": True}


UNUSABLE = ("../escape", "a/b", "", "x" * 161, "dot.name", "space name", "line-end\n")


def test_an_announcement_with_an_unusable_id_is_left_out_of_every_file(tmp_path):
    from reinvent.generate.insights import insight_key

    store = LocalStore(tmp_path)
    raw = two_month_raw()
    # Each bad one sits in its own month so that a month made only of bad entries would show up as a file.
    raw["items"] += [{**raw_item("bad", date="2025-10-15"), "id": f"whats-new-v2#{bad}"} for bad in UNUSABLE]
    seed(store, raw)
    store.write_json(insight_key(2025, "Upper"), insight_record(raw["items"][5], "Upper"))
    counts = publish_whatsnew(store, raw)
    assert counts == {"items": 4, "categories": 3, "months": 2, "insights": 2, "skipped": len(UNUSABLE)}

    listing = store.read_json("public/data/whatsnew/2025.json")
    assert [item["id"] for item in listing["items"]] == ["dec-b", "dec-a", "nov-b", "nov-a"]
    assert sum(category["count"] for category in listing["categories"]) == 4
    index = store.read_json("public/data/whatsnew/2025/index.json")
    assert index["total"] == 4
    assert [month["id"] for month in index["months"]] == ["2025-12", "2025-11"]
    assert [item["id"] for item in index["latest"]] == ["dec-b", "dec-a", "nov-b", "nov-a"]
    assert sorted(store.list("public")) == sorted([
        "public/data/whatsnew/2025.json",
        "public/data/whatsnew/2025/index.json",
        "public/data/whatsnew/2025/months/2025-11.json",
        "public/data/whatsnew/2025/months/2025-12.json",
        *(f"public/data/whatsnew/2025/items/{name}.json" for name in ("dec-a", "dec-b", "nov-a", "nov-b")),
    ])
    # The detail files still belong to their own announcements.
    assert store.read_json("public/data/whatsnew/2025/items/dec-b.json")["insight"]["ko"] == insight_of("dec-b ko")


def test_an_unusable_id_never_becomes_part_of_a_key(tmp_path):
    from reinvent.normalize.whatsnew import build_whatsnew_files, unusable_ids

    raw = {**RAW, "items": [raw_item("fine"), *({**raw_item("fine"), "id": f"whats-new-v2#{bad}"} for bad in UNUSABLE)]}
    files = build_whatsnew_files(raw)
    assert all(bad not in key for key in files for bad in UNUSABLE if bad)
    assert unusable_ids(raw) == list(UNUSABLE)
    assert unusable_ids(RAW) == []
    assert build_whatsnew(raw) == build_whatsnew({**RAW, "items": [raw_item("fine")]})


def test_a_mixed_case_id_is_published_in_lower_case(tmp_path):
    # Fifteen announcements of 2025 have ids such as "launch-e4he9rY1WJhUQPJNQ2KCHj".
    from reinvent.generate.whatsnew import public_id
    from reinvent.normalize.whatsnew import build_whatsnew_files, unusable_ids

    mixed = {**raw_item("fine"), "id": "whats-new-v2#launch-e4he9rY1WJhUQPJNQ2KCHj"}
    assert public_id(mixed) == "launch-e4he9ry1wjhuqpjnq2kchj"
    raw = {**RAW, "items": [mixed]}
    assert unusable_ids(raw) == []
    files = build_whatsnew_files(raw, {}, {})
    assert any(key.endswith("/items/launch-e4he9ry1wjhuqpjnq2kchj.json") for key in files)


def test_a_second_announcement_with_the_same_id_in_lower_case_is_left_out(tmp_path):
    from reinvent.normalize.whatsnew import build_whatsnew_files, unusable_ids

    raw = {**RAW, "items": [{**raw_item("fine"), "id": "whats-new-v2#AbC"}, {**raw_item("fine"), "id": "whats-new-v2#aBc"}]}
    assert unusable_ids(raw) == ["abc"]
    files = build_whatsnew_files(raw, {}, {})
    assert sum(1 for key in files if "/items/" in key) == 1
