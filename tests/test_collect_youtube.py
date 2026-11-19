import logging
from datetime import datetime, timezone

import httpx
import pytest

from reinvent.collectors.youtube import collect_videos, is_event_playlist, parse_duration
from reinvent.errors import CollectError, NothingYet, NoVideoYet

NOW = datetime(2026, 11, 18, 3, 0, tzinfo=timezone.utc)


def client_for(handler):
    return httpx.Client(transport=httpx.MockTransport(handler))


def video(video_id):
    return {
        "id": video_id,
        "snippet": {
            "title": "AWS re:Invent 2025 - Title (CMP307)",
            "description": "Abstract.\n\nLearn more:\n",
            "publishedAt": "2025-12-07T11:28:32Z",
        },
        "contentDetails": {"duration": "PT44M9S", "caption": "true"},
        "statistics": {"viewCount": "120"},
    }


def make_api(key: str):
    def handler(request: httpx.Request) -> httpx.Response:
        assert request.headers["x-goog-api-key"] == key
        assert "key" not in request.url.params
        return _answer(request)

    return handler


def _answer(request: httpx.Request) -> httpx.Response:
    query = dict(request.url.params)
    resource = request.url.path.rsplit("/", 1)[-1]
    if resource == "playlists":
        assert query["channelId"] == "CHANNEL"
        if "pageToken" not in query:
            return httpx.Response(200, json={
                "items": [
                    {"id": "PL1", "snippet": {"title": "AWS re:Invent 2025 - Compute"}},
                    {"id": "PLX", "snippet": {"title": "AWS re:Invent 2024 - Compute"}},
                ],
                "nextPageToken": "p2",
            })
        return httpx.Response(200, json={
            "items": [{"id": "PL2", "snippet": {"title": "AWS re:Invent 2025 - Lightning Talks"}}],
        })
    if resource == "playlistItems":
        if query["playlistId"] == "PL1":
            if "pageToken" not in query:
                return httpx.Response(200, json={
                    "items": [{"contentDetails": {"videoId": "vid00000001"}}],
                    "nextPageToken": "n",
                })
            return httpx.Response(200, json={"items": [{"contentDetails": {"videoId": "vid00000002"}}]})
        return httpx.Response(200, json={"items": [
            {"contentDetails": {"videoId": "vid00000002"}},
            {"contentDetails": {"videoId": "gone0000003"}},
        ]})
    if resource == "videos":
        ids = query["id"].split(",")
        return httpx.Response(200, json={"items": [video(i) for i in ids if not i.startswith("gone")]})
    return httpx.Response(404)


api = make_api("KEY")


def test_collects_event_playlists_and_merges_membership():
    result = collect_videos(client_for(api), "KEY", "CHANNEL", 2025, now=NOW)
    assert result["year"] == 2025
    assert result["channelId"] == "CHANNEL"
    assert result["fetchedAt"] == "2026-11-18T03:00:00+00:00"
    assert result["playlists"] == [
        {"id": "PL1", "title": "AWS re:Invent 2025 - Compute"},
        {"id": "PL2", "title": "AWS re:Invent 2025 - Lightning Talks"},
    ]
    assert [v["id"] for v in result["videos"]] == ["vid00000001", "vid00000002"]
    second = result["videos"][1]
    assert second["playlists"] == ["AWS re:Invent 2025 - Compute", "AWS re:Invent 2025 - Lightning Talks"]
    assert second["url"] == "https://www.youtube.com/watch?v=vid00000002"
    assert second["durationSec"] == 2649
    assert second["hasCaption"] is True
    assert second["viewCount"] == 120
    assert second["description"] == "Abstract.\n\nLearn more:\n"
    assert second["publishedAt"] == "2025-12-07T11:28:32Z"


@pytest.mark.parametrize(
    "iso, seconds",
    [("PT44M9S", 2649), ("PT2H8M", 7680), ("PT18S", 18), ("P1DT1H", 90000), ("P0D", 0)],
)
def test_parse_duration(iso, seconds):
    assert parse_duration(iso) == seconds


def test_parse_duration_rejects_other_text():
    with pytest.raises(CollectError):
        parse_duration("44 minutes")


@pytest.mark.parametrize(
    "title, expected",
    [
        ("AWS re:Invent 2025 - Compute", True),
        ("Discover how agentic AI is reshaping customer experience at AWS re:Invent 2025", True),
        ("AWS re:Invent 2024 - Compute", False),
        ("AWS Summit 2025", False),
    ],
)
def test_is_event_playlist(title, expected):
    assert is_event_playlist(title, 2025) is expected


def test_api_error_message_is_reported():
    def failing(request):
        return httpx.Response(400, json={"error": {"message": "API key expired. Please renew the API key."}})

    with pytest.raises(CollectError, match="API key expired"):
        collect_videos(client_for(failing), "KEY", "CHANNEL", 2025)


def test_no_matching_playlist_is_an_error():
    def empty(request):
        return httpx.Response(200, json={"items": [{"id": "PLX", "snippet": {"title": "AWS Summit 2025"}}]})

    with pytest.raises(NothingYet, match="no re:Invent 2025 playlist"):
        collect_videos(client_for(empty), "KEY", "CHANNEL", 2025)


def test_nothing_yet_is_a_collect_error():
    assert issubclass(NothingYet, CollectError)


def test_api_key_never_reaches_the_logs(caplog):
    caplog.set_level(logging.INFO)
    result = collect_videos(client_for(make_api("SECRET-KEY-VALUE")), "SECRET-KEY-VALUE", "CHANNEL", 2025, now=NOW)
    assert len(result["videos"]) == 2
    assert "SECRET-KEY-VALUE" not in caplog.text


def test_videos_answer_without_items_is_an_error():
    def handler(request):
        resource = request.url.path.rsplit("/", 1)[-1]
        if resource == "videos":
            return httpx.Response(200, json={"kind": "youtube#videoListResponse"})
        return api(request)

    with pytest.raises(CollectError, match="videos"):
        collect_videos(client_for(handler), "KEY", "CHANNEL", 2025)


def test_playlists_without_any_video_are_nothing_yet():
    def handler(request):
        resource = request.url.path.rsplit("/", 1)[-1]
        if resource == "playlistItems":
            return httpx.Response(200, json={"items": []})
        return api(request)

    with pytest.raises(NoVideoYet, match="the re:Invent 2025 playlists have no videos yet") as raised:
        collect_videos(client_for(handler), "KEY", "CHANNEL", 2025)
    assert isinstance(raised.value, NothingYet)


def test_no_playlist_is_not_the_empty_playlist_case():
    def empty(request):
        return httpx.Response(200, json={"items": []})

    with pytest.raises(NothingYet) as raised:
        collect_videos(client_for(empty), "KEY", "CHANNEL", 2025)
    assert not isinstance(raised.value, NoVideoYet)
