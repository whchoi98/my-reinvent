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
    }
    assert public["items"][1]["categories"] == ["containers", "compute"]
    assert public["items"][2]["categories"] == ["other"]
    assert public["items"][2]["products"] == []


def test_publish_whatsnew_writes_the_year_file(tmp_path):
    store = LocalStore(tmp_path)
    public = publish_whatsnew(store, RAW)
    assert store.read_json("public/data/whatsnew/2025.json") == public
    assert len(public["items"]) == 3
