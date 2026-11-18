from urllib.parse import parse_qsl

import httpx
import pytest

from reinvent.collectors.catalog import collect_sessions
from reinvent.errors import CollectError


def client_for(handler):
    return httpx.Client(transport=httpx.MockTransport(handler))


def form(request: httpx.Request) -> dict:
    return dict(parse_qsl(request.content.decode()))


def test_pages_until_total_and_reads_both_answer_shapes():
    offsets, pauses = [], []

    def catalog(request):
        assert str(request.url) == "https://catalog.awsevents.com/api/sessions"
        assert request.headers["rfapiprofileid"] == "PROFILE"
        assert request.headers["rfwidgetid"] == "WIDGET"
        body = form(request)
        assert body["type"] == "session"
        offsets.append(body["from"])
        if body["from"] == "0":
            return httpx.Response(200, json={
                "responseCode": "0",
                "sectionList": [{"total": 3, "items": [{"code": "ANT319-R"}, {"code": "ANT319-R1"}]}],
            })
        return httpx.Response(200, json={"responseCode": "0", "total": 3, "items": [{"code": "SEC101"}]})

    result = collect_sessions(client_for(catalog), "PROFILE", "WIDGET", sleep=pauses.append)
    assert result == {"total": 3, "items": [{"code": "ANT319-R"}, {"code": "ANT319-R1"}, {"code": "SEC101"}]}
    assert offsets == ["0", "2"]
    assert pauses == [0.4]


def test_short_result_is_an_error():
    def catalog(request):
        if form(request)["from"] == "0":
            return httpx.Response(200, json={"sectionList": [{"total": 5, "items": [{"code": "A"}]}]})
        return httpx.Response(200, json={"total": 5, "items": []})

    with pytest.raises(CollectError, match="1 of 5"):
        collect_sessions(client_for(catalog), "P", "W", sleep=lambda seconds: None)


def test_http_error_is_reported_with_the_offset():
    with pytest.raises(CollectError, match="403 at offset 0"):
        collect_sessions(client_for(lambda request: httpx.Response(403)), "P", "W")


def test_unknown_answer_shape_is_an_error():
    with pytest.raises(CollectError, match="no items"):
        collect_sessions(client_for(lambda request: httpx.Response(200, json={"responseCode": "0"})), "P", "W")


def test_duplicate_codes_are_an_error():
    def catalog(request):
        return httpx.Response(200, json={"sectionList": [{"total": 2, "items": [{"code": "A"}, {"code": "A"}]}]})

    with pytest.raises(CollectError, match="duplicate"):
        collect_sessions(client_for(catalog), "P", "W")


def test_zero_total_is_an_error():
    def empty(request):
        return httpx.Response(200, json={"responseCode": "0", "sectionList": [{"total": 0, "items": []}]})

    with pytest.raises(CollectError, match="catalog reports no sessions"):
        collect_sessions(client_for(empty), "PROFILE", "WIDGET")
