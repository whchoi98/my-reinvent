import pytest

from reinvent.store import LocalStore


def test_json_round_trip_keeps_korean(tmp_path):
    store = LocalStore(tmp_path)
    store.write_json("public/data/2026/index.ko.json", {"title": "분석", "n": 1})
    assert store.read_json("public/data/2026/index.ko.json") == {"title": "분석", "n": 1}
    assert "분석".encode("utf-8") in (tmp_path / "public/data/2026/index.ko.json").read_bytes()


def test_list_returns_sorted_keys_under_prefix(tmp_path):
    store = LocalStore(tmp_path)
    store.write_bytes("raw/catalog/2026/sessions-2026-11-18.json", b"{}")
    store.write_bytes("raw/catalog/2026/sessions-2026-11-17.json", b"{}")
    store.write_bytes("raw/youtube/2025/videos.json", b"{}")
    assert store.list("raw/catalog/2026") == [
        "raw/catalog/2026/sessions-2026-11-17.json",
        "raw/catalog/2026/sessions-2026-11-18.json",
    ]
    assert store.list("raw/missing") == []


def test_exists_and_overwrite_leave_no_temporary_files(tmp_path):
    store = LocalStore(tmp_path)
    assert not store.exists("a/b.json")
    store.write_json("a/b.json", [1])
    store.write_json("a/b.json", [2])
    assert store.exists("a/b.json")
    assert store.read_json("a/b.json") == [2]
    assert [p.name for p in (tmp_path / "a").iterdir()] == ["b.json"]


@pytest.mark.parametrize("key", ["", "/etc/passwd", "../outside.json", "raw/../../x"])
def test_rejects_keys_that_escape_the_root(tmp_path, key):
    with pytest.raises(ValueError):
        LocalStore(tmp_path).path(key)


def test_delete_removes_a_file_and_ignores_a_missing_one(tmp_path):
    store = LocalStore(tmp_path)
    store.write_json("a/b.json", [1])
    store.delete("a/b.json")
    assert not store.exists("a/b.json")
    store.delete("a/b.json")
