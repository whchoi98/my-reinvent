from datetime import date, datetime, timezone

import httpx
import pytest

from reinvent.collectors.whatsnew import collect_whatsnew, pacific_date
from reinvent.errors import CollectError

START, END = date(2025, 11, 1), date(2025, 12, 5)
NOW = datetime(2026, 11, 18, 3, 0, tzinfo=timezone.utc)


def client_for(handler):
    return httpx.Client(transport=httpx.MockTransport(handler))


def entry(name, posted, *, products=("amazon-eks",), categories=("containers",)):
    tags = [{"tagNamespaceId": "whats-new-v2#year", "name": "2025"}]
    tags += [{"tagNamespaceId": "whats-new-v2#general-products", "name": p} for p in products]
    tags += [{"tagNamespaceId": "whats-new-v2#marketing-marchitecture", "name": c} for c in categories]
    return {
        "item": {
            "id": f"whats-new-v2#{name}",
            "additionalFields": {
                "headline": f" Headline {name} ",
                "headlineUrl": f"/about-aws/whats-new/2025/11/{name}",
                "postDateTime": posted,
                "postBody": f"<p>Body {name}</p>",
            },
        },
        "tags": tags,
    }


def untagged(name, posted, *, products=("amazon-dynamodb",)):
    """A post from the newer publishing path: no year tag, tags in the GLOBAL namespaces only."""
    tags = [{"tagNamespaceId": "GLOBAL#aws-aws-products-and-services", "id": f"GLOBAL#aws-aws-products-and-services#{p}",
             "name": p.replace("-", " ").title()} for p in products]
    tags.append({"tagNamespaceId": "GLOBAL#aws-technology-categories", "id": "GLOBAL#aws-technology-categories#databases", "name": "Databases"})
    made = entry(name, posted)
    made["tags"] = tags
    return made


def paged(pages):
    """Answers every walk with the same pages; `seen` lists (page size, page) in the order asked."""
    seen = []

    def handler(request):
        query = dict(request.url.params)
        assert query["item.directoryId"] == "whats-new-v2"
        assert "tags.id" not in query  # a filter on the year tag leaves out the posts that have none
        assert query["sort_order"] == "desc"
        page = int(query["page"])
        seen.append((int(query["size"]), page))
        return httpx.Response(200, json={"items": pages[page] if page < len(pages) else []})

    return handler, seen


def one_walk(handler, year, start, end, **options):
    return collect_whatsnew(client_for(handler), year, start, end, page_sizes=(100,), **options)


@pytest.mark.parametrize(
    "posted, expected",
    [
        ("2025-11-01T06:30:00Z", date(2025, 10, 31)),  # 23:30 on Oct 31, daylight time
        ("2025-11-01T07:30:00Z", date(2025, 11, 1)),
        ("2025-12-06T07:30:00Z", date(2025, 12, 5)),  # 23:30 on Dec 5, standard time
        ("2025-12-06T08:30:00Z", date(2025, 12, 6)),
    ],
)
def test_pacific_date(posted, expected):
    assert pacific_date(posted) == expected


def test_keeps_only_the_window_and_stops_after_it():
    handler, seen = paged([
        [entry("late-fix", "2026-11-02T08:00:00Z"), entry("b", "2025-12-06T07:30:00Z")],
        [entry("a", "2025-11-20T17:00:00Z", products=("amazon-eks ", "amazon-ecs"), categories=()),
         entry("old", "2025-10-30T17:00:00Z")],
        [entry("older", "2025-10-01T17:00:00Z")],
        [entry("never-read", "2025-09-01T17:00:00Z")],
    ])
    result = one_walk(handler, 2025, START, END, now=NOW)
    assert seen == [(100, 0), (100, 1), (100, 2)]
    assert result["year"] == 2025
    assert (result["from"], result["to"]) == ("2025-11-01", "2025-12-05")
    assert result["fetchedAt"] == "2026-11-18T03:00:00+00:00"
    assert [item["id"] for item in result["items"]] == ["whats-new-v2#b", "whats-new-v2#a"]
    first, second = result["items"]
    assert first == {
        "id": "whats-new-v2#b",
        "date": "2025-12-05",
        "postedAt": "2025-12-06T07:30:00Z",
        "title": "Headline b",
        "url": "https://aws.amazon.com/about-aws/whats-new/2025/11/b",
        "bodyHtml": "<p>Body b</p>",
        "products": ["amazon-eks"],
        "categories": ["containers"],
    }
    assert second["products"] == ["amazon-eks", "amazon-ecs"]
    assert second["categories"] == []


def test_the_same_item_on_two_pages_is_kept_once():
    handler, _ = paged([
        [entry("a", "2025-11-20T17:00:00Z")],
        [entry("a", "2025-11-20T17:00:00Z"), entry("old", "2025-10-01T17:00:00Z")],
        [entry("older", "2025-09-01T17:00:00Z")],
    ])
    result = collect_whatsnew(client_for(handler), 2025, START, END)
    assert [item["id"] for item in result["items"]] == ["whats-new-v2#a"]


def test_a_list_that_ends_before_the_window_starts_is_an_error():
    # The unfiltered list always has older posts, so an empty page before the start of the window means
    # the answer was cut short (the source stops after 10,000 results) and the collection is incomplete.
    handler, seen = paged([[entry("a", "2025-11-20T17:00:00Z")]])
    with pytest.raises(CollectError, match="before 2025-11-01"):
        one_walk(handler, 2025, START, END)
    assert seen == [(100, 0), (100, 1)]


def test_posts_without_the_year_tag_are_collected_by_their_date():
    handler, _ = paged([
        [untagged("new-style", "2025-11-21T17:00:00Z", products=("amazon-dynamodb", "amazon-elasticache")),
         entry("a", "2025-11-20T17:00:00Z")],
        [entry("old", "2025-10-01T17:00:00Z")],
    ])
    result = collect_whatsnew(client_for(handler), 2025, START, END)
    assert [item["id"] for item in result["items"]] == ["whats-new-v2#new-style", "whats-new-v2#a"]
    first = result["items"][0]
    assert first["products"] == ["amazon-dynamodb", "amazon-elasticache"]  # the slug at the end of the tag's id
    assert first["categories"] == []  # the publish step then uses the category the title step chose


def test_the_list_is_walked_twice_with_different_page_sizes():
    handler, seen = paged([[entry("a", "2025-11-20T17:00:00Z")], [entry("old", "2025-10-01T17:00:00Z")]])
    collect_whatsnew(client_for(handler), 2025, START, END)
    sizes = [size for size, page in seen if page == 0]
    assert len(sizes) == 2 and len(set(sizes)) == 2


def test_a_post_one_walk_misses_is_found_by_the_other():
    # The source's order among posts of the same minute changes between requests, so a post can fall
    # between two pages of one walk. Here the walk with 100 per page never sees "b".
    def handler(request):
        query = dict(request.url.params)
        size, page = int(query["size"]), int(query["page"])
        first = [entry("a", "2025-11-20T08:00:00Z")] if size == 100 else [entry("a", "2025-11-20T08:00:00Z"), entry("b", "2025-11-20T08:00:00Z")]
        pages = [first, [entry("old", "2025-10-01T17:00:00Z")]]
        return httpx.Response(200, json={"items": pages[page] if page < len(pages) else []})

    result = collect_whatsnew(client_for(handler), 2025, START, END)
    assert sorted(item["id"] for item in result["items"]) == ["whats-new-v2#a", "whats-new-v2#b"]


def test_running_out_of_pages_is_an_error():
    def endless(request):
        return httpx.Response(200, json={"items": [entry("a", "2025-11-20T17:00:00Z")]})

    with pytest.raises(CollectError, match="after 3 pages"):
        collect_whatsnew(client_for(endless), 2025, START, END, max_pages=3)


def test_http_error_is_reported():
    with pytest.raises(CollectError, match="503 on page 0"):
        collect_whatsnew(client_for(lambda request: httpx.Response(503)), 2025, START, END)


def test_empty_first_page_is_an_error():
    handler, _ = paged([])
    with pytest.raises(CollectError, match="2025"):
        collect_whatsnew(client_for(handler), 2025, START, END)


def test_link_without_a_leading_slash_becomes_absolute():
    raw = entry("a", "2025-11-20T17:00:00Z")
    raw["item"]["additionalFields"]["headlineUrl"] = "about-aws/whats-new/2025/11/a"
    handler, _ = paged([[raw], [entry("old", "2025-10-01T17:00:00Z")]])
    result = collect_whatsnew(client_for(handler), 2025, START, END)
    assert result["items"][0]["url"] == "https://aws.amazon.com/about-aws/whats-new/2025/11/a"


def test_absolute_link_is_kept():
    raw = entry("a", "2025-11-20T17:00:00Z")
    raw["item"]["additionalFields"]["headlineUrl"] = "https://example.com/post"
    handler, _ = paged([[raw], [entry("old", "2025-10-01T17:00:00Z")]])
    result = collect_whatsnew(client_for(handler), 2025, START, END)
    assert result["items"][0]["url"] == "https://example.com/post"


def test_missing_link_is_an_error():
    raw = entry("a", "2025-11-20T17:00:00Z")
    raw["item"]["additionalFields"]["headlineUrl"] = "  "
    handler, _ = paged([[raw]])
    with pytest.raises(CollectError, match="whats-new-v2#a"):
        collect_whatsnew(client_for(handler), 2025, START, END)


def test_an_end_date_after_the_newest_post_still_returns_every_post_in_the_window():
    handler, seen = paged([
        [entry("b", "2025-12-02T17:00:00Z"), entry("a", "2025-06-20T17:00:00Z")],
        [entry("old", "2024-12-30T17:00:00Z")],
        [entry("never-read", "2024-01-01T17:00:00Z")],
    ])
    result = one_walk(handler, 2025, date(2025, 1, 1), date(2025, 12, 31), now=NOW)
    assert seen == [(100, 0), (100, 1)]
    assert (result["from"], result["to"]) == ("2025-01-01", "2025-12-31")
    assert [item["id"] for item in result["items"]] == ["whats-new-v2#b", "whats-new-v2#a"]
