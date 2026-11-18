import httpx
import pytest

from reinvent.collectors.thumbnails import collect_thumbnails, thumb_key
from reinvent.errors import CollectError
from reinvent.normalize.model import Session, Video
from reinvent.store import LocalStore

JPEG = b"\xff\xd8" + b"0" * 3000


def session(code, video_id):
    return Session(key=f"2025-{code}", year=2025, code=code, title={"en": code, "ko": None},
                   abstract={"en": "", "ko": None}, source_abstract="youtube-description",
                   video=Video(video_id, f"https://www.youtube.com/watch?v={video_id}", 60, "2025-12-03"))


def client(handler):
    return httpx.Client(transport=httpx.MockTransport(handler))


def image(request):
    return httpx.Response(200, content=JPEG, headers={"content-type": "image/jpeg"})


def test_saves_the_large_image_and_keeps_existing_files(tmp_path):
    store, seen = LocalStore(tmp_path), []

    def handler(request):
        seen.append(str(request.url))
        return image(request)

    sessions = [session("CMP307", "vidA"), session("AIM331", "vidB")]
    store.write_bytes(thumb_key(2025, "2025-AIM331"), b"already")
    result = collect_thumbnails(client(handler), store, sessions, 2025, sleep=lambda seconds: None)
    assert (result.saved, result.kept, result.missing) == (1, 1, [])
    assert seen == ["https://i.ytimg.com/vi/vidA/maxresdefault.jpg"]
    assert store.read_bytes("public/img/2025/2025-CMP307.jpg") == JPEG
    assert store.read_bytes("public/img/2025/2025-AIM331.jpg") == b"already"


def test_falls_back_to_the_smaller_image_and_reports_missing_ones(tmp_path):
    store = LocalStore(tmp_path)

    def handler(request):
        if "vidGone" in request.url.path or request.url.path.endswith("maxresdefault.jpg"):
            return httpx.Response(404, content=b"placeholder", headers={"content-type": "image/jpeg"})
        return image(request)

    result = collect_thumbnails(client(handler), store, [session("CMP307", "vidA"), session("X1", "vidGone")],
                                2025, sleep=lambda seconds: None)
    assert (result.saved, result.missing) == (1, ["2025-X1"])
    assert store.exists("public/img/2025/2025-CMP307.jpg")


def test_skips_sessions_without_video_and_honours_the_limit(tmp_path):
    store = LocalStore(tmp_path)
    plain = Session(key="2026-A", year=2026, code="A", title={"en": "A", "ko": None},
                    abstract={"en": "", "ko": None}, source_abstract="catalog")
    sessions = [plain, session("A1", "vid1"), session("A2", "vid2")]
    result = collect_thumbnails(client(image), store, sessions, 2025, sleep=lambda seconds: None, limit=1)
    assert (result.saved, result.kept) == (1, 0)


def test_an_unexpected_status_stops_the_run(tmp_path):
    with pytest.raises(CollectError):
        collect_thumbnails(client(lambda request: httpx.Response(429)), LocalStore(tmp_path),
                           [session("A1", "vid1")], 2025, sleep=lambda seconds: None)
