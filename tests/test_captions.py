import io
import json
import tarfile
import zipfile

import pytest

from reinvent.captions import choose_track, import_captions, iter_caption_files, parse_track
from reinvent.store import LocalStore

VALID = {"AAAAAAAAAA1", "-BBBBBBBBB2", "CCCCCCCCCC3"}


def json3(text="hello world", *, asr=False):
    segment = {"utf8": text}
    if asr:
        segment["acAsrConf"] = 0
    return json.dumps({"events": [{"tStartMs": 0, "segs": [segment]}, {"tStartMs": 900, "segs": [{"utf8": "\n"}]}]}).encode()


def rolling(text="hello world"):
    """An automatic track without confidence values: YouTube writes these as rolling caption windows."""
    events = [
        {"tStartMs": 0, "id": 1, "wpWinPosId": 1, "wsWinStyleId": 1},
        {"tStartMs": 10, "wWinId": 1, "segs": [{"utf8": text}, {"utf8": " again", "tOffsetMs": 400}]},
        {"tStartMs": 900, "wWinId": 1, "aAppend": 1, "segs": [{"utf8": "\n"}]},
    ]
    return json.dumps({"events": events}).encode()


def make_zip(path, files):
    with zipfile.ZipFile(path, "w") as archive:
        for name, data in files.items():
            archive.writestr(name, data)
    return path


def test_parse_track_reads_name_and_content():
    track = parse_track("-BBBBBBBBB2.en-US.json3", json3(asr=True))
    assert (track.video_id, track.lang, track.asr, track.events) == ("-BBBBBBBBB2", "en-US", True, 1)


@pytest.mark.parametrize(
    "name, data",
    [
        ("notes.txt", b"hello"),
        ("AAAAAAAAAA1.json3", json3()),
        ("short.en.json3", json3()),
        ("AAAAAAAAAA1.en.json3", b"not json"),
        ("AAAAAAAAAA1.en.json3", b"[]"),
        ("AAAAAAAAAA1.en.json3", json.dumps({"events": [{"segs": [{"utf8": "\n"}]}]}).encode()),
        ("AAAAAAAAAA1.en.json3", json.dumps({"events": [{"segs": 5}]}).encode()),
        ("AAAAAAAAAA1.en.json3", json.dumps({"events": [{"segs": {"utf8": "x"}}]}).encode()),
        ("AAAAAAAAAA1.en.json3", b"[" * 100000),
    ],
)
def test_parse_track_rejects_unusable_files(name, data):
    assert parse_track(name, data) is None


def test_a_rolling_track_is_automatic_even_without_confidence_values():
    track = parse_track("AAAAAAAAAA1.en.json3", rolling())
    assert (track.asr, track.events) == (True, 2)


def test_choose_track_prefers_hand_made_then_plain_english():
    manual_us = parse_track("AAAAAAAAAA1.en-US.json3", json3())
    auto_en = parse_track("AAAAAAAAAA1.en.json3", json3(asr=True))
    auto_orig = parse_track("AAAAAAAAAA1.en-orig.json3", json3(asr=True))
    assert choose_track([auto_orig, auto_en, manual_us]) is manual_us
    manual_en = parse_track("AAAAAAAAAA1.en.json3", json3())
    assert choose_track([manual_us, manual_en]) is manual_en


def test_choose_track_takes_the_named_hand_made_track_over_a_plain_automatic_one():
    # What the channel uploads is named like en-eEY6OEpapPo; the plain "en" next to it is automatic.
    named = parse_track("AAAAAAAAAA1.en-eEY6OEpapPo.json3", json3())
    copy = parse_track("AAAAAAAAAA1.en-en-eEY6OEpapPo.json3", json3())
    retold = parse_track("AAAAAAAAAA1.en.json3", rolling())
    orig = parse_track("AAAAAAAAAA1.en-orig.json3", json3(asr=True))
    assert choose_track([retold, orig, copy, named]) is named
    assert choose_track([copy, retold]) is copy


def test_choose_track_takes_the_original_recognition_among_automatic_tracks():
    # The plain "en" automatic track can be a machine retelling of the recognition, so -orig goes first.
    retold = parse_track("AAAAAAAAAA1.en.json3", rolling())
    orig = parse_track("AAAAAAAAAA1.en-orig.json3", json3(asr=True))
    assert choose_track([retold, orig]) is orig
    assert choose_track([retold]) is retold


def test_import_from_zip_writes_one_caption_per_video(tmp_path):
    store = LocalStore(tmp_path / "data")
    source = make_zip(tmp_path / "captions-2025.zip", {
        "AAAAAAAAAA1.en.json3": json3("auto", asr=True),
        "AAAAAAAAAA1.en-US.json3": json3("manual"),
        "./-BBBBBBBBB2.en.json3": json3("dash"),
        "ZZZZZZZZZZ9.en.json3": json3("other video"),
        "AAAAAAAAAA1.en.vtt": b"WEBVTT",
        "broken.en.json3": b"{",
    })
    result = import_captions(source, store, 2025, VALID)
    assert result.imported == ["-BBBBBBBBB2", "AAAAAAAAAA1"]
    assert result.invalid == ["broken.en.json3"]
    assert result.unknown == ["ZZZZZZZZZZ9"]
    assert result.missing == ["CCCCCCCCCC3"]
    assert store.read_bytes("raw/youtube/2025/captions/AAAAAAAAAA1.json3") == json3("manual")
    assert store.read_bytes("raw/youtube/2025/captions/-BBBBBBBBB2.json3") == json3("dash")
    assert store.read_json("raw/youtube/2025/captions/_index.json") == {
        "-BBBBBBBBB2": {"lang": "en", "asr": False, "events": 1},
        "AAAAAAAAAA1": {"lang": "en-US", "asr": False, "events": 1},
    }


def test_a_second_import_adds_to_the_index(tmp_path):
    store = LocalStore(tmp_path / "data")
    import_captions(make_zip(tmp_path / "one.zip", {"AAAAAAAAAA1.en.json3": json3()}), store, 2025, VALID)
    result = import_captions(make_zip(tmp_path / "two.zip", {"CCCCCCCCCC3.en.json3": json3()}), store, 2025, VALID)
    assert result.imported == ["CCCCCCCCCC3"]
    assert result.missing == ["-BBBBBBBBB2"]
    assert sorted(store.read_json("raw/youtube/2025/captions/_index.json")) == ["AAAAAAAAAA1", "CCCCCCCCCC3"]


def test_import_reports_the_videos_left_with_an_automatic_caption(tmp_path):
    store = LocalStore(tmp_path / "data")
    source = make_zip(tmp_path / "captions.zip", {
        "AAAAAAAAAA1.en.json3": rolling(),
        "AAAAAAAAAA1.en-eEY6OEpapPo.json3": json3("manual"),
        "CCCCCCCCCC3.en.json3": rolling("only automatic"),
    })
    result = import_captions(source, store, 2025, VALID)
    assert result.automatic == ["CCCCCCCCCC3"]
    assert store.read_json("raw/youtube/2025/captions/_index.json") == {
        "AAAAAAAAAA1": {"lang": "en-eEY6OEpapPo", "asr": False, "events": 1},
        "CCCCCCCCCC3": {"lang": "en", "asr": True, "events": 2},
    }


def test_reads_a_folder_and_a_tar_archive(tmp_path):
    folder = tmp_path / "captions"
    folder.mkdir()
    (folder / "AAAAAAAAAA1.en.json3").write_bytes(json3())
    (folder / ".todo.txt").write_text("ignored")
    assert [name for name, _ in iter_caption_files(folder)] == ["AAAAAAAAAA1.en.json3"]

    archive_path = tmp_path / "captions-2025.tar.gz"
    with tarfile.open(archive_path, "w:gz") as archive:
        data = json3()
        info = tarfile.TarInfo("./AAAAAAAAAA1.en.json3")
        info.size = len(data)
        archive.addfile(info, io.BytesIO(data))
    assert [name for name, _ in iter_caption_files(archive_path)] == ["AAAAAAAAAA1.en.json3"]


def test_other_sources_are_rejected(tmp_path):
    plain = tmp_path / "captions.txt"
    plain.write_text("nope")
    with pytest.raises(ValueError):
        list(iter_caption_files(plain))
