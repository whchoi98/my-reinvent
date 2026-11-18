import pytest

from reinvent.normalize.youtube import (
    abstract_from_description,
    level_from_code,
    normalize_videos,
    session_type,
    split_title,
    topics_for,
)

P = "AWS re:Invent 2025 - "


@pytest.mark.parametrize(
    "raw, title, code",
    [
        (P + "AWS Graviton: The best price performance for your AWS workloads (CMP307)",
         "AWS Graviton: The best price performance for your AWS workloads", "CMP307"),
        ("AWS re:Invent 2025 -JPMorganChase & Amazon Advanced Solutions Lab drive quantum R&D on Braket-CMP327",
         "JPMorganChase & Amazon Advanced Solutions Lab drive quantum R&D on Braket", "CMP327"),
        ("AWS re:Invent }} - From idea to impact: Harness AI agents and tools in AWS Marketplace (AIM3318)",
         "From idea to impact: Harness AI agents and tools in AWS Marketplace", "AIM3318"),
        (P + "Build resilient apps on AWS (ARC301-R1)", "Build resilient apps on AWS", "ARC301-R1"),
        (P + "Keynote with CEO Matt Garman", "Keynote with CEO Matt Garman", None),
        (P + "Simplify Data Lake Access with IAM Identity Center and trusted identity...",
         "Simplify Data Lake Access with IAM Identity Center and trusted identity...", None),
        ("A talk without the usual prefix (SEC201)", "A talk without the usual prefix", "SEC201"),
    ],
)
def test_split_title(raw, title, code):
    assert split_title(raw) == (title, code)


@pytest.mark.parametrize(
    "description, expected",
    [
        ("Dive deep into Graviton.\nLearn about use cases.\n\nLearn more:\nMore AWS events: https://go.aws/x\n\nABOUT AWS:\nAmazon...",
         "Dive deep into Graviton. Learn about use cases."),
        ("One paragraph.\n\nLearn more about AWS events: https://go.aws/events\n", "One paragraph."),
        ("One paragraph.\n\nMore AWS events: https://go.aws/x", "One paragraph."),
        ("Only an abstract.", "Only an abstract."),
        ("", ""),
        ("Learn more about how Graviton cuts cost in this session.\nWe show demos.\n\nLearn more:\nlinks",
         "Learn more about how Graviton cuts cost in this session. We show demos."),
        ("Subscribe to updates in the console.\n\nSubscribe:\nMore AWS videos: http://x",
         "Subscribe to updates in the console."),
        ("One paragraph.\n\nLearn More:\nlinks", "One paragraph."),
    ],
)
def test_abstract_from_description(description, expected):
    assert abstract_from_description(description) == expected


@pytest.mark.parametrize(
    "raw_title, playlists, expected",
    [
        (P + "Keynote with CEO Matt Garman", ["AWS re:Invent 2025"], "Keynote"),
        (P + "Keynote Customer - Apple", ["AWS re:Invent 2025 - Keynote Customers"], "Keynote customer segment"),
        (P + "The future of compute (INV201)", ["AWS re:Invent 2025 - Innovation Talks"], "Innovation talk"),
        (P + "Fast builds (DEV201)", ["AWS re:Invent 2025 - Lightning Talks", "AWS re:Invent 2025"], "Lightning talk"),
        (P + "Live coding (DVT401)", ["AWS re:Invent 2025 - Code Talks"], "Code talk"),
        (P + "Partner story (AIM212-S)", ["AWS re:Invent 2025 - Partner Sessions"], "Partner session"),
        (P + "Graviton (CMP307)", ["AWS re:Invent 2025 - Compute", "AWS re:Invent 2025 - Latest Breakout Sessions"],
         "Breakout session"),
    ],
)
def test_session_type(raw_title, playlists, expected):
    assert session_type(raw_title, playlists) == expected


@pytest.mark.parametrize(
    "code, level",
    [("CMP307", 300), ("AIM3318", 300), ("DEV101", 100), ("STG501", 500), ("XYZ905", None), (None, None)],
)
def test_level_from_code(code, level):
    assert level_from_code(code) == level


def test_topics_come_from_topic_playlists_then_from_the_code_prefix():
    assert topics_for(["AWS re:Invent 2025 - Compute", "AWS re:Invent 2025"], "CMP307") == ["Compute"]
    assert topics_for(["AWS re:Invent 2025 - Serverless & Containers"], "CNS301") == ["Serverless", "Containers"]
    assert topics_for(["AWS re:Invent 2025 - Lightning Talks"], "SEC201") == ["Security & Identity"]
    assert topics_for(["AWS re:Invent 2025 - Lightning Talks"], "DEV201") == []
    assert topics_for(["AWS re:Invent 2025"], None) == []
    assert topics_for(
        ["AWS re:Invent 2025 - Analytics", "AWS re:Invent 2025 - Databases", "AWS re:Invent 2025 - Analytics"], "ANT301"
    ) == ["Analytics", "Databases"]


def video(video_id, title, *, playlists=("AWS re:Invent 2025",), published="2025-12-07T11:28:32Z"):
    return {
        "id": video_id,
        "url": f"https://www.youtube.com/watch?v={video_id}",
        "title": title,
        "description": "The abstract.\n\nLearn more:\nlinks",
        "publishedAt": published,
        "durationSec": 2649,
        "hasCaption": True,
        "viewCount": 10,
        "playlists": list(playlists),
    }


def test_normalize_videos_builds_sessions():
    raw = {"year": 2025, "videos": [
        video("vidCMP30700", P + "Graviton (CMP307)", playlists=("AWS re:Invent 2025 - Compute",)),
        video("-vidNOCODE0", P + "Keynote with CEO Matt Garman"),
    ]}
    result = normalize_videos(raw, 2025)
    assert result.year == 2025
    assert [s.key for s in result.sessions] == ["2025-CMP307", "2025-yt--vidNOCODE0"]

    session = result.sessions[0]
    assert session.code == "CMP307"
    assert session.title == {"en": "Graviton", "ko": None}
    assert session.abstract == {"en": "The abstract.", "ko": None}
    assert session.source_abstract == "youtube-description"
    assert session.type == "breakout-session"
    assert session.level == 300
    assert session.topics == ["compute"]
    assert session.times == [] and session.speakers == []
    assert (session.video.id, session.video.url, session.video.duration_sec, session.video.published_at) == (
        "vidCMP30700", "https://www.youtube.com/watch?v=vidCMP30700", 2649, "2025-12-07"
    )

    keynote = result.sessions[1]
    assert keynote.code is None and keynote.type == "keynote" and keynote.level is None and keynote.topics == []
    assert result.labels["type"] == {"breakout-session": "Breakout session", "keynote": "Keynote"}
    assert result.labels["topic"] == {"compute": "Compute"}


def test_a_repeated_code_keeps_the_first_video_under_the_code():
    raw = {"year": 2025, "videos": [
        video("vidLATER000", P + "Graviton again (CMP307)", published="2025-12-09T10:00:00Z"),
        video("vidFIRST000", P + "Graviton (CMP307)", published="2025-12-07T10:00:00Z"),
    ]}
    by_key = {s.key: s.video.id for s in normalize_videos(raw, 2025).sessions}
    assert by_key == {"2025-CMP307": "vidFIRST000", "2025-yt-vidLATER000": "vidLATER000"}
