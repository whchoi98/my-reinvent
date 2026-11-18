# my-reinvent 1단계 구현 계획: 수집과 정규화

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** YouTube 영상 메타데이터, 2026 세션 카탈로그, What's New를 받아 `data/raw/`에 저장하고, PC에서 받은 자막을 가져오며, 화면이 읽을 목록 JSON과 세션 상세 JSON을 `data/public/`에 만든다.

**Architecture:** Python 패키지 `reinvent` 하나에 수집기(`collectors`), 자막 가져오기(`captions`), 정규화(`normalize`)를 둔다. 모든 입출력은 버킷 구조를 그대로 본뜬 로컬 폴더 `data/`에 `LocalStore`로 쓴다. 수집기는 `httpx.Client`를 인자로 받아 테스트에서는 가짜 전송 계층으로 바꾼다. 1단계에서는 모델을 부르지 않는다.

**Tech Stack:** Python 3.12, uv, httpx, pytest

**Spec:** `docs/superpowers/specs/2026-11-18-my-reinvent-design.md`

## Global Constraints

- Python은 3.12 이상. 실행 의존성은 `httpx` 하나, 개발 의존성은 `pytest` 하나다. 다른 패키지를 더하지 않는다.
- 데이터는 `data/` 아래 `raw/`, `work/`, `public/` 세 경로에만 쓴다. `data/`는 git이 추적하지 않는다.
- 세션 키는 `<연도>-<세션 코드>`다. 제목에 코드가 없는 영상은 `<연도>-yt-<videoId>`다. 카탈로그의 반복 세션(`ANT319-R`, `ANT319-R1`)은 기본 코드 하나로 묶는다.
- 태그 값은 언어와 무관한 식별자(slug)이고 표시 이름은 `facets`에 언어별로 둔다.
- YouTube 키와 카탈로그 접근 값은 저장소에 넣지 않는다. 환경 변수나 `~/.config/my-reinvent/`의 파일에서 읽는다. 코드, 테스트, 문서, 로그에 값을 적지 않는다.
- 계정 ID, ARN, 배포 주소 같은 환경 식별자를 저장소에 넣지 않는다.
- 카탈로그는 하루 한 번만 받고, 페이지 사이에 0.4초 쉰다.
- 코드와 주석, 커밋 메시지는 영어로 쓴다. 사용자용 문서(README, 운영 문서)는 한국어로 쓴다.
- 커밋 메시지는 `feat:`, `test:`, `docs:`, `chore:` 접두어의 한 줄 제목이고, 마지막 줄에 `Claude-Session: <session-url>`를 붙인다. 푸시하지 않는다.
- 과업마다 테스트를 먼저 쓰고 실패를 확인한 뒤 구현한다.

## 현재 상태

- 커밋 `46b6d10`: 설계 문서. 커밋 `d60ee64`: PC용 자막 수집 도구(`tools/pc-captions/`)와 `.gitignore`.
- `~/.config/my-reinvent/youtube_api_key`와 `~/.config/my-reinvent/catalog.json`(2026 접근 값)이 이 서버에 있다.
- 이 서버에서는 YouTube가 자막 요청을 막는다. 자막은 사용자가 PC에서 받아 `data/inbox/`에 올린다.

## 파일 구조

| 파일 | 책임 |
|---|---|
| `pyproject.toml`, `.python-version` | 패키지 정의와 Python 판 |
| `src/reinvent/errors.py` | 이 패키지가 의도해서 내는 오류 |
| `src/reinvent/store.py` | `LocalStore`: 키로 JSON과 바이트를 읽고 쓴다 |
| `src/reinvent/config.py` | 행사 날짜, 채널 ID, 키와 접근 값 조회 |
| `src/reinvent/slug.py` | 태그 값을 식별자로 바꾼다 |
| `src/reinvent/text.py` | 마크업 제거, 앞 문장 뽑기 |
| `src/reinvent/collectors/youtube.py` | YouTube Data API에서 영상 목록과 메타데이터 |
| `src/reinvent/collectors/catalog.py` | 세션 카탈로그 전체 |
| `src/reinvent/collectors/whatsnew.py` | 기간 안의 What's New |
| `src/reinvent/captions.py` | PC에서 받은 자막 묶음 가져오기 |
| `src/reinvent/normalize/model.py` | `Session` 등 정규화 모델 |
| `src/reinvent/normalize/catalog.py` | 카탈로그 원본을 `Session` 목록으로 |
| `src/reinvent/normalize/youtube.py` | 영상 원본을 `Session` 목록으로 |
| `src/reinvent/normalize/labels.py` | 한국어 표시 이름 |
| `src/reinvent/normalize/publish.py` | 목록 JSON과 세션 상세 JSON 쓰기 |
| `src/reinvent/normalize/whatsnew.py` | What's New 공개 JSON 쓰기 |
| `src/reinvent/cli.py`, `src/reinvent/__main__.py` | 명령줄 진입점 |
| `tools/discover-catalog-ids.mjs` | 카탈로그 접근 값 다시 찾기 |
| `docs/runbooks/catalog-access-values.md` | 접근 값이 바뀌었을 때의 절차 |
| `README.md` | 저장소 안내 |

---

### Task 1: 프로젝트 뼈대, 저장소, 설정, 슬러그

**Files:**
- Create: `pyproject.toml`, `.python-version`, `src/reinvent/__init__.py`, `src/reinvent/errors.py`, `src/reinvent/store.py`, `src/reinvent/config.py`, `src/reinvent/slug.py`
- Test: `tests/test_store.py`, `tests/test_config.py`, `tests/test_slug.py`

**Interfaces:**
- Consumes: 없음
- Produces:
  - `reinvent.errors.ReinventError`, `ConfigError(ReinventError)`, `CollectError(ReinventError)`
  - `reinvent.store.LocalStore(root)`: `path(key) -> Path`, `exists(key) -> bool`, `read_bytes(key) -> bytes`, `write_bytes(key, data) -> None`, `read_json(key) -> Any`, `write_json(key, obj) -> None`, `list(prefix) -> list[str]`
  - `reinvent.config`: `YOUTUBE_CHANNEL_ID: str`, `Event(year, start, end, whatsnew_from)`, `event(year) -> Event`, `config_dir() -> Path`, `youtube_api_key() -> str`, `catalog_ids(year) -> tuple[str, str]`
  - `reinvent.slug.slugify(value: str) -> str`

- [ ] **Step 1: 패키지 정의 파일을 쓴다**

`pyproject.toml`:

```toml
[project]
name = "reinvent"
version = "0.1.0"
description = "Collectors and content pipeline for the re:Invent session hub"
requires-python = ">=3.12"
dependencies = ["httpx>=0.27,<1"]

[project.scripts]
reinvent = "reinvent.cli:main"

[dependency-groups]
dev = ["pytest>=8"]

[build-system]
requires = ["hatchling"]
build-backend = "hatchling.build"

[tool.hatch.build.targets.wheel]
packages = ["src/reinvent"]

[tool.pytest.ini_options]
testpaths = ["tests"]
```

`.python-version`:

```
3.12
```

`src/reinvent/__init__.py`:

```python
"""Collectors and content pipeline for the re:Invent session hub."""
```

`src/reinvent/errors.py`:

```python
class ReinventError(Exception):
    """Base class for errors this package raises on purpose."""


class ConfigError(ReinventError):
    """A required setting or secret is missing."""


class CollectError(ReinventError):
    """An upstream source answered in a way the collector cannot use."""
```

- [ ] **Step 2: 환경을 만든다**

Run: `uv sync`
Expected: `.venv`가 생기고 `httpx`, `pytest`가 설치된다. `uv.lock`이 생긴다.

- [ ] **Step 3: 실패하는 테스트를 쓴다**

`tests/test_store.py`:

```python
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
```

`tests/test_config.py`:

```python
import json

import pytest

from reinvent import config
from reinvent.errors import ConfigError


@pytest.fixture(autouse=True)
def isolated(monkeypatch, tmp_path):
    monkeypatch.setenv("REINVENT_CONFIG_DIR", str(tmp_path))
    for name in ("YOUTUBE_API_KEY", "CATALOG_API_PROFILE_ID", "CATALOG_WIDGET_ID"):
        monkeypatch.delenv(name, raising=False)
    return tmp_path


def test_event_dates():
    assert config.event(2026).start.isoformat() == "2026-11-30"
    assert config.event(2026).end.isoformat() == "2026-12-04"
    assert config.event(2025).start.isoformat() == "2025-12-01"
    assert config.event(2025).whatsnew_from.isoformat() == "2025-11-01"
    with pytest.raises(ConfigError):
        config.event(2024)


def test_youtube_key_prefers_environment(isolated, monkeypatch):
    (isolated / "youtube_api_key").write_text("from-file\n")
    assert config.youtube_api_key() == "from-file"
    monkeypatch.setenv("YOUTUBE_API_KEY", "from-env")
    assert config.youtube_api_key() == "from-env"


def test_youtube_key_missing_names_the_file(isolated):
    with pytest.raises(ConfigError, match="youtube_api_key"):
        config.youtube_api_key()


def test_catalog_ids_from_file_and_environment(isolated, monkeypatch):
    (isolated / "catalog.json").write_text(
        json.dumps({"2026": {"api_profile_id": "P", "widget_id": "W"}})
    )
    assert config.catalog_ids(2026) == ("P", "W")
    with pytest.raises(ConfigError):
        config.catalog_ids(2025)
    monkeypatch.setenv("CATALOG_API_PROFILE_ID", "EP")
    monkeypatch.setenv("CATALOG_WIDGET_ID", "EW")
    assert config.catalog_ids(2025) == ("EP", "EW")
```

`tests/test_slug.py`:

```python
import pytest

from reinvent.slug import slugify


@pytest.mark.parametrize(
    "value, expected",
    [
        ("Security & Identity", "security-identity"),
        ("Wynn/Encore", "wynn-encore"),
        ("Builders' session", "builders-session"),
        ("Builders’ session", "builders-session"),
        ("Amazon Elastic Compute Cloud (Amazon EC2)", "amazon-elastic-compute-cloud-amazon-ec2"),
        ("Entrepreneur (Founder/Co-Founder)", "entrepreneur-founder-co-founder"),
        ("Microsoft & .NET", "microsoft-net"),
        ("  Chalk talk ", "chalk-talk"),
    ],
)
def test_slugify(value, expected):
    assert slugify(value) == expected
```

- [ ] **Step 4: 테스트가 실패하는지 확인한다**

Run: `uv run pytest -q`
Expected: FAIL. `ModuleNotFoundError: No module named 'reinvent.store'` 같은 수집 오류가 난다.

- [ ] **Step 5: 구현한다**

`src/reinvent/store.py`:

```python
from __future__ import annotations

import json
import os
import tempfile
from pathlib import Path
from typing import Any


class LocalStore:
    """Files under one root directory, addressed by bucket-style keys.

    A key looks like "raw/youtube/2025/videos.json". The layout mirrors the
    bucket, so a later stage can sync the directory as it is.
    """

    def __init__(self, root: Path | str) -> None:
        self.root = Path(root)

    def path(self, key: str) -> Path:
        candidate = Path(key)
        if not key or candidate.is_absolute() or ".." in candidate.parts:
            raise ValueError(f"invalid key: {key!r}")
        return self.root / candidate

    def exists(self, key: str) -> bool:
        return self.path(key).is_file()

    def read_bytes(self, key: str) -> bytes:
        return self.path(key).read_bytes()

    def write_bytes(self, key: str, data: bytes) -> None:
        target = self.path(key)
        target.parent.mkdir(parents=True, exist_ok=True)
        handle, temporary = tempfile.mkstemp(dir=target.parent, prefix=".tmp-")
        try:
            with os.fdopen(handle, "wb") as stream:
                stream.write(data)
            os.replace(temporary, target)
        except BaseException:
            Path(temporary).unlink(missing_ok=True)
            raise

    def read_json(self, key: str) -> Any:
        return json.loads(self.read_bytes(key).decode("utf-8"))

    def write_json(self, key: str, obj: Any) -> None:
        text = json.dumps(obj, ensure_ascii=False, separators=(",", ":"))
        self.write_bytes(key, text.encode("utf-8"))

    def list(self, prefix: str) -> list[str]:
        base = self.path(prefix)
        if not base.is_dir():
            return []
        return sorted(
            found.relative_to(self.root).as_posix()
            for found in base.rglob("*")
            if found.is_file() and not found.name.startswith(".tmp-")
        )
```

`src/reinvent/config.py`:

```python
from __future__ import annotations

import json
import os
from dataclasses import dataclass
from datetime import date
from pathlib import Path

from reinvent.errors import ConfigError

YOUTUBE_CHANNEL_ID = "UCdoadna9HFHsxXWhafhNvKw"  # AWS Events


@dataclass(frozen=True)
class Event:
    year: int
    start: date  # first day of the event
    end: date  # last day of the event
    whatsnew_from: date  # first day of the What's New window


EVENTS: dict[int, Event] = {
    2025: Event(2025, date(2025, 12, 1), date(2025, 12, 5), date(2025, 11, 1)),
    2026: Event(2026, date(2026, 11, 30), date(2026, 12, 4), date(2026, 11, 1)),
}


def event(year: int) -> Event:
    try:
        return EVENTS[year]
    except KeyError:
        raise ConfigError(f"no event is defined for {year}") from None


def config_dir() -> Path:
    return Path(os.environ.get("REINVENT_CONFIG_DIR", "~/.config/my-reinvent")).expanduser()


def youtube_api_key() -> str:
    value = os.environ.get("YOUTUBE_API_KEY", "").strip()
    if value:
        return value
    path = config_dir() / "youtube_api_key"
    if path.is_file():
        value = path.read_text(encoding="utf-8").strip()
        if value:
            return value
    raise ConfigError(f"YouTube API key not found: set YOUTUBE_API_KEY or write the key to {path}")


def catalog_ids(year: int) -> tuple[str, str]:
    """Return (api profile id, widget id) the public catalog page sends with its query."""
    profile = os.environ.get("CATALOG_API_PROFILE_ID", "").strip()
    widget = os.environ.get("CATALOG_WIDGET_ID", "").strip()
    if profile and widget:
        return profile, widget
    path = config_dir() / "catalog.json"
    if path.is_file():
        entry = json.loads(path.read_text(encoding="utf-8")).get(str(year)) or {}
        profile, widget = entry.get("api_profile_id", ""), entry.get("widget_id", "")
        if profile and widget:
            return profile, widget
    raise ConfigError(
        f"catalog access values for {year} not found: set CATALOG_API_PROFILE_ID and "
        f"CATALOG_WIDGET_ID or add them to {path}"
    )
```

`src/reinvent/slug.py`:

```python
from __future__ import annotations

import re
import unicodedata


def slugify(value: str) -> str:
    """Turn a display name into a language-neutral identifier.

    "Security & Identity" -> "security-identity", "Wynn/Encore" -> "wynn-encore".
    """
    ascii_text = unicodedata.normalize("NFKD", value).encode("ascii", "ignore").decode("ascii")
    lowered = ascii_text.lower().replace("'", "")
    return re.sub(r"[^a-z0-9]+", "-", lowered).strip("-")
```

- [ ] **Step 6: 테스트가 통과하는지 확인한다**

Run: `uv run pytest -q`
Expected: PASS. `19 passed`.

- [ ] **Step 7: 커밋한다**

```bash
git add pyproject.toml .python-version uv.lock src/reinvent tests
git commit -m "feat: add the package skeleton with the local store, settings and slugs" \
  -m "Claude-Session: <session-url>"
```

---

### Task 2: YouTube 메타데이터 수집기

**Files:**
- Create: `src/reinvent/collectors/__init__.py`, `src/reinvent/collectors/youtube.py`
- Test: `tests/test_collect_youtube.py`

**Interfaces:**
- Consumes: `reinvent.errors.CollectError`
- Produces:
  - `parse_duration(iso: str) -> int`
  - `is_event_playlist(title: str, year: int) -> bool`
  - `collect_videos(client: httpx.Client, api_key: str, channel_id: str, year: int, *, now: datetime | None = None) -> dict`
  - 반환 형태: `{"year", "channelId", "fetchedAt", "playlists": [{"id", "title"}], "videos": [{"id", "url", "title", "description", "publishedAt", "durationSec", "hasCaption", "viewCount", "playlists": [재생목록 제목]}]}`

배경: 채널의 재생목록 가운데 제목에 연도와 "re:Invent"가 함께 든 것을 고른다. 2025는 34개이고 영상은 중복을 빼면 1,027개다. 재생목록 항목에는 있지만 영상 조회에서 빠지는 비공개 영상은 버린다.

- [ ] **Step 1: 실패하는 테스트를 쓴다**

`tests/test_collect_youtube.py`:

```python
from datetime import datetime, timezone

import httpx
import pytest

from reinvent.collectors.youtube import collect_videos, is_event_playlist, parse_duration
from reinvent.errors import CollectError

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


def api(request: httpx.Request) -> httpx.Response:
    query = dict(request.url.params)
    assert query["key"] == "KEY"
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

    with pytest.raises(CollectError, match="no re:Invent 2025 playlist"):
        collect_videos(client_for(empty), "KEY", "CHANNEL", 2025)
```

- [ ] **Step 2: 테스트가 실패하는지 확인한다**

Run: `uv run pytest tests/test_collect_youtube.py -q`
Expected: FAIL. `ModuleNotFoundError: No module named 'reinvent.collectors'`.

- [ ] **Step 3: 구현한다**

`src/reinvent/collectors/__init__.py`:

```python
"""Collectors fetch upstream data and return it close to how it arrived."""
```

`src/reinvent/collectors/youtube.py`:

```python
from __future__ import annotations

import re
from collections.abc import Iterator
from datetime import datetime, timezone
from typing import Any

import httpx

from reinvent.errors import CollectError

API = "https://www.googleapis.com/youtube/v3/"
_DURATION = re.compile(r"^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$")
_EVENT_NAME = re.compile(r"re:?\s?invent", re.IGNORECASE)


def parse_duration(iso: str) -> int:
    """Seconds in an ISO 8601 duration such as "PT44M9S"."""
    match = _DURATION.match(iso or "")
    if not match:
        raise CollectError(f"unexpected duration: {iso!r}")
    days, hours, minutes, seconds = (int(group or 0) for group in match.groups())
    return days * 86400 + hours * 3600 + minutes * 60 + seconds


def is_event_playlist(title: str, year: int) -> bool:
    return str(year) in title and _EVENT_NAME.search(title) is not None


def _get(client: httpx.Client, api_key: str, resource: str, **params: Any) -> dict:
    response = client.get(API + resource, params={**params, "key": api_key})
    if response.status_code != 200:
        try:
            message = response.json()["error"]["message"]
        except Exception:
            message = response.text[:200]
        raise CollectError(f"YouTube API {resource} answered {response.status_code}: {message}")
    return response.json()


def _pages(client: httpx.Client, api_key: str, resource: str, **params: Any) -> Iterator[dict]:
    token: str | None = None
    while True:
        extra = {"pageToken": token} if token else {}
        page = _get(client, api_key, resource, **params, **extra)
        yield from page.get("items", [])
        token = page.get("nextPageToken")
        if not token:
            return


def collect_videos(
    client: httpx.Client,
    api_key: str,
    channel_id: str,
    year: int,
    *,
    now: datetime | None = None,
) -> dict:
    """Every video in the channel's re:Invent playlists for one year, with its metadata."""
    playlists = [
        {"id": playlist["id"], "title": playlist["snippet"]["title"]}
        for playlist in _pages(client, api_key, "playlists", part="snippet", channelId=channel_id, maxResults=50)
        if is_event_playlist(playlist["snippet"]["title"], year)
    ]
    if not playlists:
        raise CollectError(f"no re:Invent {year} playlist found on channel {channel_id}")

    membership: dict[str, list[str]] = {}
    for playlist in playlists:
        for item in _pages(
            client, api_key, "playlistItems", part="contentDetails", playlistId=playlist["id"], maxResults=50
        ):
            titles = membership.setdefault(item["contentDetails"]["videoId"], [])
            if playlist["title"] not in titles:
                titles.append(playlist["title"])

    video_ids = list(membership)
    videos: list[dict] = []
    for start in range(0, len(video_ids), 50):
        chunk = video_ids[start : start + 50]
        page = _get(
            client, api_key, "videos", part="snippet,contentDetails,statistics", id=",".join(chunk), maxResults=50
        )
        for item in page.get("items", []):
            snippet = item["snippet"]
            videos.append({
                "id": item["id"],
                "url": f"https://www.youtube.com/watch?v={item['id']}",
                "title": snippet["title"],
                "description": snippet.get("description", ""),
                "publishedAt": snippet["publishedAt"],
                "durationSec": parse_duration(item["contentDetails"]["duration"]),
                "hasCaption": item["contentDetails"].get("caption") == "true",
                "viewCount": int(item.get("statistics", {}).get("viewCount", 0)),
                "playlists": membership[item["id"]],
            })

    return {
        "year": year,
        "channelId": channel_id,
        "fetchedAt": (now or datetime.now(timezone.utc)).isoformat(timespec="seconds"),
        "playlists": playlists,
        "videos": videos,
    }
```

- [ ] **Step 4: 테스트가 통과하는지 확인한다**

Run: `uv run pytest tests/test_collect_youtube.py -q`
Expected: PASS. `13 passed`.

- [ ] **Step 5: 커밋한다**

```bash
git add src/reinvent/collectors tests/test_collect_youtube.py
git commit -m "feat: collect re:Invent video metadata from the YouTube Data API" \
  -m "Claude-Session: <session-url>"
```

---

### Task 3: 세션 카탈로그 수집기

**Files:**
- Create: `src/reinvent/collectors/catalog.py`, `tools/discover-catalog-ids.mjs`, `docs/runbooks/catalog-access-values.md`
- Test: `tests/test_collect_catalog.py`

**Interfaces:**
- Consumes: `reinvent.errors.CollectError`
- Produces:
  - `collect_sessions(client: httpx.Client, api_profile_id: str, widget_id: str, *, pause: float = 0.4, sleep: Callable[[float], None] = time.sleep) -> dict`
  - 반환 형태: `{"total": int, "items": [카탈로그 원본 항목]}`

배경: 2026-11-18에 확인한 동작이다. `POST https://catalog.awsevents.com/api/sessions`에 폼 본문 `type=session&browserTimezone=...&catalogDisplay=list&from=<오프셋>`을 보내면 50개씩 온다. 첫 응답은 `sectionList[0]` 안에 `items`와 `total`이 있고, 둘째 응답부터는 최상위에 `items`와 `total`이 있다. 헤더 `rfapiprofileid`, `rfwidgetid`가 필요하다. 전체는 2,605개였다. 항목의 `times[].startTime`은 `browserTimezone` 값과 무관하게 행사장 현지 시각이다.

- [ ] **Step 1: 실패하는 테스트를 쓴다**

`tests/test_collect_catalog.py`:

```python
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
```

- [ ] **Step 2: 테스트가 실패하는지 확인한다**

Run: `uv run pytest tests/test_collect_catalog.py -q`
Expected: FAIL. `ModuleNotFoundError: No module named 'reinvent.collectors.catalog'`.

- [ ] **Step 3: 구현한다**

`src/reinvent/collectors/catalog.py`:

```python
from __future__ import annotations

import time
from collections.abc import Callable

import httpx

from reinvent.errors import CollectError

URL = "https://catalog.awsevents.com/api/sessions"
PAGE_ORIGIN = "https://registration.awsevents.com"


def _items(payload: dict) -> tuple[list[dict], int | None]:
    """Return (items, total). The first page nests them in sectionList[0]; later pages are flat."""
    if payload.get("sectionList"):
        section = payload["sectionList"][0]
        return section.get("items") or [], section.get("total")
    if "items" in payload:
        return payload.get("items") or [], payload.get("total")
    raise CollectError(f"catalog answer has no items: keys={sorted(payload)[:8]}")


def collect_sessions(
    client: httpx.Client,
    api_profile_id: str,
    widget_id: str,
    *,
    pause: float = 0.4,
    sleep: Callable[[float], None] = time.sleep,
) -> dict:
    """Every session the public catalog lists, as the catalog returns them."""
    headers = {
        "rfapiprofileid": api_profile_id,
        "rfwidgetid": widget_id,
        "origin": PAGE_ORIGIN,
        "referer": PAGE_ORIGIN + "/",
        "user-agent": "Mozilla/5.0",
    }
    collected: list[dict] = []
    total: int | None = None
    while total is None or len(collected) < total:
        offset = len(collected)
        response = client.post(URL, headers=headers, data={
            "type": "session",
            "browserTimezone": "America/Los_Angeles",
            "catalogDisplay": "list",
            "from": str(offset),
        })
        if response.status_code != 200:
            raise CollectError(f"catalog answered {response.status_code} at offset {offset}")
        items, page_total = _items(response.json())
        if total is None:
            if not isinstance(page_total, int):
                raise CollectError("catalog answer has no total")
            total = page_total
        if not items:
            break
        collected.extend(items)
        if len(collected) < total:
            sleep(pause)
    if len(collected) != total:
        raise CollectError(f"catalog returned {len(collected)} of {total} sessions")
    if len({item.get("code") for item in collected}) != len(collected):
        raise CollectError("catalog returned duplicate session codes")
    return {"total": total, "items": collected}
```

- [ ] **Step 4: 테스트가 통과하는지 확인한다**

Run: `uv run pytest tests/test_collect_catalog.py -q`
Expected: PASS. `5 passed`.

- [ ] **Step 5: 접근 값을 다시 찾는 도구와 절차 문서를 쓴다**

`tools/discover-catalog-ids.mjs`:

```javascript
// Finds the two access values the public re:Invent catalog page sends with its
// session query and stores them in ~/.config/my-reinvent/catalog.json.
// The values are never printed.
//
// Usage:
//   npm install --no-save playwright
//   npx playwright install chromium-headless-shell
//   node tools/discover-catalog-ids.mjs 2026
import { chromium } from 'playwright';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const year = process.argv[2];
if (!/^\d{4}$/.test(year ?? '')) {
  console.error('usage: node tools/discover-catalog-ids.mjs <year>');
  process.exit(2);
}

const pageUrl = `https://registration.awsevents.com/flow/awsevents/reinvent${year}/eventcatalog/page/eventcatalog`;
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage();
let found = null;
page.on('request', (request) => {
  if (request.url() !== 'https://catalog.awsevents.com/api/sessions') return;
  const headers = request.headers();
  if (headers.rfapiprofileid && headers.rfwidgetid) {
    found = { api_profile_id: headers.rfapiprofileid, widget_id: headers.rfwidgetid };
  }
});
await page.goto(pageUrl, { waitUntil: 'domcontentloaded', timeout: 90000 });
for (let waited = 0; waited < 30000 && !found; waited += 500) {
  await page.waitForTimeout(500);
}
await browser.close();

if (!found) {
  console.error('the page did not call the session query within 30 seconds');
  process.exit(1);
}

const dir = process.env.REINVENT_CONFIG_DIR || path.join(os.homedir(), '.config', 'my-reinvent');
fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
const file = path.join(dir, 'catalog.json');
const current = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
current[year] = found;
fs.writeFileSync(file, JSON.stringify(current), { mode: 0o600 });
console.log(`stored the access values for ${year} in ${file}`);
```

`docs/runbooks/catalog-access-values.md`:

```markdown
# 카탈로그 접근 값이 바뀌었을 때

## 증상

`reinvent collect-catalog`가 `catalog answered 401` 또는 `403`으로 끝난다.

## 원인

공개 카탈로그 페이지는 세션을 조회할 때 헤더 두 개(`rfapiprofileid`, `rfwidgetid`)를 보낸다. 수집기는 이 값을 `~/.config/my-reinvent/catalog.json`이나 환경 변수 `CATALOG_API_PROFILE_ID`, `CATALOG_WIDGET_ID`에서 읽는다. 행사 사이트가 값을 바꾸면 수집이 거절된다.

## 조치

1. 헤드리스 브라우저를 준비한다.

   ```bash
   npm install --no-save playwright
   npx playwright install chromium-headless-shell
   ```

2. 값을 다시 찾아 저장한다. 값은 화면에 출력하지 않는다.

   ```bash
   node tools/discover-catalog-ids.mjs 2026
   ```

3. 수집을 다시 실행한다.

   ```bash
   uv run reinvent collect-catalog --year 2026
   ```

## 주의

- 값을 저장소, 문서, 로그에 적지 않는다.
- 카탈로그는 하루 한 번만 받는다. 이 도구는 페이지를 한 번만 연다.
```

- [ ] **Step 6: 도구의 문법을 확인한다**

Run: `node --check tools/discover-catalog-ids.mjs`
Expected: 출력 없이 끝난다. 접근 값은 이미 `~/.config/my-reinvent/catalog.json`에 있으므로 도구를 실제로 실행하지 않는다.

- [ ] **Step 7: 커밋한다**

```bash
git add src/reinvent/collectors/catalog.py tests/test_collect_catalog.py tools/discover-catalog-ids.mjs docs/runbooks/catalog-access-values.md
git commit -m "feat: collect the session catalog and document how to refresh its access values" \
  -m "Claude-Session: <session-url>"
```

---

### Task 4: What's New 수집기

**Files:**
- Create: `src/reinvent/collectors/whatsnew.py`
- Test: `tests/test_collect_whatsnew.py`

**Interfaces:**
- Consumes: `reinvent.errors.CollectError`
- Produces:
  - `pacific_date(post_datetime: str) -> date`
  - `collect_whatsnew(client: httpx.Client, year: int, start: date, end: date, *, page_size: int = 100, max_pages: int = 60, now: datetime | None = None) -> dict`
  - 반환 형태: `{"year", "from", "to", "fetchedAt", "items": [{"id", "date", "postedAt", "title", "url", "bodyHtml", "products": [str], "categories": [str]}]}`. `items`는 `postedAt` 내림차순이다.

배경: 2026-11-18에 확인한 동작이다. `GET https://aws.amazon.com/api/dirs/items/search`에 `item.directoryId=whats-new-v2`, `tags.id=whats-new-v2#year#<연도>`, `sort_by=item.additionalFields.postDateTime`, `sort_order=desc`, `size=100`, `page=<n>`을 주면 게시일 역순으로 온다. 항목의 날짜는 `item.additionalFields.postDateTime`(UTC)이고, 태그의 `tagNamespaceId`가 `whats-new-v2#general-products`이면 제품, `whats-new-v2#marketing-marchitecture`이면 카테고리다. 태그 이름 끝에 공백이 붙은 경우가 있다. 연도 태그가 2025인데 날짜가 2026인 항목이 맨 앞에 섞여 있으므로 기간 밖 항목은 건너뛰기만 하고, 한 페이지의 가장 최근 날짜가 기간 시작보다 이르면 멈춘다. 기간은 행사 현지 날짜(미국 태평양 시간)로 판정한다. 2025 기간(11월 1일~12월 5일)에는 466건이 있었다.

- [ ] **Step 1: 실패하는 테스트를 쓴다**

`tests/test_collect_whatsnew.py`:

```python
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


def paged(pages):
    seen = []

    def handler(request):
        query = dict(request.url.params)
        assert query["item.directoryId"] == "whats-new-v2"
        assert query["tags.id"] == "whats-new-v2#year#2025"
        assert query["sort_order"] == "desc"
        page = int(query["page"])
        seen.append(page)
        return httpx.Response(200, json={"items": pages[page] if page < len(pages) else []})

    return handler, seen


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
    result = collect_whatsnew(client_for(handler), 2025, START, END, now=NOW)
    assert seen == [0, 1, 2]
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


def test_an_empty_page_ends_the_collection():
    handler, seen = paged([[entry("a", "2025-11-20T17:00:00Z")]])
    result = collect_whatsnew(client_for(handler), 2025, START, END)
    assert seen == [0, 1]
    assert len(result["items"]) == 1


def test_running_out_of_pages_is_an_error():
    def endless(request):
        return httpx.Response(200, json={"items": [entry("a", "2025-11-20T17:00:00Z")]})

    with pytest.raises(CollectError, match="after 3 pages"):
        collect_whatsnew(client_for(endless), 2025, START, END, max_pages=3)


def test_http_error_is_reported():
    with pytest.raises(CollectError, match="503 on page 0"):
        collect_whatsnew(client_for(lambda request: httpx.Response(503)), 2025, START, END)
```

- [ ] **Step 2: 테스트가 실패하는지 확인한다**

Run: `uv run pytest tests/test_collect_whatsnew.py -q`
Expected: FAIL. `ModuleNotFoundError: No module named 'reinvent.collectors.whatsnew'`.

- [ ] **Step 3: 구현한다**

`src/reinvent/collectors/whatsnew.py`:

```python
from __future__ import annotations

from datetime import date, datetime, timezone
from zoneinfo import ZoneInfo

import httpx

from reinvent.errors import CollectError

API = "https://aws.amazon.com/api/dirs/items/search"
SITE = "https://aws.amazon.com"
PACIFIC = ZoneInfo("America/Los_Angeles")
_PRODUCTS = "whats-new-v2#general-products"
_CATEGORIES = "whats-new-v2#marketing-marchitecture"


def pacific_date(post_datetime: str) -> date:
    """The calendar day of a post in the event's time zone."""
    moment = datetime.fromisoformat(post_datetime.replace("Z", "+00:00"))
    return moment.astimezone(PACIFIC).date()


def _tag_names(tags: list[dict], namespace: str) -> list[str]:
    names: list[str] = []
    for tag in tags:
        name = (tag.get("name") or "").strip()
        if tag.get("tagNamespaceId") == namespace and name and name not in names:
            names.append(name)
    return names


def collect_whatsnew(
    client: httpx.Client,
    year: int,
    start: date,
    end: date,
    *,
    page_size: int = 100,
    max_pages: int = 60,
    now: datetime | None = None,
) -> dict:
    """What's New posts tagged with the year whose Pacific date falls in [start, end]."""
    found: dict[str, dict] = {}
    for page in range(max_pages):
        response = client.get(
            API,
            params={
                "item.directoryId": "whats-new-v2",
                "sort_by": "item.additionalFields.postDateTime",
                "sort_order": "desc",
                "size": page_size,
                "item.locale": "en_US",
                "page": page,
                "tags.id": f"whats-new-v2#year#{year}",
            },
            headers={"user-agent": "Mozilla/5.0"},
        )
        if response.status_code != 200:
            raise CollectError(f"What's New answered {response.status_code} on page {page}")
        entries = response.json().get("items")
        if entries is None:
            raise CollectError("What's New answer has no items")
        if not entries:
            break
        newest: date | None = None
        for entry in entries:
            item = entry["item"]
            fields = item["additionalFields"]
            posted = pacific_date(fields["postDateTime"])
            if newest is None or posted > newest:
                newest = posted
            if not (start <= posted <= end):
                continue
            link = fields.get("headlineUrl") or ""
            tags = entry.get("tags") or []
            found[item["id"]] = {
                "id": item["id"],
                "date": posted.isoformat(),
                "postedAt": fields["postDateTime"],
                "title": fields["headline"].strip(),
                "url": SITE + link if link.startswith("/") else link,
                "bodyHtml": fields.get("postBody", ""),
                "products": _tag_names(tags, _PRODUCTS),
                "categories": _tag_names(tags, _CATEGORIES),
            }
        if newest is not None and newest < start:
            break
    else:
        raise CollectError(f"What's New window not exhausted after {max_pages} pages")

    items = sorted(found.values(), key=lambda item: (item["postedAt"], item["id"]), reverse=True)
    return {
        "year": year,
        "from": start.isoformat(),
        "to": end.isoformat(),
        "fetchedAt": (now or datetime.now(timezone.utc)).isoformat(timespec="seconds"),
        "items": items,
    }
```

- [ ] **Step 4: 테스트가 통과하는지 확인한다**

Run: `uv run pytest tests/test_collect_whatsnew.py -q`
Expected: PASS. `9 passed`.

- [ ] **Step 5: 커밋한다**

```bash
git add src/reinvent/collectors/whatsnew.py tests/test_collect_whatsnew.py
git commit -m "feat: collect What's New posts inside the event window" \
  -m "Claude-Session: <session-url>"
```

---

### Task 5: 자막 가져오기와 PC 수집 스크립트 검사

**Files:**
- Create: `src/reinvent/captions.py`
- Test: `tests/test_captions.py`, `tests/test_pc_collect_script.py`
- 이미 있음(수정하지 않음): `tools/pc-captions/collect.sh`, `tools/pc-captions/collect.ps1`, `tools/pc-captions/README.md`, `tools/pc-captions/video-urls-2025.txt`

**Interfaces:**
- Consumes: `reinvent.store.LocalStore`
- Produces:
  - `Track(video_id: str, lang: str, data: bytes, asr: bool, events: int)`
  - `ImportResult(imported: list[str], invalid: list[str], unknown: list[str], missing: list[str])`
  - `iter_caption_files(source: Path) -> Iterator[tuple[str, bytes]]`
  - `parse_track(name: str, data: bytes) -> Track | None`
  - `choose_track(tracks: list[Track]) -> Track`
  - `captions_prefix(year: int) -> str`: `"raw/youtube/<연도>/captions"`
  - `import_captions(source: Path, store: LocalStore, year: int, valid_ids: set[str]) -> ImportResult`
  - 저장: `raw/youtube/<연도>/captions/<videoId>.json3`(고른 자막 원본)과 `raw/youtube/<연도>/captions/_index.json`(`{videoId: {"lang", "asr", "events"}}`)

배경: 사용자가 PC에서 `tools/pc-captions/collect.sh`나 `collect.ps1`을 실행하면 `captions/<videoId>.<언어>.json3` 파일들이 생기고 `captions-2025.zip`으로 묶인다. 영상 하나에 `en`, `en-US`, `en-orig` 같은 자막이 여러 개 올 수 있다. 사람이 올린 자막을 자동 자막보다 먼저 고른다. 자동 자막은 조각(`segs`)에 `acAsrConf` 키가 있다고 보고 판정하며, 이 키가 없는 형식이어도 언어 순서(`en`, `en-US`, `en-GB`, 그 밖, `-orig`)로 고르므로 결과는 유효하다. 영상 ID는 `-`로 시작할 수 있다. 묶음은 신뢰할 수 없는 입력이므로 디스크에 풀지 않고 내용만 읽는다.

- [ ] **Step 1: 실패하는 테스트를 쓴다**

`tests/test_captions.py`:

```python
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
    ],
)
def test_parse_track_rejects_unusable_files(name, data):
    assert parse_track(name, data) is None


def test_choose_track_prefers_hand_made_then_plain_english():
    manual_us = parse_track("AAAAAAAAAA1.en-US.json3", json3())
    auto_en = parse_track("AAAAAAAAAA1.en.json3", json3(asr=True))
    auto_orig = parse_track("AAAAAAAAAA1.en-orig.json3", json3(asr=True))
    assert choose_track([auto_orig, auto_en, manual_us]) is manual_us
    assert choose_track([auto_orig, auto_en]) is auto_en
    manual_en = parse_track("AAAAAAAAAA1.en.json3", json3())
    assert choose_track([manual_us, manual_en]) is manual_en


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
```

`tests/test_pc_collect_script.py`:

```python
import os
import shutil
import stat
import subprocess
import zipfile
from pathlib import Path

import pytest

KIT = Path(__file__).resolve().parents[1] / "tools" / "pc-captions"

pytestmark = pytest.mark.skipif(
    shutil.which("bash") is None or shutil.which("zip") is None, reason="needs bash and zip"
)

FAKE_YT_DLP = """#!/usr/bin/env bash
if [ "${1:-}" = "--help" ]; then echo "    --js-runtimes RUNTIME[:PATH]"; exit 0; fi
while [ $# -gt 0 ]; do
  case "$1" in
    -a) list="$2"; shift 2;;
    -o) template="$2"; shift 2;;
    *) shift;;
  esac
done
out="${template%%/*}"
status=0
while IFS= read -r url; do
  id="${url##*v=}"
  case "$id" in
    *FAIL*) echo "WARNING: $id: Sign in to confirm you are not a bot" >&2; status=1;;
    *) echo '{"events":[{"segs":[{"utf8":"hello"}]}]}' > "$out/$id.en.json3";;
  esac
done < "$list"
exit $status
"""


@pytest.fixture
def kit(tmp_path):
    work = tmp_path / "kit"
    work.mkdir()
    shutil.copy(KIT / "collect.sh", work / "collect.sh")
    ids = ["AAAAAAAAAA1", "-BBBBBBBBB2", "CCCFAILCCC3", "DDDDDDDDD_4"]
    listing = "\r\n".join(f"https://www.youtube.com/watch?v={video_id}" for video_id in ids)
    (work / "video-urls-2025.txt").write_bytes(listing.encode())
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir()
    fake = bin_dir / "yt-dlp"
    fake.write_text(FAKE_YT_DLP)
    fake.chmod(fake.stat().st_mode | stat.S_IEXEC)
    env = {**os.environ, "PATH": f"{bin_dir}{os.pathsep}{os.environ['PATH']}"}

    def run(*args):
        return subprocess.run(
            ["bash", str(work / "collect.sh"), *args], env=env, capture_output=True, text=True, encoding="utf-8"
        )

    return work, run


def captured(work):
    return sorted(path.name for path in (work / "captions").glob("*.json3"))


def test_limit_then_resume_then_zip(kit):
    work, run = kit
    first = run("2")
    assert first.returncode == 0
    assert "자막을 받은 영상: 2 / 4" in first.stdout
    assert captured(work) == ["-BBBBBBBBB2.en.json3", "AAAAAAAAAA1.en.json3"]

    second = run()
    assert second.returncode == 0
    assert "자막을 받을 영상: 2개 (전체 4개)" in second.stdout
    assert "자막을 받은 영상: 3 / 4" in second.stdout
    assert "아직 못 받은 영상이 있습니다" in second.stdout
    with zipfile.ZipFile(work / "captions-2025.zip") as archive:
        names = sorted(Path(name).name for name in archive.namelist())
    assert names == ["-BBBBBBBBB2.en.json3", "AAAAAAAAAA1.en.json3", "DDDDDDDDD_4.en.json3"]


def test_rejects_a_count_that_is_not_a_number(kit):
    _, run = kit
    result = run("abc")
    assert result.returncode == 1
    assert "개수는 숫자로" in result.stderr


def test_the_url_list_covers_every_2025_video():
    lines = (KIT / "video-urls-2025.txt").read_text().split()
    assert len(lines) == len(set(lines)) == 1027
    assert all(line.startswith("https://www.youtube.com/watch?v=") and len(line.split("v=")[1]) == 11 for line in lines)
```

- [ ] **Step 2: 테스트가 실패하는지 확인한다**

Run: `uv run pytest tests/test_captions.py tests/test_pc_collect_script.py -q`
Expected: `tests/test_captions.py`는 `ModuleNotFoundError: No module named 'reinvent.captions'`로 FAIL. `tests/test_pc_collect_script.py`의 3개는 스크립트가 이미 있으므로 PASS한다.

- [ ] **Step 3: 구현한다**

`src/reinvent/captions.py`:

```python
from __future__ import annotations

import json
import re
import tarfile
import zipfile
from collections.abc import Iterator
from dataclasses import dataclass, field
from pathlib import Path

from reinvent.store import LocalStore

_NAME = re.compile(r"^(?P<id>[A-Za-z0-9_-]{11})\.(?P<lang>[A-Za-z0-9-]+)\.json3$")
_LANG_ORDER = ("en", "en-US", "en-GB")


@dataclass
class Track:
    video_id: str
    lang: str
    data: bytes
    asr: bool  # produced by automatic speech recognition
    events: int  # number of segments that carry text


@dataclass
class ImportResult:
    imported: list[str] = field(default_factory=list)  # video ids written by this import
    invalid: list[str] = field(default_factory=list)  # file names that are not usable caption files
    unknown: list[str] = field(default_factory=list)  # video ids that are not in the video list
    missing: list[str] = field(default_factory=list)  # video ids still without a caption


def iter_caption_files(source: Path) -> Iterator[tuple[str, bytes]]:
    """Yield (file name, content) for every *.json3 file in a folder, a .zip or a .tar.gz.

    Archives are read in place. Nothing is extracted to disk.
    """
    source = Path(source)
    if source.is_dir():
        for path in sorted(source.rglob("*.json3")):
            yield path.name, path.read_bytes()
    elif zipfile.is_zipfile(source):
        with zipfile.ZipFile(source) as archive:
            for info in archive.infolist():
                if not info.is_dir() and info.filename.endswith(".json3"):
                    yield Path(info.filename).name, archive.read(info)
    elif tarfile.is_tarfile(source):
        with tarfile.open(source) as archive:
            for member in archive:
                if member.isfile() and member.name.endswith(".json3"):
                    handle = archive.extractfile(member)
                    if handle is not None:
                        yield Path(member.name).name, handle.read()
    else:
        raise ValueError(f"not a folder, .zip or .tar.gz: {source}")


def parse_track(name: str, data: bytes) -> Track | None:
    """A caption track, or None when the file is not a usable json3 caption."""
    match = _NAME.match(name)
    if not match:
        return None
    try:
        events = json.loads(data.decode("utf-8")).get("events")
    except (ValueError, AttributeError):
        return None
    if not isinstance(events, list):
        return None
    segments = [
        segment
        for event in events
        if isinstance(event, dict)
        for segment in (event.get("segs") or [])
        if isinstance(segment, dict)
    ]
    spoken = [segment for segment in segments if str(segment.get("utf8") or "").strip()]
    if not spoken:
        return None
    asr = any("acAsrConf" in segment for segment in segments)
    return Track(match["id"], match["lang"], data, asr, len(spoken))


def _rank(track: Track) -> tuple[int, int, int, str]:
    language = _LANG_ORDER.index(track.lang) if track.lang in _LANG_ORDER else len(_LANG_ORDER)
    return (1 if track.asr else 0, 1 if track.lang.endswith("-orig") else 0, language, track.lang)


def choose_track(tracks: list[Track]) -> Track:
    """Hand-made captions before automatic ones, then plain English before other variants."""
    return min(tracks, key=_rank)


def captions_prefix(year: int) -> str:
    return f"raw/youtube/{year}/captions"


def import_captions(source: Path, store: LocalStore, year: int, valid_ids: set[str]) -> ImportResult:
    """Store one caption per known video and record which track was chosen."""
    result = ImportResult()
    tracks: dict[str, list[Track]] = {}
    for name, data in iter_caption_files(source):
        track = parse_track(name, data)
        if track is None:
            result.invalid.append(name)
        elif track.video_id not in valid_ids:
            if track.video_id not in result.unknown:
                result.unknown.append(track.video_id)
        else:
            tracks.setdefault(track.video_id, []).append(track)

    prefix = captions_prefix(year)
    index_key = f"{prefix}/_index.json"
    index = store.read_json(index_key) if store.exists(index_key) else {}
    for video_id in sorted(tracks):
        best = choose_track(tracks[video_id])
        store.write_bytes(f"{prefix}/{video_id}.json3", best.data)
        index[video_id] = {"lang": best.lang, "asr": best.asr, "events": best.events}
        result.imported.append(video_id)
    store.write_json(index_key, index)
    result.missing = sorted(valid_ids - set(index))
    return result
```

- [ ] **Step 4: 테스트가 통과하는지 확인한다**

Run: `uv run pytest tests/test_captions.py tests/test_pc_collect_script.py -q`
Expected: PASS. `15 passed`.

- [ ] **Step 5: 커밋한다**

```bash
git add src/reinvent/captions.py tests/test_captions.py tests/test_pc_collect_script.py
git commit -m "feat: import caption bundles collected on a PC and test the collection script" \
  -m "Claude-Session: <session-url>"
```

---

### Task 6: 정규화 모델과 카탈로그 정규화

**Files:**
- Create: `src/reinvent/text.py`, `src/reinvent/normalize/__init__.py`, `src/reinvent/normalize/model.py`, `src/reinvent/normalize/catalog.py`
- Test: `tests/test_text.py`, `tests/test_normalize_catalog.py`

**Interfaces:**
- Consumes: `reinvent.slug.slugify`
- Produces:
  - `reinvent.text.clean_text(value: str | None) -> str`, `reinvent.text.lead(text: str, sentences: int = 1, limit: int = 200) -> str`
  - `reinvent.normalize.model`: `SessionTime(date, start, end, venue, room)`, `Speaker(name, company=None, title=None)`, `Video(id, url, duration_sec, published_at)`, `Session(key, year, code, title, abstract, source_abstract, type=None, level=None, topics=[], services=[], roles=[], industries=[], interests=[], features=[], times=[], speakers=[], video=None, new_launch=False)`, `Normalized(year, sessions, labels)`
  - `Normalized.labels`는 `{차원: {slug: 영어 표시 이름}}`이고 차원은 `type`, `topic`, `service`, `role`, `industry`, `interest`, `feature`, `venue`다.
  - `reinvent.normalize.catalog.base_code(code: str) -> str`, `normalize_catalog(items: list[dict], year: int) -> Normalized`

배경: 카탈로그 항목은 2,605개이고 항목마다 시간이 하나다. 코드 뒤의 `-R`, `-R1`…은 같은 세션의 반복이고 `-D1`…은 날짜별 반복이라 기본 코드로 묶으면 1,975개가 된다. `-S`(스폰서 세션)는 묶지 않는다. 속성은 `attributevalues`의 `attribute_id`로 구분한다: `Topic`, `Services`, `Role`, `Industry`, `AreaofInterest`, `Features`, `Level`("300 – Advanced", "No Level"), `Venue`, `HideSpeakers`("Yes"면 발표자 비공개), `Newlaunchsessions`, `SessionAppendices`("New launch" 포함 가능). `Venue`가 없는 항목은 `times[].room`의 `" | "` 앞부분을 장소로 쓴다. "DNU"로 시작하는 값은 버린다. 초록 2건에 HTML 태그가 있다.

- [ ] **Step 1: 실패하는 테스트를 쓴다**

`tests/test_text.py`:

```python
from reinvent.text import clean_text, lead


def test_clean_text_removes_markup_and_collapses_space():
    assert clean_text("<p>Build &amp; ship.</p>\n<p>Faster.</p>") == "Build & ship. Faster."
    assert clean_text(None) == ""


def test_lead_takes_the_first_sentences():
    text = "Learn practical strategies. Walk away with a plan! And more."
    assert lead(text) == "Learn practical strategies."
    assert lead(text, sentences=2) == "Learn practical strategies. Walk away with a plan!"
    assert lead("") == ""


def test_lead_shortens_a_long_sentence():
    shortened = lead("word " * 100, limit=20)
    assert len(shortened) == 20
    assert shortened.endswith("…")
```

`tests/test_normalize_catalog.py`:

```python
import pytest

from reinvent.normalize.catalog import base_code, normalize_catalog


def attr(attribute_id, value):
    return {"attribute_id": attribute_id, "attribute": attribute_id, "value": value}


FULL_ATTRS = [
    attr("Level", "300 – Advanced"),
    attr("Topic", "Analytics"),
    attr("Services", "Amazon Redshift"),
    attr("Venue", "MGM Grand"),
    attr("Role", "Data Engineer"),
    attr("AreaofInterest", "Cost Optimization"),
    attr("Industry", "Financial Services"),
    attr("Features", "Discussion"),
    attr("HideSpeakers", "No"),
]


def item(code, *, kind="Chalk talk", date="2026-11-30", start="16:00", end="17:00",
         room="MGM Grand | Level 3 | Premier 311", attrs=None, participants=None,
         title="Tips for querying Apache Iceberg", abstract="Learn practical strategies. Walk away with a plan."):
    return {
        "code": code,
        "title": title,
        "abstract": abstract,
        "type": kind,
        "times": [{"date": date, "startTime": start, "endTime": end, "room": room}],
        "attributevalues": FULL_ATTRS if attrs is None else attrs,
        "participants": [
            {"fullName": "Nita Shah", "companyName": "AWS", "jobTitle": "Sr. WW SSA SQL Analytics"}
        ] if participants is None else participants,
    }


def only(items):
    result = normalize_catalog(items, 2026)
    assert len(result.sessions) == 1
    return result.sessions[0]


@pytest.mark.parametrize(
    "code, expected",
    [
        ("ANT319", "ANT319"),
        ("ANT319-R", "ANT319"),
        ("ANT319-R1", "ANT319"),
        ("DAT318-S", "DAT318-S"),
        ("AIM123-S-R1", "AIM123-S"),
        ("SVC001-D3", "SVC001"),
        ("AIM2214", "AIM2214"),
    ],
)
def test_base_code(code, expected):
    assert base_code(code) == expected


def test_repeats_become_one_session_with_sorted_times():
    session = only([
        item("ANT319-R1", date="2026-12-02", start="10:00", end="11:00", room="Venetian | Level 2 | Titian 2204",
             attrs=[attr("Level", "300 – Advanced"), attr("Topic", "Analytics"), attr("Venue", "Venetian")]),
        item("ANT319-R"),
    ])
    assert session.key == "2026-ANT319"
    assert session.code == "ANT319"
    assert session.year == 2026
    assert session.title == {"en": "Tips for querying Apache Iceberg", "ko": None}
    assert session.abstract == {"en": "Learn practical strategies. Walk away with a plan.", "ko": None}
    assert session.source_abstract == "catalog"
    assert session.type == "chalk-talk"
    assert session.level == 300
    assert session.topics == ["analytics"]
    assert session.services == ["amazon-redshift"]
    assert session.roles == ["data-engineer"]
    assert session.industries == ["financial-services"]
    assert session.interests == ["cost-optimization"]
    assert session.features == ["discussion"]
    assert [(t.date, t.start, t.end, t.venue, t.room) for t in session.times] == [
        ("2026-11-30", "16:00", "17:00", "mgm-grand", "MGM Grand | Level 3 | Premier 311"),
        ("2026-12-02", "10:00", "11:00", "venetian", "Venetian | Level 2 | Titian 2204"),
    ]
    assert [(s.name, s.company, s.title) for s in session.speakers] == [
        ("Nita Shah", "AWS", "Sr. WW SSA SQL Analytics")
    ]
    assert session.video is None
    assert session.new_launch is False


def test_sessions_are_sorted_by_key_and_sponsor_codes_stay_apart():
    result = normalize_catalog([item("SEC101-S"), item("SEC101"), item("ANT319")], 2026)
    assert [s.key for s in result.sessions] == ["2026-ANT319", "2026-SEC101", "2026-SEC101-S"]


def test_labels_keep_the_original_english_names():
    result = normalize_catalog(
        [item("SEC101", attrs=[attr("Topic", "Security & Identity"), attr("Venue", "Wynn/Encore")])], 2026
    )
    assert result.year == 2026
    assert result.labels["topic"] == {"security-identity": "Security & Identity"}
    assert result.labels["venue"] == {"wynn-encore": "Wynn/Encore"}
    assert result.labels["type"] == {"chalk-talk": "Chalk talk"}


def test_level_absent_or_no_level_is_none():
    assert only([item("EXP001", attrs=[attr("Level", "No Level")])]).level is None
    assert only([item("EXP002", attrs=[])]).level is None


def test_values_marked_dnu_are_dropped():
    session = only([item("SVS201", attrs=[attr("AreaofInterest", "DNU - Serverless"), attr("AreaofInterest", "Kubernetes")])])
    assert session.interests == ["kubernetes"]


def test_hidden_speakers_are_not_published():
    assert only([item("KEY001", attrs=[attr("HideSpeakers", "Yes")])]).speakers == []


def test_new_launch_from_either_attribute():
    assert only([item("AIM901", attrs=[attr("Newlaunchsessions", "New launches")])]).new_launch is True
    assert only([item("AIM902", attrs=[attr("SessionAppendices", "New launch")])]).new_launch is True
    assert only([item("AIM903", attrs=[attr("SessionAppendices", "Repeat")])]).new_launch is False


def test_venue_falls_back_to_the_room_prefix():
    session = only([item("ACT001", attrs=[], room="Various Locations")])
    assert session.times[0].venue == "various-locations"
    assert session.times[0].room == "Various Locations"


def test_markup_in_title_and_abstract_is_removed():
    session = only([item("ARC201", title=" Build  &amp; ship ", abstract="<p>First.</p><p>Second.</p>")])
    assert session.title["en"] == "Build & ship"
    assert session.abstract["en"] == "First. Second."
```

- [ ] **Step 2: 테스트가 실패하는지 확인한다**

Run: `uv run pytest tests/test_text.py tests/test_normalize_catalog.py -q`
Expected: FAIL. `ModuleNotFoundError: No module named 'reinvent.text'`.

- [ ] **Step 3: 구현한다**

`src/reinvent/text.py`:

```python
from __future__ import annotations

import html
import re

_TAG = re.compile(r"<[^>]+>")
_SENTENCE_END = re.compile(r"(?<=[.!?])\s+")


def clean_text(value: str | None) -> str:
    """Plain text without markup, entities or runs of whitespace."""
    text = html.unescape(_TAG.sub(" ", value or ""))
    return re.sub(r"\s+", " ", text).strip()


def lead(text: str, sentences: int = 1, limit: int = 200) -> str:
    """The first sentences of a text, cut to at most `limit` characters."""
    head = " ".join(_SENTENCE_END.split(text.strip())[:sentences])
    if len(head) <= limit:
        return head
    return head[: limit - 1].rstrip() + "…"
```

`src/reinvent/normalize/__init__.py`:

```python
"""Turn raw upstream data into the session model and the published JSON files."""
```

`src/reinvent/normalize/model.py`:

```python
from __future__ import annotations

from dataclasses import dataclass, field


@dataclass
class SessionTime:
    date: str  # "2026-11-30"
    start: str  # "16:00", local time at the venue
    end: str
    venue: str | None  # slug
    room: str | None


@dataclass
class Speaker:
    name: str
    company: str | None = None
    title: str | None = None


@dataclass
class Video:
    id: str
    url: str
    duration_sec: int
    published_at: str  # "2025-12-07"


@dataclass
class Session:
    key: str  # "<year>-<code>" or "<year>-yt-<videoId>"
    year: int
    code: str | None
    title: dict[str, str | None]  # {"en": ..., "ko": ...}; "ko" is None until it is generated
    abstract: dict[str, str | None]
    source_abstract: str  # "catalog" or "youtube-description"
    type: str | None = None  # slug
    level: int | None = None  # 100..500
    topics: list[str] = field(default_factory=list)
    services: list[str] = field(default_factory=list)
    roles: list[str] = field(default_factory=list)
    industries: list[str] = field(default_factory=list)
    interests: list[str] = field(default_factory=list)
    features: list[str] = field(default_factory=list)
    times: list[SessionTime] = field(default_factory=list)
    speakers: list[Speaker] = field(default_factory=list)
    video: Video | None = None
    new_launch: bool = False


@dataclass
class Normalized:
    year: int
    sessions: list[Session]
    labels: dict[str, dict[str, str]]  # dimension -> slug -> English display name
```

`src/reinvent/normalize/catalog.py`:

```python
from __future__ import annotations

import re
from collections import defaultdict

from reinvent.normalize.model import Normalized, Session, SessionTime, Speaker
from reinvent.slug import slugify
from reinvent.text import clean_text

_REPEAT = re.compile(r"-(R\d*|D\d+)$")
_ATTRIBUTES = {  # catalog attribute_id -> (Session field, label dimension)
    "Topic": ("topics", "topic"),
    "Services": ("services", "service"),
    "Role": ("roles", "role"),
    "Industry": ("industries", "industry"),
    "AreaofInterest": ("interests", "interest"),
    "Features": ("features", "feature"),
}


def base_code(code: str) -> str:
    """The code without a repeat ("-R", "-R1") or day ("-D3") suffix."""
    return _REPEAT.sub("", code)


def _values(item: dict, attribute_id: str) -> list[str]:
    return [
        attribute["value"].strip()
        for attribute in item.get("attributevalues") or []
        if attribute.get("attribute_id") == attribute_id and (attribute.get("value") or "").strip()
    ]


def _level(item: dict) -> int | None:
    for value in _values(item, "Level"):
        match = re.match(r"(\d{3})", value)
        if match:
            return int(match.group(1))
    return None


def normalize_catalog(items: list[dict], year: int) -> Normalized:
    """Group repeats under their base code and map catalog attributes to the session model."""
    labels: dict[str, dict[str, str]] = defaultdict(dict)

    def slug(dimension: str, value: str) -> str:
        key = slugify(value)
        labels[dimension].setdefault(key, value)
        return key

    groups: dict[str, list[dict]] = defaultdict(list)
    for item in items:
        groups[base_code(item["code"])].append(item)

    sessions: list[Session] = []
    for code in sorted(groups):
        members = sorted(groups[code], key=lambda member: member["code"])
        first = members[0]
        session = Session(
            key=f"{year}-{code}",
            year=year,
            code=code,
            title={"en": clean_text(first.get("title")), "ko": None},
            abstract={"en": clean_text(first.get("abstract")), "ko": None},
            source_abstract="catalog",
            type=slug("type", first["type"]) if first.get("type") else None,
            level=_level(first),
        )
        for member in members:
            for attribute_id, (field_name, dimension) in _ATTRIBUTES.items():
                target: list[str] = getattr(session, field_name)
                for value in _values(member, attribute_id):
                    if value.upper().startswith("DNU"):
                        continue
                    key = slug(dimension, value)
                    if key not in target:
                        target.append(key)
            if _values(member, "Newlaunchsessions") or "New launch" in _values(member, "SessionAppendices"):
                session.new_launch = True
            venues = _values(member, "Venue")
            for slot in member.get("times") or []:
                room = (slot.get("room") or "").strip() or None
                venue_name = venues[0] if venues else (room.split(" | ")[0] if room else None)
                session.times.append(SessionTime(
                    date=slot["date"],
                    start=slot["startTime"],
                    end=slot["endTime"],
                    venue=slug("venue", venue_name) if venue_name else None,
                    room=room,
                ))
            if "Yes" not in _values(member, "HideSpeakers"):
                for person in member.get("participants") or []:
                    name = (person.get("fullName") or person.get("globalFullName") or "").strip()
                    if name and all(speaker.name != name for speaker in session.speakers):
                        session.speakers.append(Speaker(
                            name=name,
                            company=(person.get("companyName") or "").strip() or None,
                            title=(person.get("jobTitle") or "").strip() or None,
                        ))
        session.times.sort(key=lambda slot: (slot.date, slot.start))
        sessions.append(session)

    return Normalized(year=year, sessions=sessions, labels={name: dict(values) for name, values in labels.items()})
```

- [ ] **Step 4: 테스트가 통과하는지 확인한다**

Run: `uv run pytest tests/test_text.py tests/test_normalize_catalog.py -q`
Expected: PASS. `19 passed`.

- [ ] **Step 5: 커밋한다**

```bash
git add src/reinvent/text.py src/reinvent/normalize tests/test_text.py tests/test_normalize_catalog.py
git commit -m "feat: normalize catalog sessions and group repeats under one code" \
  -m "Claude-Session: <session-url>"
```

---

### Task 7: 영상 정규화

**Files:**
- Create: `src/reinvent/normalize/youtube.py`
- Test: `tests/test_normalize_youtube.py`

**Interfaces:**
- Consumes: `reinvent.normalize.model.Normalized`, `Session`, `Video`; `reinvent.slug.slugify`; Task 2의 `collect_videos` 반환 형태
- Produces:
  - `split_title(raw_title: str) -> tuple[str, str | None]`: (정리한 제목, 세션 코드)
  - `abstract_from_description(description: str) -> str`
  - `session_type(raw_title: str, playlists: list[str]) -> str`: 영어 유형 이름
  - `level_from_code(code: str | None) -> int | None`
  - `topics_for(playlists: list[str], code: str | None) -> list[str]`: 영어 주제 이름 목록
  - `normalize_videos(raw: dict, year: int) -> Normalized`

배경: 2025 영상 1,027개의 실제 데이터로 확인한 규칙이다.
- 제목은 `AWS re:Invent 2025 - <제목> (<코드>)` 꼴이다. 대시 뒤에 공백이 없는 것(`AWS re:Invent 2025 -JPMorganChase ... Braket-CMP327`), 연도 자리가 깨진 것(`AWS re:Invent }} - ... (AIM3318)`)이 하나씩 있다. 943개에 코드가 있고 중복 코드는 없다.
- 설명문은 공식 초록 뒤에 `Learn more:`, `Learn more about AWS events: ...`, `More AWS events: ...`로 시작하는 안내 줄이 이어진다. 그 줄부터 버린다.
- 유형은 재생목록 제목으로 정한다: `Keynote Customers`, `Innovation Talks`, `Lightning Talks`, `Code Talks`, `Partner Sessions`. 제목에 "Keynote"가 있으면 키노트, 나머지는 브레이크아웃이다.
- 주제는 주제 재생목록(17개)으로 정하고, 없으면 코드 앞 글자로 정한다. `Serverless & Containers`는 카탈로그의 두 주제 `Serverless`, `Containers`로 나눈다.
- 수준은 코드 숫자의 첫 자리다(`CMP307`은 300).

- [ ] **Step 1: 실패하는 테스트를 쓴다**

`tests/test_normalize_youtube.py`:

```python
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
```

- [ ] **Step 2: 테스트가 실패하는지 확인한다**

Run: `uv run pytest tests/test_normalize_youtube.py -q`
Expected: FAIL. `ModuleNotFoundError: No module named 'reinvent.normalize.youtube'`.

- [ ] **Step 3: 구현한다**

`src/reinvent/normalize/youtube.py`:

```python
from __future__ import annotations

import re
from collections import defaultdict

from reinvent.normalize.model import Normalized, Session, Video
from reinvent.slug import slugify

_PREFIX = re.compile(r"^\s*AWS re:Invent\s+\S*\s*[-–—:|]\s*", re.IGNORECASE)
_CODE = re.compile(r"\s*[(\-–|]?\s*\b([A-Z]{3,4}\d{3,4}(?:-[A-Z0-9]+)?)\)?\s*$")
_BOILERPLATE = re.compile(r"^\s*(Learn more|More AWS events|Subscribe|ABOUT AWS)", re.IGNORECASE)

_TYPE_BY_PLAYLIST = (
    ("Innovation Talks", "Innovation talk"),
    ("Lightning Talks", "Lightning talk"),
    ("Code Talks", "Code talk"),
    ("Partner Sessions", "Partner session"),
)

# Topic playlists of the AWS Events channel -> topic names the session catalog uses.
_TOPIC_PLAYLISTS: dict[str, tuple[str, ...]] = {
    "Analytics": ("Analytics",),
    "Application Integration": ("Application Integration",),
    "Architecture": ("Architecture",),
    "Artificial Intelligence": ("Artificial Intelligence",),
    "Business Applications": ("Business Applications",),
    "Cloud Operations": ("Cloud Operations",),
    "Compute": ("Compute",),
    "Databases": ("Databases",),
    "Developer Tools": ("Developer Tools",),
    "Hybrid Cloud & Multicloud": ("Hybrid Cloud & Multicloud",),
    "Industry Solutions": ("Industry Solutions",),
    "Migration & Modernization": ("Migration & Modernization",),
    "Networking & Content Delivery": ("Networking & Content Delivery",),
    "Open Source": ("Open Source",),
    "Security & Identity": ("Security & Identity",),
    "Serverless & Containers": ("Serverless", "Containers"),
    "Storage": ("Storage",),
}

# Session code prefixes of the technical tracks -> topic names.
_TOPIC_BY_PREFIX: dict[str, tuple[str, ...]] = {
    "AIM": ("Artificial Intelligence",),
    "ANT": ("Analytics",),
    "API": ("Application Integration",),
    "ARC": ("Architecture",),
    "BIZ": ("Business Applications",),
    "CMP": ("Compute",),
    "CNS": ("Serverless", "Containers"),
    "COP": ("Cloud Operations",),
    "DAT": ("Databases",),
    "DVT": ("Developer Tools",),
    "HMC": ("Hybrid Cloud & Multicloud",),
    "IND": ("Industry Solutions",),
    "MAM": ("Migration & Modernization",),
    "NET": ("Networking & Content Delivery",),
    "OPN": ("Open Source",),
    "SEC": ("Security & Identity",),
    "STG": ("Storage",),
}


def split_title(raw_title: str) -> tuple[str, str | None]:
    """Return (title without the event prefix and code, session code or None)."""
    body = _PREFIX.sub("", raw_title.strip(), count=1)
    match = _CODE.search(body)
    if not match:
        return body.strip(), None
    return body[: match.start()].strip(), match.group(1)


def abstract_from_description(description: str) -> str:
    """The abstract that opens a video description, without the channel's closing links."""
    kept: list[str] = []
    for line in description.splitlines():
        if _BOILERPLATE.match(line):
            break
        kept.append(line)
    return re.sub(r"\s+", " ", " ".join(kept)).strip()


def session_type(raw_title: str, playlists: list[str]) -> str:
    joined = " | ".join(playlists)
    if "Keynote Customers" in joined:
        return "Keynote customer segment"
    if re.search(r"\bkeynote\b", raw_title, re.IGNORECASE):
        return "Keynote"
    for marker, name in _TYPE_BY_PLAYLIST:
        if marker in joined:
            return name
    return "Breakout session"


def level_from_code(code: str | None) -> int | None:
    match = re.match(r"[A-Z]+(\d)", code or "")
    if not match:
        return None
    level = int(match.group(1)) * 100
    return level if 100 <= level <= 500 else None


def topics_for(playlists: list[str], code: str | None) -> list[str]:
    names: list[str] = []
    for playlist in playlists:
        for name in _TOPIC_PLAYLISTS.get(playlist.rsplit(" - ", 1)[-1].strip(), ()):
            if name not in names:
                names.append(name)
    if not names and code:
        prefix = re.match(r"[A-Z]+", code)
        if prefix:
            names.extend(_TOPIC_BY_PREFIX.get(prefix.group(0), ()))
    return names


def normalize_videos(raw: dict, year: int) -> Normalized:
    """One session per video. A code that appears twice stays with the earliest video."""
    labels: dict[str, dict[str, str]] = defaultdict(dict)

    def slug(dimension: str, value: str) -> str:
        key = slugify(value)
        labels[dimension].setdefault(key, value)
        return key

    sessions: list[Session] = []
    used: set[str] = set()
    for video in sorted(raw["videos"], key=lambda entry: (entry["publishedAt"], entry["id"])):
        title, code = split_title(video["title"])
        key = f"{year}-{code}" if code else f"{year}-yt-{video['id']}"
        if key in used:
            key = f"{year}-yt-{video['id']}"
        used.add(key)
        sessions.append(Session(
            key=key,
            year=year,
            code=code,
            title={"en": title, "ko": None},
            abstract={"en": abstract_from_description(video["description"]), "ko": None},
            source_abstract="youtube-description",
            type=slug("type", session_type(video["title"], video["playlists"])),
            level=level_from_code(code),
            topics=[slug("topic", name) for name in topics_for(video["playlists"], code)],
            video=Video(
                id=video["id"],
                url=video["url"],
                duration_sec=video["durationSec"],
                published_at=video["publishedAt"][:10],
            ),
        ))
    sessions.sort(key=lambda session: session.key)
    return Normalized(year=year, sessions=sessions, labels={name: dict(values) for name, values in labels.items()})
```

- [ ] **Step 4: 테스트가 통과하는지 확인한다**

Run: `uv run pytest tests/test_normalize_youtube.py -q`
Expected: PASS. `28 passed`.

- [ ] **Step 5: 커밋한다**

```bash
git add src/reinvent/normalize/youtube.py tests/test_normalize_youtube.py
git commit -m "feat: normalize re:Invent videos into sessions" \
  -m "Claude-Session: <session-url>"
```

---

### Task 8: 한국어 표시 이름

**Files:**
- Create: `src/reinvent/normalize/labels.py`
- Test: `tests/test_labels.py`

**Interfaces:**
- Consumes: `reinvent.slug.slugify` (테스트에서만)
- Produces:
  - `KO: dict[str, dict[str, str]]`: 차원(`type`, `topic`, `role`, `industry`, `interest`, `feature`, `venue`)별 `{slug: 한국어 이름}`
  - `LEVEL_LABELS: dict[int, dict[str, str]]`: `{100: {"en": "100 – Foundational", "ko": "100 – 기초"}, …}`
  - `label(dimension: str, slug: str, english: str, lang: str) -> str`
  - `day_label(iso_date: str, lang: str) -> str`

배경: 2026 카탈로그에서 실제로 나온 값 전부에 한국어 이름을 붙인다. 제품과 서비스 이름, 행사장 이름처럼 고유명사는 영어 그대로 둔다. 표에 없는 값은 영어 이름을 그대로 돌려준다. 업계에서 영어로 쓰는 용어(DevOps, Kubernetes, SaaS)는 옮기지 않는다.

- [ ] **Step 1: 실패하는 테스트를 쓴다**

`tests/test_labels.py`:

```python
import pytest

from reinvent.normalize.labels import KO, LEVEL_LABELS, day_label, label
from reinvent.slug import slugify

# Every value the 2026 catalog used on 2026-11-18, plus the types the video normalizer adds.
VOCABULARY = {
    "type": [
        "Chalk talk", "Breakout session", "Workshop", "Lightning talk", "Builders' session", "Code talk",
        "Featured experience", "Meetup", "Lab", "Gamified learning", "Mainstage", "Bootcamp", "Expo",
        "Event service", "Exam prep", "Keynote", "Innovation talk", "Partner session", "Keynote customer segment",
    ],
    "topic": [
        "Artificial Intelligence", "Security & Identity", "Cloud Operations", "Architecture", "Business Agents",
        "Migration & Modernization", "Developer Tools", "Industry Solutions", "Compute", "Serverless", "Analytics",
        "Databases", "Containers", "Storage", "Networking & Content Delivery", "Application Integration",
        "Hybrid Cloud & Multicloud", "Open Source", "Business Applications",
    ],
    "role": [
        "Developer / Engineer", "Solution / Systems Architect", "IT Professional / Technical Manager",
        "DevOps Engineer", "IT Executive", "Business Executive", "Cloud Security Specialist", "Data Engineer",
        "IT Administrator", "Academic / Researcher", "Data Scientist", "System Administrator",
        "Advisor / Consultant", "Entrepreneur (Founder/Co-Founder)", "Tech Explorer", "Sales / Marketing",
        "Student", "Venture Capitalist", "Press / Media Analyst",
    ],
    "industry": [
        "Financial Services", "Media & Entertainment", "Government", "Healthcare & Life Sciences",
        "Retail & Consumer Goods", "Automotive", "Telecommunications", "Manufacturing & Industrial",
        "Advertising & Marketing", "Games", "Software & Internet", "Education", "Energy & Utilities", "Sports",
        "Travel & Hospitality", "Nonprofit", "Professional Services",
    ],
    "interest": [
        "Agentic AI", "Generative AI", "Innovation & Transformation", "Cost Optimization", "DevOps", "Automation",
        "Monitoring & Observability", "Governance, Risk & Compliance", "Resilience", "Global Infrastructure",
        "Application Security", "Machine Learning", "Lambda-Based Applications", "Identity & Access Management",
        "DevSecOps", "Network & Infrastructure Security", "Training & Certification", "Event-Driven Architecture",
        "Well-Architected Framework", "Data Protection", "Threat Detection & Incident Response",
        "Management & Governance", "Kubernetes", "Responsible AI", "Partner Enablement", "Edge Computing",
        "Amazon Builds on AWS", "Disaster Response & Recovery", "Customer Enablement", "Business Intelligence",
        "Tech for Impact", "Open Data", "VMware", "Culture of Security", "Microsoft & .NET",
        "Front-End Web & Mobile", "SaaS", "Cryptography and Post-Quantum", "Digital Sovereignty",
        "Workforce Development", "Zero Trust", "SAP", "Robotics", "Threat Intelligence", "Internet of Things",
        "Sustainability", "Oracle", "Quantum Technologies", "Blockchain", "Inclusion", "Privacy",
    ],
    "feature": [
        "Discussion", "Lecture-style", "Hands-on", "AWS Partners", "Peer networking", "Customer story",
        "Community-led", "Self-paced",
    ],
}


@pytest.mark.parametrize("dimension", sorted(VOCABULARY))
def test_every_catalog_value_has_a_korean_name(dimension):
    missing = [value for value in VOCABULARY[dimension] if slugify(value) not in KO[dimension]]
    assert missing == []


def test_label_uses_korean_only_for_korean():
    assert label("topic", "security-identity", "Security & Identity", "ko") == "보안 및 자격 증명"
    assert label("topic", "security-identity", "Security & Identity", "en") == "Security & Identity"


def test_label_falls_back_to_english_for_unknown_values_and_proper_names():
    assert label("service", "amazon-redshift", "Amazon Redshift", "ko") == "Amazon Redshift"
    assert label("venue", "mgm-grand", "MGM Grand", "ko") == "MGM Grand"
    assert label("venue", "various-locations", "Various Locations", "ko") == "여러 장소"
    assert label("topic", "brand-new-topic", "Brand New Topic", "ko") == "Brand New Topic"


def test_level_labels():
    assert sorted(LEVEL_LABELS) == [100, 200, 300, 400, 500]
    assert LEVEL_LABELS[300] == {"en": "300 – Advanced", "ko": "300 – 고급"}


def test_day_label():
    assert day_label("2026-11-30", "ko") == "11월 30일 (월)"
    assert day_label("2026-11-30", "en") == "Mon, Nov 30"
    assert day_label("2026-12-04", "ko") == "12월 4일 (금)"
    assert day_label("2026-12-04", "en") == "Fri, Dec 4"
```

- [ ] **Step 2: 테스트가 실패하는지 확인한다**

Run: `uv run pytest tests/test_labels.py -q`
Expected: FAIL. `ModuleNotFoundError: No module named 'reinvent.normalize.labels'`.

- [ ] **Step 3: 구현한다**

`src/reinvent/normalize/labels.py`:

```python
from __future__ import annotations

from datetime import date

# Korean display names by dimension and slug. Product, service and venue names stay in English.
KO: dict[str, dict[str, str]] = {
    "type": {
        "chalk-talk": "초크 토크",
        "breakout-session": "브레이크아웃 세션",
        "workshop": "워크숍",
        "lightning-talk": "라이트닝 토크",
        "builders-session": "빌더스 세션",
        "code-talk": "코드 토크",
        "featured-experience": "특별 체험",
        "meetup": "밋업",
        "lab": "실습 랩",
        "gamified-learning": "게임형 학습",
        "mainstage": "메인 스테이지",
        "bootcamp": "부트캠프",
        "expo": "엑스포",
        "event-service": "행사 서비스",
        "exam-prep": "자격증 시험 준비",
        "keynote": "키노트",
        "innovation-talk": "Innovation Talk",
        "partner-session": "파트너 세션",
        "keynote-customer-segment": "키노트 고객 발표",
    },
    "topic": {
        "artificial-intelligence": "인공 지능",
        "security-identity": "보안 및 자격 증명",
        "cloud-operations": "클라우드 운영",
        "architecture": "아키텍처",
        "business-agents": "비즈니스 에이전트",
        "migration-modernization": "마이그레이션 및 현대화",
        "developer-tools": "개발자 도구",
        "industry-solutions": "산업 솔루션",
        "compute": "컴퓨팅",
        "serverless": "서버리스",
        "analytics": "분석",
        "databases": "데이터베이스",
        "containers": "컨테이너",
        "storage": "스토리지",
        "networking-content-delivery": "네트워킹 및 콘텐츠 전송",
        "application-integration": "애플리케이션 통합",
        "hybrid-cloud-multicloud": "하이브리드 클라우드 및 멀티클라우드",
        "open-source": "오픈 소스",
        "business-applications": "비즈니스 애플리케이션",
    },
    "role": {
        "developer-engineer": "개발자, 엔지니어",
        "solution-systems-architect": "솔루션 및 시스템 아키텍트",
        "it-professional-technical-manager": "IT 전문가, 기술 관리자",
        "devops-engineer": "DevOps 엔지니어",
        "it-executive": "IT 임원",
        "business-executive": "비즈니스 임원",
        "cloud-security-specialist": "클라우드 보안 전문가",
        "data-engineer": "데이터 엔지니어",
        "it-administrator": "IT 관리자",
        "academic-researcher": "학계, 연구원",
        "data-scientist": "데이터 사이언티스트",
        "system-administrator": "시스템 관리자",
        "advisor-consultant": "자문, 컨설턴트",
        "entrepreneur-founder-co-founder": "창업자",
        "tech-explorer": "기술 탐색자",
        "sales-marketing": "영업, 마케팅",
        "student": "학생",
        "venture-capitalist": "벤처 투자자",
        "press-media-analyst": "언론, 미디어 분석가",
    },
    "industry": {
        "financial-services": "금융 서비스",
        "media-entertainment": "미디어 및 엔터테인먼트",
        "government": "정부",
        "healthcare-life-sciences": "헬스케어 및 생명 과학",
        "retail-consumer-goods": "리테일 및 소비재",
        "automotive": "자동차",
        "telecommunications": "통신",
        "manufacturing-industrial": "제조 및 산업",
        "advertising-marketing": "광고 및 마케팅",
        "games": "게임",
        "software-internet": "소프트웨어 및 인터넷",
        "education": "교육",
        "energy-utilities": "에너지 및 유틸리티",
        "sports": "스포츠",
        "travel-hospitality": "여행 및 숙박",
        "nonprofit": "비영리",
        "professional-services": "전문 서비스",
    },
    "interest": {
        "agentic-ai": "에이전틱 AI",
        "generative-ai": "생성형 AI",
        "innovation-transformation": "혁신 및 전환",
        "cost-optimization": "비용 최적화",
        "devops": "DevOps",
        "automation": "자동화",
        "monitoring-observability": "모니터링 및 관측성",
        "governance-risk-compliance": "거버넌스, 위험 및 규정 준수",
        "resilience": "복원력",
        "global-infrastructure": "글로벌 인프라",
        "application-security": "애플리케이션 보안",
        "machine-learning": "기계 학습",
        "lambda-based-applications": "Lambda 기반 애플리케이션",
        "identity-access-management": "자격 증명 및 액세스 관리",
        "devsecops": "DevSecOps",
        "network-infrastructure-security": "네트워크 및 인프라 보안",
        "training-certification": "교육 및 자격증",
        "event-driven-architecture": "이벤트 기반 아키텍처",
        "well-architected-framework": "Well-Architected Framework",
        "data-protection": "데이터 보호",
        "threat-detection-incident-response": "위협 탐지 및 사고 대응",
        "management-governance": "관리 및 거버넌스",
        "kubernetes": "Kubernetes",
        "responsible-ai": "책임 있는 AI",
        "partner-enablement": "파트너 지원",
        "edge-computing": "엣지 컴퓨팅",
        "amazon-builds-on-aws": "Amazon의 AWS 활용",
        "disaster-response-recovery": "재해 대응 및 복구",
        "customer-enablement": "고객 지원",
        "business-intelligence": "비즈니스 인텔리전스",
        "tech-for-impact": "사회적 영향을 위한 기술",
        "open-data": "오픈 데이터",
        "vmware": "VMware",
        "culture-of-security": "보안 문화",
        "microsoft-net": "Microsoft 및 .NET",
        "front-end-web-mobile": "프런트엔드 웹 및 모바일",
        "saas": "SaaS",
        "cryptography-and-post-quantum": "암호화 및 양자 내성",
        "digital-sovereignty": "디지털 주권",
        "workforce-development": "인력 개발",
        "zero-trust": "제로 트러스트",
        "sap": "SAP",
        "robotics": "로보틱스",
        "threat-intelligence": "위협 인텔리전스",
        "internet-of-things": "사물 인터넷",
        "sustainability": "지속 가능성",
        "oracle": "Oracle",
        "quantum-technologies": "양자 기술",
        "blockchain": "블록체인",
        "inclusion": "포용성",
        "privacy": "개인 정보 보호",
    },
    "feature": {
        "discussion": "토론형",
        "lecture-style": "강의형",
        "hands-on": "실습형",
        "aws-partners": "AWS 파트너",
        "peer-networking": "동료 네트워킹",
        "customer-story": "고객 사례",
        "community-led": "커뮤니티 주도",
        "self-paced": "자기 주도형",
    },
    "venue": {
        "various-locations": "여러 장소",
    },
}

LEVEL_LABELS: dict[int, dict[str, str]] = {
    100: {"en": "100 – Foundational", "ko": "100 – 기초"},
    200: {"en": "200 – Intermediate", "ko": "200 – 중급"},
    300: {"en": "300 – Advanced", "ko": "300 – 고급"},
    400: {"en": "400 – Expert", "ko": "400 – 전문가"},
    500: {"en": "500 – Distinguished", "ko": "500 – 최상급"},
}

_KOREAN_WEEKDAYS = "월화수목금토일"
_ENGLISH_WEEKDAYS = ("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun")
_ENGLISH_MONTHS = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")


def label(dimension: str, slug: str, english: str, lang: str) -> str:
    """The display name of a tag value. Korean falls back to the English name."""
    if lang == "ko":
        return KO.get(dimension, {}).get(slug, english)
    return english


def day_label(iso_date: str, lang: str) -> str:
    day = date.fromisoformat(iso_date)
    if lang == "ko":
        return f"{day.month}월 {day.day}일 ({_KOREAN_WEEKDAYS[day.weekday()]})"
    return f"{_ENGLISH_WEEKDAYS[day.weekday()]}, {_ENGLISH_MONTHS[day.month - 1]} {day.day}"
```

- [ ] **Step 4: 테스트가 통과하는지 확인한다**

Run: `uv run pytest tests/test_labels.py -q`
Expected: PASS. `10 passed`.

- [ ] **Step 5: 커밋한다**

```bash
git add src/reinvent/normalize/labels.py tests/test_labels.py
git commit -m "feat: add Korean display names for the catalog vocabulary" \
  -m "Claude-Session: <session-url>"
```

---

### Task 9: 목록 JSON과 세션 상세 JSON 쓰기

**Files:**
- Create: `src/reinvent/normalize/publish.py`
- Test: `tests/test_publish.py`

**Interfaces:**
- Consumes: `reinvent.normalize.model.Normalized`, `Session`, `SessionTime`, `Speaker`, `Video`; `reinvent.normalize.labels.LEVEL_LABELS`, `day_label`, `label`; `reinvent.text.lead`; `reinvent.store.LocalStore`
- Produces:
  - `LANGS = ("ko", "en")`
  - `pick(texts: dict[str, str | None], lang: str) -> str`
  - `index_entry(session: Session, lang: str) -> dict`
  - `build_facets(normalized: Normalized, lang: str) -> dict`
  - `session_detail(session: Session, has_transcript: bool) -> dict`
  - `publish_sessions(store: LocalStore, normalized: Normalized, *, now: datetime | None = None) -> None`
  - 쓰는 파일: `public/data/<연도>/index.ko.json`, `public/data/<연도>/index.en.json`, `public/data/<연도>/sessions/<key>.json`

배경: 형태는 설계 문서 4절을 따른다. 1단계에서는 한국어 제목과 요약이 아직 없으므로 한국어 값이 없으면 영어 값을 쓴다. `summary`, `detail`, `download`, `generated`는 `null`, `chapters`, `whatsNew`, `related`는 빈 배열로 둔다. 뒤 단계가 이 값을 채운다. `source.transcript`는 자막 색인(`raw/youtube/<연도>/captions/_index.json`)에 영상 ID가 있으면 `true`다.

- [ ] **Step 1: 실패하는 테스트를 쓴다**

`tests/test_publish.py`:

```python
from datetime import datetime, timezone

from reinvent.normalize.model import Normalized, Session, SessionTime, Speaker, Video
from reinvent.normalize.publish import build_facets, index_entry, pick, publish_sessions, session_detail
from reinvent.store import LocalStore

NOW = datetime(2026, 11, 18, 3, 0, tzinfo=timezone.utc)


def catalog_session():
    return Session(
        key="2026-ANT319", year=2026, code="ANT319",
        title={"en": "Tips for querying Apache Iceberg", "ko": None},
        abstract={"en": "Learn practical strategies. Walk away with a plan.", "ko": None},
        source_abstract="catalog", type="chalk-talk", level=300,
        topics=["analytics"], services=["amazon-redshift"], roles=["data-engineer"],
        industries=["financial-services"], interests=["cost-optimization"], features=["discussion"],
        times=[
            SessionTime("2026-11-30", "16:00", "17:00", "mgm-grand", "MGM Grand | Level 3 | Premier 311"),
            SessionTime("2026-12-02", "10:00", "11:00", "venetian", "Venetian | Level 2 | Titian 2204"),
        ],
        speakers=[Speaker("Nita Shah", "AWS", "Sr. WW SSA SQL Analytics")],
        new_launch=True,
    )


def video_session():
    return Session(
        key="2025-CMP307", year=2025, code="CMP307",
        title={"en": "Graviton", "ko": "그래비톤"},
        abstract={"en": "The abstract.", "ko": None},
        source_abstract="youtube-description", type="breakout-session", level=300, topics=["compute"],
        video=Video("vidCMP30700", "https://www.youtube.com/watch?v=vidCMP30700", 2649, "2025-12-07"),
    )


LABELS_2026 = {
    "type": {"chalk-talk": "Chalk talk"},
    "topic": {"analytics": "Analytics"},
    "service": {"amazon-redshift": "Amazon Redshift"},
    "role": {"data-engineer": "Data Engineer"},
    "industry": {"financial-services": "Financial Services"},
    "interest": {"cost-optimization": "Cost Optimization"},
    "feature": {"discussion": "Discussion"},
    "venue": {"mgm-grand": "MGM Grand", "venetian": "Venetian"},
}


def test_pick_falls_back_to_english():
    assert pick({"en": "Graviton", "ko": "그래비톤"}, "ko") == "그래비톤"
    assert pick({"en": "Graviton", "ko": None}, "ko") == "Graviton"
    assert pick({"en": None, "ko": None}, "en") == ""


def test_index_entry_for_a_catalog_session():
    assert index_entry(catalog_session(), "ko") == {
        "key": "2026-ANT319",
        "code": "ANT319",
        "title": "Tips for querying Apache Iceberg",
        "titleOriginal": "Tips for querying Apache Iceberg",
        "oneLine": "Learn practical strategies.",
        "type": "chalk-talk",
        "level": 300,
        "topics": ["analytics"],
        "services": ["amazon-redshift"],
        "roles": ["data-engineer"],
        "industries": ["financial-services"],
        "interests": ["cost-optimization"],
        "times": [
            {"date": "2026-11-30", "start": "16:00", "end": "17:00", "venue": "mgm-grand",
             "room": "MGM Grand | Level 3 | Premier 311"},
            {"date": "2026-12-02", "start": "10:00", "end": "11:00", "venue": "venetian",
             "room": "Venetian | Level 2 | Titian 2204"},
        ],
        "speakers": ["Nita Shah"],
        "video": None,
        "hasDetail": False,
        "newLaunch": True,
    }


def test_index_entry_for_a_video_session_uses_the_korean_title_when_present():
    entry = index_entry(video_session(), "ko")
    assert entry["title"] == "그래비톤"
    assert entry["titleOriginal"] == "Graviton"
    assert entry["video"] == {"id": "vidCMP30700", "durationSec": 2649}
    assert entry["times"] == [] and entry["speakers"] == []
    assert index_entry(video_session(), "en")["title"] == "Graviton"


def test_facets_list_used_values_with_names_in_the_language():
    normalized = Normalized(2026, [catalog_session()], LABELS_2026)
    korean = build_facets(normalized, "ko")
    assert sorted(korean) == ["day", "industry", "interest", "level", "role", "service", "topic", "type", "venue"]
    assert korean["topic"] == [{"id": "analytics", "label": "분석"}]
    assert korean["service"] == [{"id": "amazon-redshift", "label": "Amazon Redshift"}]
    assert korean["type"] == [{"id": "chalk-talk", "label": "초크 토크"}]
    assert korean["level"] == [{"id": 300, "label": "300 – 고급"}]
    assert korean["venue"] == [{"id": "mgm-grand", "label": "MGM Grand"}, {"id": "venetian", "label": "Venetian"}]
    assert korean["day"] == [
        {"id": "2026-11-30", "label": "11월 30일 (월)"},
        {"id": "2026-12-02", "label": "12월 2일 (수)"},
    ]
    english = build_facets(normalized, "en")
    assert english["topic"] == [{"id": "analytics", "label": "Analytics"}]
    assert english["day"][0] == {"id": "2026-11-30", "label": "Mon, Nov 30"}


def test_session_detail_shape():
    detail = session_detail(video_session(), has_transcript=True)
    assert detail == {
        "key": "2025-CMP307",
        "year": 2025,
        "code": "CMP307",
        "title": {"ko": "그래비톤", "en": "Graviton"},
        "abstract": {"ko": "The abstract.", "en": "The abstract."},
        "type": "breakout-session",
        "level": 300,
        "tags": {"topics": ["compute"], "services": [], "roles": [], "industries": [], "interests": []},
        "speakers": [],
        "times": [],
        "video": {"id": "vidCMP30700", "url": "https://www.youtube.com/watch?v=vidCMP30700",
                  "durationSec": 2649, "publishedAt": "2025-12-07"},
        "summary": None,
        "detail": None,
        "chapters": [],
        "whatsNew": [],
        "related": [],
        "download": None,
        "source": {"abstract": "youtube-description", "transcript": True},
        "generated": None,
    }
    catalog = session_detail(catalog_session(), has_transcript=False)
    assert catalog["speakers"] == [{"name": "Nita Shah", "company": "AWS", "title": "Sr. WW SSA SQL Analytics"}]
    assert catalog["video"] is None
    assert catalog["source"] == {"abstract": "catalog", "transcript": False}


def test_publish_writes_both_indexes_and_one_file_per_session(tmp_path):
    store = LocalStore(tmp_path)
    store.write_json("raw/youtube/2025/captions/_index.json", {"vidCMP30700": {"lang": "en", "asr": False, "events": 9}})
    other = video_session()
    other.key, other.code, other.video = "2025-yt-vidNOCAP000", None, Video("vidNOCAP000", "u", 60, "2025-12-08")
    publish_sessions(store, Normalized(2025, [video_session(), other], {"type": {"breakout-session": "Breakout session"},
                                                                         "topic": {"compute": "Compute"}}), now=NOW)

    korean = store.read_json("public/data/2025/index.ko.json")
    assert (korean["year"], korean["lang"], korean["generatedAt"]) == (2025, "ko", "2026-11-18T03:00:00+00:00")
    assert [s["key"] for s in korean["sessions"]] == ["2025-CMP307", "2025-yt-vidNOCAP000"]
    assert korean["facets"]["topic"] == [{"id": "compute", "label": "컴퓨팅"}]
    assert store.read_json("public/data/2025/index.en.json")["lang"] == "en"
    assert store.read_json("public/data/2025/sessions/2025-CMP307.json")["source"]["transcript"] is True
    assert store.read_json("public/data/2025/sessions/2025-yt-vidNOCAP000.json")["source"]["transcript"] is False
    assert store.list("public/data/2025") == [
        "public/data/2025/index.en.json",
        "public/data/2025/index.ko.json",
        "public/data/2025/sessions/2025-CMP307.json",
        "public/data/2025/sessions/2025-yt-vidNOCAP000.json",
    ]
```

- [ ] **Step 2: 테스트가 실패하는지 확인한다**

Run: `uv run pytest tests/test_publish.py -q`
Expected: FAIL. `ModuleNotFoundError: No module named 'reinvent.normalize.publish'`.

- [ ] **Step 3: 구현한다**

`src/reinvent/normalize/publish.py`:

```python
from __future__ import annotations

from dataclasses import asdict
from datetime import datetime, timezone

from reinvent.normalize.labels import LEVEL_LABELS, day_label, label
from reinvent.normalize.model import Normalized, Session, SessionTime
from reinvent.store import LocalStore
from reinvent.text import lead

LANGS = ("ko", "en")

# facet name in the index -> (Session attribute, label dimension)
_LIST_FACETS = (
    ("topic", "topics", "topic"),
    ("service", "services", "service"),
    ("role", "roles", "role"),
    ("industry", "industries", "industry"),
    ("interest", "interests", "interest"),
)


def pick(texts: dict[str, str | None], lang: str) -> str:
    """The text in the language, or the English text when that language is not written yet."""
    return texts.get(lang) or texts.get("en") or ""


def _time(slot: SessionTime) -> dict:
    return {"date": slot.date, "start": slot.start, "end": slot.end, "venue": slot.venue, "room": slot.room}


def index_entry(session: Session, lang: str) -> dict:
    return {
        "key": session.key,
        "code": session.code,
        "title": pick(session.title, lang),
        "titleOriginal": session.title.get("en") or "",
        "oneLine": lead(pick(session.abstract, lang)),
        "type": session.type,
        "level": session.level,
        "topics": session.topics,
        "services": session.services,
        "roles": session.roles,
        "industries": session.industries,
        "interests": session.interests,
        "times": [_time(slot) for slot in session.times],
        "speakers": [speaker.name for speaker in session.speakers],
        "video": {"id": session.video.id, "durationSec": session.video.duration_sec} if session.video else None,
        "hasDetail": False,
        "newLaunch": session.new_launch,
    }


def build_facets(normalized: Normalized, lang: str) -> dict:
    """The values each filter offers, with display names in one language."""
    sessions = normalized.sessions

    def options(dimension: str, used: set[str]) -> list[dict]:
        english = normalized.labels.get(dimension, {})
        rows = [{"id": slug, "label": label(dimension, slug, english.get(slug, slug), lang)} for slug in used]
        return sorted(rows, key=lambda row: (row["label"].casefold(), row["id"]))

    facets: dict[str, list[dict]] = {
        name: options(dimension, {value for session in sessions for value in getattr(session, attribute)})
        for name, attribute, dimension in _LIST_FACETS
    }
    facets["type"] = options("type", {session.type for session in sessions if session.type})
    facets["venue"] = options("venue", {slot.venue for session in sessions for slot in session.times if slot.venue})
    facets["level"] = [
        {"id": level, "label": LEVEL_LABELS[level][lang]}
        for level in sorted({session.level for session in sessions if session.level in LEVEL_LABELS})
    ]
    facets["day"] = [
        {"id": day, "label": day_label(day, lang)}
        for day in sorted({slot.date for session in sessions for slot in session.times})
    ]
    return facets


def session_detail(session: Session, has_transcript: bool) -> dict:
    video = session.video
    return {
        "key": session.key,
        "year": session.year,
        "code": session.code,
        "title": {lang: pick(session.title, lang) for lang in LANGS},
        "abstract": {lang: pick(session.abstract, lang) for lang in LANGS},
        "type": session.type,
        "level": session.level,
        "tags": {
            "topics": session.topics,
            "services": session.services,
            "roles": session.roles,
            "industries": session.industries,
            "interests": session.interests,
        },
        "speakers": [asdict(speaker) for speaker in session.speakers],
        "times": [_time(slot) for slot in session.times],
        "video": {
            "id": video.id,
            "url": video.url,
            "durationSec": video.duration_sec,
            "publishedAt": video.published_at,
        } if video else None,
        "summary": None,
        "detail": None,
        "chapters": [],
        "whatsNew": [],
        "related": [],
        "download": None,
        "source": {"abstract": session.source_abstract, "transcript": has_transcript},
        "generated": None,
    }


def publish_sessions(store: LocalStore, normalized: Normalized, *, now: datetime | None = None) -> None:
    """Write the two index files and one detail file per session under public/data/<year>/."""
    year = normalized.year
    generated_at = (now or datetime.now(timezone.utc)).isoformat(timespec="seconds")
    caption_index = f"raw/youtube/{year}/captions/_index.json"
    captioned = set(store.read_json(caption_index)) if store.exists(caption_index) else set()

    for lang in LANGS:
        store.write_json(f"public/data/{year}/index.{lang}.json", {
            "year": year,
            "lang": lang,
            "generatedAt": generated_at,
            "facets": build_facets(normalized, lang),
            "sessions": [index_entry(session, lang) for session in normalized.sessions],
        })
    for session in normalized.sessions:
        has_transcript = session.video is not None and session.video.id in captioned
        store.write_json(f"public/data/{year}/sessions/{session.key}.json", session_detail(session, has_transcript))
```

- [ ] **Step 4: 테스트가 통과하는지 확인한다**

Run: `uv run pytest tests/test_publish.py -q`
Expected: PASS. `6 passed`.

- [ ] **Step 5: 커밋한다**

```bash
git add src/reinvent/normalize/publish.py tests/test_publish.py
git commit -m "feat: write the session index and one detail file per session" \
  -m "Claude-Session: <session-url>"
```

---

### Task 10: What's New 공개 JSON

**Files:**
- Create: `src/reinvent/normalize/whatsnew.py`
- Test: `tests/test_normalize_whatsnew.py`

**Interfaces:**
- Consumes: Task 4의 `collect_whatsnew` 반환 형태; `reinvent.text.clean_text`, `lead`; `reinvent.store.LocalStore`
- Produces:
  - `CATEGORY_LABELS: dict[str, dict[str, str]]`
  - `category_label(slug: str) -> dict[str, str]`
  - `build_whatsnew(raw: dict) -> dict`
  - `publish_whatsnew(store: LocalStore, raw: dict) -> dict`: `public/data/whatsnew/<연도>.json`을 쓰고 쓴 내용을 돌려준다
  - 공개 형태: `{"year", "range": {"from", "to"}, "categories": [{"id", "label": {"ko", "en"}, "count"}], "items": [{"id", "date", "url", "title": {"ko", "en"}, "summary": {"ko", "en"}, "categories": [str], "products": [str], "sessions": []}]}`

배경: 형태는 설계 문서 4절을 따른다. 카테고리는 원본의 분류 태그를 그대로 쓴다. 2025 기간에는 30종이 나왔고, 분류 태그가 없는 공지(2025 8건, 2026 43건)는 `other`로 둔다. 1단계에서는 한국어 제목과 요약이 아직 없으므로 두 언어 모두 영어 값을 넣고, 세션 매핑(`sessions`)은 빈 배열로 둔다. 뒤 단계가 채운다. 항목 ID는 원본 ID의 `#` 뒤쪽이다.

- [ ] **Step 1: 실패하는 테스트를 쓴다**

`tests/test_normalize_whatsnew.py`:

```python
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
```

- [ ] **Step 2: 테스트가 실패하는지 확인한다**

Run: `uv run pytest tests/test_normalize_whatsnew.py -q`
Expected: FAIL. `ModuleNotFoundError: No module named 'reinvent.normalize.whatsnew'`.

- [ ] **Step 3: 구현한다**

`src/reinvent/normalize/whatsnew.py`:

```python
from __future__ import annotations

from reinvent.store import LocalStore
from reinvent.text import clean_text, lead

# Category tags of the What's New feed -> display names.
CATEGORY_LABELS: dict[str, dict[str, str]] = {
    "analytics": {"ko": "분석", "en": "Analytics"},
    "application-services": {"ko": "애플리케이션 서비스", "en": "Application Services"},
    "applications": {"ko": "애플리케이션", "en": "Applications"},
    "artificial-intelligence": {"ko": "인공 지능", "en": "Artificial Intelligence"},
    "aws-marketplace-and-partners": {"ko": "AWS Marketplace 및 파트너", "en": "AWS Marketplace and Partners"},
    "business-productivity": {"ko": "비즈니스 생산성", "en": "Business Productivity"},
    "compute": {"ko": "컴퓨팅", "en": "Compute"},
    "contact-center": {"ko": "고객 센터", "en": "Contact Center"},
    "containers": {"ko": "컨테이너", "en": "Containers"},
    "cost-management": {"ko": "비용 관리", "en": "Cost Management"},
    "customer-enablement": {"ko": "고객 지원", "en": "Customer Enablement"},
    "databases": {"ko": "데이터베이스", "en": "Databases"},
    "desktop-and-app-streaming": {"ko": "데스크톱 및 앱 스트리밍", "en": "Desktop and App Streaming"},
    "developer-tools": {"ko": "개발자 도구", "en": "Developer Tools"},
    "front-end-web-mobile": {"ko": "프런트엔드 웹 및 모바일", "en": "Front-End Web and Mobile"},
    "game-development": {"ko": "게임 개발", "en": "Game Development"},
    "global-infrastructure": {"ko": "글로벌 인프라", "en": "Global Infrastructure"},
    "internet-of-things": {"ko": "사물 인터넷", "en": "Internet of Things"},
    "management-and-governance": {"ko": "관리 및 거버넌스", "en": "Management and Governance"},
    "management-tools": {"ko": "관리 도구", "en": "Management Tools"},
    "media-services": {"ko": "미디어 서비스", "en": "Media Services"},
    "messaging": {"ko": "메시징", "en": "Messaging"},
    "migration": {"ko": "마이그레이션", "en": "Migration"},
    "networking": {"ko": "네트워킹", "en": "Networking"},
    "networking-and-content-delivery": {"ko": "네트워킹 및 콘텐츠 전송", "en": "Networking and Content Delivery"},
    "partner-network": {"ko": "파트너 네트워크", "en": "Partner Network"},
    "quantum-technologies": {"ko": "양자 기술", "en": "Quantum Technologies"},
    "security-identity-and-compliance": {"ko": "보안, 자격 증명 및 규정 준수", "en": "Security, Identity and Compliance"},
    "serverless": {"ko": "서버리스", "en": "Serverless"},
    "storage": {"ko": "스토리지", "en": "Storage"},
    "other": {"ko": "기타", "en": "Other"},
}


def category_label(slug: str) -> dict[str, str]:
    known = CATEGORY_LABELS.get(slug)
    if known:
        return known
    english = slug.replace("-", " ").capitalize()
    return {"ko": english, "en": english}


def build_whatsnew(raw: dict) -> dict:
    """The published What's New file: items by category, without session mapping yet."""
    counts: dict[str, int] = {}
    items: list[dict] = []
    for entry in raw["items"]:
        categories = entry["categories"] or ["other"]
        for category in categories:
            counts[category] = counts.get(category, 0) + 1
        summary = lead(clean_text(entry["bodyHtml"]), sentences=2, limit=300)
        items.append({
            "id": entry["id"].split("#")[-1],
            "date": entry["date"],
            "url": entry["url"],
            "title": {"ko": entry["title"], "en": entry["title"]},
            "summary": {"ko": summary, "en": summary},
            "categories": categories,
            "products": entry["products"],
            "sessions": [],
        })
    categories = [
        {"id": slug, "label": category_label(slug), "count": counts[slug]}
        for slug in sorted(counts, key=lambda slug: (-counts[slug], slug))
    ]
    return {
        "year": raw["year"],
        "range": {"from": raw["from"], "to": raw["to"]},
        "categories": categories,
        "items": items,
    }


def publish_whatsnew(store: LocalStore, raw: dict) -> dict:
    public = build_whatsnew(raw)
    store.write_json(f"public/data/whatsnew/{raw['year']}.json", public)
    return public
```

- [ ] **Step 4: 테스트가 통과하는지 확인한다**

Run: `uv run pytest tests/test_normalize_whatsnew.py -q`
Expected: PASS. `3 passed`.

- [ ] **Step 5: 커밋한다**

```bash
git add src/reinvent/normalize/whatsnew.py tests/test_normalize_whatsnew.py
git commit -m "feat: write the What's New file grouped by category" \
  -m "Claude-Session: <session-url>"
```

---

### Task 11: 명령줄, 실제 수집, 안내문

**Files:**
- Create: `src/reinvent/cli.py`, `src/reinvent/__main__.py`, `README.md`
- Test: `tests/test_cli.py`

**Interfaces:**
- Consumes: 앞 과업의 `collect_videos`, `collect_sessions`, `collect_whatsnew`, `import_captions`, `normalize_catalog`, `normalize_videos`, `publish_sessions`, `publish_whatsnew`, `LocalStore`, `config`
- Produces:
  - `reinvent.cli.main(argv: list[str] | None = None) -> int`
  - 명령: `collect-youtube`, `collect-catalog`, `collect-whatsnew`, `import-captions <경로>`, `build`, `build-whatsnew`. 모두 `--year`가 필요하고, 공통 인자 `--data-dir`(기본 `data`)은 명령 이름 앞에 둔다.
  - 원본 키: `raw/youtube/<연도>/videos.json`, `raw/catalog/<연도>/sessions-<UTC 날짜>.json`, `raw/whatsnew/<연도>.json`

배경: `build`는 그 연도의 카탈로그 스냅샷이 있으면 가장 최근 것을 쓰고, 없으면 영상 목록을 쓴다. 2026 영상을 카탈로그 세션에 붙이는 일은 뒤 단계에서 한다. 오류는 `error: <설명>` 한 줄로 알리고 종료 코드 1을 돌려준다.

- [ ] **Step 1: 실패하는 테스트를 쓴다**

`tests/test_cli.py`:

```python
import json
import zipfile

from reinvent.cli import main
from reinvent.store import LocalStore

CATALOG_ITEM = {
    "code": "ANT319-R",
    "title": "Tips for querying Apache Iceberg",
    "abstract": "Learn practical strategies.",
    "type": "Chalk talk",
    "times": [{"date": "2026-11-30", "startTime": "16:00", "endTime": "17:00", "room": "MGM Grand | Level 3"}],
    "attributevalues": [{"attribute_id": "Topic", "value": "Analytics"}],
    "participants": [],
}

VIDEOS = {"year": 2025, "videos": [{
    "id": "vidCMP30700",
    "url": "https://www.youtube.com/watch?v=vidCMP30700",
    "title": "AWS re:Invent 2025 - Graviton (CMP307)",
    "description": "The abstract.\n\nLearn more:\n",
    "publishedAt": "2025-12-07T11:28:32Z",
    "durationSec": 2649,
    "hasCaption": True,
    "viewCount": 10,
    "playlists": ["AWS re:Invent 2025 - Compute"],
}]}

WHATSNEW = {"year": 2025, "from": "2025-11-01", "to": "2025-12-05", "fetchedAt": "x", "items": [{
    "id": "whats-new-v2#launch-a", "date": "2025-11-20", "postedAt": "2025-11-20T17:00:00Z",
    "title": "Headline", "url": "https://aws.amazon.com/x", "bodyHtml": "<p>Body.</p>",
    "products": ["amazon-eks"], "categories": ["containers"],
}]}


def run(tmp_path, *args):
    return main(["--data-dir", str(tmp_path), *args])


def test_build_uses_the_latest_catalog_snapshot(tmp_path, capsys):
    store = LocalStore(tmp_path)
    store.write_json("raw/catalog/2026/sessions-2026-11-17.json", {"total": 0, "items": []})
    store.write_json("raw/catalog/2026/sessions-2026-11-18.json", {"total": 1, "items": [CATALOG_ITEM]})
    assert run(tmp_path, "build", "--year", "2026") == 0
    assert "sessions: 1" in capsys.readouterr().out
    index = store.read_json("public/data/2026/index.ko.json")
    assert [s["key"] for s in index["sessions"]] == ["2026-ANT319"]
    assert store.exists("public/data/2026/sessions/2026-ANT319.json")


def test_build_falls_back_to_videos(tmp_path):
    store = LocalStore(tmp_path)
    store.write_json("raw/youtube/2025/videos.json", VIDEOS)
    assert run(tmp_path, "build", "--year", "2025") == 0
    assert store.read_json("public/data/2025/sessions/2025-CMP307.json")["video"]["id"] == "vidCMP30700"


def test_build_without_raw_data_fails_with_a_message(tmp_path, capsys):
    assert run(tmp_path, "build", "--year", "2025") == 1
    assert "error: no raw data for 2025" in capsys.readouterr().err


def test_import_captions_reports_counts(tmp_path, capsys):
    store = LocalStore(tmp_path)
    store.write_json("raw/youtube/2025/videos.json", VIDEOS)
    bundle = tmp_path / "captions-2025.zip"
    with zipfile.ZipFile(bundle, "w") as archive:
        archive.writestr("vidCMP30700.en.json3", json.dumps({"events": [{"segs": [{"utf8": "hello"}]}]}))
    assert run(tmp_path, "import-captions", "--year", "2025", str(bundle)) == 0
    assert "imported: 1" in capsys.readouterr().out
    assert store.exists("raw/youtube/2025/captions/vidCMP30700.json3")
    assert run(tmp_path, "build", "--year", "2025") == 0
    assert store.read_json("public/data/2025/sessions/2025-CMP307.json")["source"]["transcript"] is True


def test_import_captions_needs_the_video_list(tmp_path, capsys):
    assert run(tmp_path, "import-captions", "--year", "2025", str(tmp_path)) == 1
    assert "collect-youtube" in capsys.readouterr().err


def test_build_whatsnew(tmp_path, capsys):
    store = LocalStore(tmp_path)
    store.write_json("raw/whatsnew/2025.json", WHATSNEW)
    assert run(tmp_path, "build-whatsnew", "--year", "2025") == 0
    assert "what's new items: 1 in 1 categories" in capsys.readouterr().out
    assert store.read_json("public/data/whatsnew/2025.json")["items"][0]["id"] == "launch-a"
    assert run(tmp_path, "build-whatsnew", "--year", "2026") == 1
```

- [ ] **Step 2: 테스트가 실패하는지 확인한다**

Run: `uv run pytest tests/test_cli.py -q`
Expected: FAIL. `ModuleNotFoundError: No module named 'reinvent.cli'`.

- [ ] **Step 3: 구현한다**

`src/reinvent/cli.py`:

```python
from __future__ import annotations

import argparse
import sys
from datetime import datetime, timezone
from pathlib import Path

import httpx

from reinvent import config
from reinvent.captions import import_captions
from reinvent.collectors.catalog import collect_sessions
from reinvent.collectors.whatsnew import collect_whatsnew
from reinvent.collectors.youtube import collect_videos
from reinvent.errors import ReinventError
from reinvent.normalize.catalog import normalize_catalog
from reinvent.normalize.publish import publish_sessions
from reinvent.normalize.whatsnew import publish_whatsnew
from reinvent.normalize.youtube import normalize_videos
from reinvent.store import LocalStore


def videos_key(year: int) -> str:
    return f"raw/youtube/{year}/videos.json"


def whatsnew_key(year: int) -> str:
    return f"raw/whatsnew/{year}.json"


def catalog_prefix(year: int) -> str:
    return f"raw/catalog/{year}"


def collect_youtube(store: LocalStore, args: argparse.Namespace) -> None:
    with httpx.Client(timeout=30) as client:
        raw = collect_videos(client, config.youtube_api_key(), config.YOUTUBE_CHANNEL_ID, args.year)
    store.write_json(videos_key(args.year), raw)
    print(f"videos: {len(raw['videos'])} in {len(raw['playlists'])} playlists")


def collect_catalog(store: LocalStore, args: argparse.Namespace) -> None:
    profile, widget = config.catalog_ids(args.year)
    with httpx.Client(timeout=40) as client:
        raw = collect_sessions(client, profile, widget)
    today = datetime.now(timezone.utc).date().isoformat()
    store.write_json(f"{catalog_prefix(args.year)}/sessions-{today}.json", raw)
    print(f"catalog sessions: {raw['total']}")


def collect_whats_new(store: LocalStore, args: argparse.Namespace) -> None:
    event = config.event(args.year)
    with httpx.Client(timeout=40) as client:
        raw = collect_whatsnew(client, args.year, event.whatsnew_from, event.end)
    store.write_json(whatsnew_key(args.year), raw)
    print(f"what's new items: {len(raw['items'])}")


def import_caption_bundle(store: LocalStore, args: argparse.Namespace) -> None:
    key = videos_key(args.year)
    if not store.exists(key):
        raise ReinventError(f"{key} is missing: run collect-youtube --year {args.year} first")
    valid_ids = {video["id"] for video in store.read_json(key)["videos"]}
    result = import_captions(Path(args.source), store, args.year, valid_ids)
    print(
        f"imported: {len(result.imported)}  invalid files: {len(result.invalid)}  "
        f"unknown videos: {len(result.unknown)}  still missing: {len(result.missing)}"
    )


def build(store: LocalStore, args: argparse.Namespace) -> None:
    year = args.year
    snapshots = [key for key in store.list(catalog_prefix(year)) if key.rsplit("/", 1)[-1].startswith("sessions-")]
    if snapshots:
        normalized = normalize_catalog(store.read_json(snapshots[-1])["items"], year)
    elif store.exists(videos_key(year)):
        normalized = normalize_videos(store.read_json(videos_key(year)), year)
    else:
        raise ReinventError(f"no raw data for {year}: run a collect command first")
    publish_sessions(store, normalized)
    print(f"sessions: {len(normalized.sessions)}")


def build_whats_new(store: LocalStore, args: argparse.Namespace) -> None:
    key = whatsnew_key(args.year)
    if not store.exists(key):
        raise ReinventError(f"{key} is missing: run collect-whatsnew --year {args.year} first")
    public = publish_whatsnew(store, store.read_json(key))
    print(f"what's new items: {len(public['items'])} in {len(public['categories'])} categories")


COMMANDS = {
    "collect-youtube": collect_youtube,
    "collect-catalog": collect_catalog,
    "collect-whatsnew": collect_whats_new,
    "import-captions": import_caption_bundle,
    "build": build,
    "build-whatsnew": build_whats_new,
}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="reinvent", description="Collect and normalize re:Invent data.")
    parser.add_argument("--data-dir", default="data", help="local mirror of the bucket (default: data)")
    commands = parser.add_subparsers(dest="command", required=True)
    for name, handler in COMMANDS.items():
        command = commands.add_parser(name)
        command.add_argument("--year", type=int, required=True)
        if name == "import-captions":
            command.add_argument("source", help="a folder, .zip or .tar.gz of caption files")
        command.set_defaults(handler=handler)
    args = parser.parse_args(argv)
    try:
        args.handler(LocalStore(args.data_dir), args)
    except ReinventError as error:
        print(f"error: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
```

`src/reinvent/__main__.py`:

```python
from reinvent.cli import main

raise SystemExit(main())
```

- [ ] **Step 4: 테스트가 통과하는지 확인한다**

Run: `uv run pytest -q`
Expected: PASS. 전체 `133 passed`.

- [ ] **Step 5: 실제 원본을 받는다**

카탈로그는 하루 한 번만 받는다. `data/raw/catalog/2026/`에 오늘 날짜 파일이 이미 있으면 `collect-catalog`는 건너뛴다.

```bash
uv run reinvent collect-youtube --year 2025
uv run reinvent collect-catalog --year 2026
uv run reinvent collect-whatsnew --year 2025
uv run reinvent collect-whatsnew --year 2026
```

Expected (2026-11-18 기준, 숫자는 조금 달라질 수 있다):

```
videos: 1027 in 34 playlists
catalog sessions: 2605
what's new items: 466
what's new items: 188
```

2026 What's New는 날마다 늘어난다. `videos`가 1,000보다 적거나 `catalog sessions`가 2,000보다 적으면 멈추고 원인을 보고한다.

- [ ] **Step 6: 공개 JSON을 만들고 확인한다**

```bash
uv run reinvent build --year 2025
uv run reinvent build --year 2026
uv run reinvent build-whatsnew --year 2025
uv run reinvent build-whatsnew --year 2026
```

Expected:

```
sessions: 1027
sessions: 1975
what's new items: 466 in 31 categories
what's new items: 188 in 24 categories
```

카테고리 수에는 분류 태그가 없는 공지를 모은 `other`가 들어 있다. 이어서 내용을 확인한다.

```bash
uv run python - <<'EOF'
import json
from pathlib import Path

for year in (2025, 2026):
    index = json.loads(Path(f"data/public/data/{year}/index.ko.json").read_text())
    sessions = index["sessions"]
    details = len(list(Path(f"data/public/data/{year}/sessions").glob("*.json")))
    print(year, "sessions", len(sessions), "detail files", details,
          "with code", sum(1 for s in sessions if s["code"]),
          "with video", sum(1 for s in sessions if s["video"]),
          "with times", sum(1 for s in sessions if s["times"]),
          "facets", {name: len(values) for name, values in index["facets"].items()})
    assert len(sessions) == details == len({s["key"] for s in sessions})
EOF
```

Expected: 2025는 `with code 943`, `with video 1027`, `with times 0`. 2026은 `with video 0`, `with times 1975`, `facets`에 `topic 18`, `role 19`, `industry 17`, `venue`와 `day` 값이 있다. 두 연도 모두 `sessions`와 `detail files` 수가 같다.

- [ ] **Step 7: 안내문을 쓴다**

`README.md`:

````markdown
# my-reinvent

AWS re:Invent 2025와 2026의 세션, 영상, What's New를 한곳에서 찾고 읽는 사이트를 만드는 저장소다. 설계는 `docs/superpowers/specs/2026-11-18-my-reinvent-design.md`에 있다.

## 구성

| 경로 | 내용 |
|---|---|
| `src/reinvent/collectors/` | YouTube 메타데이터, 세션 카탈로그, What's New 수집기 |
| `src/reinvent/captions.py` | PC에서 받은 자막 묶음 가져오기 |
| `src/reinvent/normalize/` | 원본을 세션 모델로 바꾸고 공개 JSON을 쓴다 |
| `tools/pc-captions/` | PC에서 자막을 받는 스크립트와 안내문 |
| `docs/runbooks/` | 운영 절차 |
| `data/` | 버킷 구조를 본뜬 로컬 폴더. git이 추적하지 않는다 |

## 준비

- Python 3.12와 `uv`
- `~/.config/my-reinvent/youtube_api_key`: YouTube Data API 키
- `~/.config/my-reinvent/catalog.json`: 카탈로그 접근 값. 없거나 바뀌었으면 `docs/runbooks/catalog-access-values.md`를 따른다.

키와 접근 값은 저장소에 넣지 않는다.

```bash
uv sync
uv run pytest -q
```

## 명령

```bash
uv run reinvent collect-youtube --year 2025     # 영상 목록과 설명문
uv run reinvent collect-catalog --year 2026     # 세션 카탈로그. 하루 한 번만 실행한다
uv run reinvent collect-whatsnew --year 2026    # 11월 1일부터 행사 종료일까지의 What's New
uv run reinvent import-captions --year 2025 data/inbox/captions-2025.zip
uv run reinvent build --year 2026               # 목록 JSON과 세션 상세 JSON
uv run reinvent build-whatsnew --year 2026      # What's New JSON
```

## 데이터 위치

| 경로 | 내용 |
|---|---|
| `data/raw/` | 받은 원본. 공개하지 않는다 |
| `data/work/` | 생성 중간 산출물. 공개하지 않는다 |
| `data/public/` | 사이트가 읽는 JSON |
| `data/inbox/` | PC에서 받은 자막 묶음을 올리는 곳 |

## 자막

이 서버에서는 YouTube가 자막 요청을 막는다. `tools/pc-captions/README.md`의 순서대로 PC에서 받아 `data/inbox/`에 올린 뒤 `import-captions`를 실행한다.
````

- [ ] **Step 8: 커밋한다**

```bash
git add src/reinvent/cli.py src/reinvent/__main__.py tests/test_cli.py README.md
git status --short
git commit -m "feat: add the command line and the repository guide" \
  -m "Claude-Session: <session-url>"
```

`git status --short`에 `data/`의 파일이 보이면 커밋하지 말고 `.gitignore`를 확인한다.

---

## 1단계가 끝났을 때

- `uv run pytest -q`가 전부 통과한다.
- `data/raw/`에 2025 영상 목록, 2026 카탈로그 스냅샷, 두 해의 What's New가 있다.
- `data/public/data/2025/`, `data/public/data/2026/`에 두 언어의 목록과 세션별 상세 파일이, `data/public/data/whatsnew/`에 두 해의 파일이 있다.
- 사용자가 `data/inbox/captions-2025.zip`을 올리면 `import-captions`와 `build`로 `source.transcript`가 채워진다.

## 뒤 단계로 넘기는 것

- 한 줄 소개, 간단한 요약, 상세 정리 생성(3단계와 4단계). 세션 제목은 번역하지 않는다.
- What's New의 한국어 제목과 요약, 세션 매핑, 분류 태그가 없는 공지의 분류(4단계).
- 2025 영상의 역할, 산업, 관심 분야, 서비스 태그(4단계에서 대본으로 분류).
- 2026 영상을 카탈로그 세션에 붙이기, 자막을 문단으로 바꾸기(4단계와 6단계).
- 카탈로그에서 사라진 세션의 상세 파일 정리, S3 올리기(2단계).

## 검토에서 뒤 단계로 넘긴 것

1단계 실행 중 과업별 검토와 브랜치 전체 검토가 "지금은 막지 않는다"고 분류한 항목이다. 해당 단계의 계획을 쓸 때 반영한다.

2단계(배포와 무인 실행 전):

- 수집 실패 가운데 JSON이 아닌 본문과 빠진 키는 아직 traceback으로 나온다. 한 줄 오류로 바꾼다. 네트워크 오류는 처리했다.
- 이전 원본보다 크게 줄면 저장하지 않는 검사를 넣는다. 카탈로그 Job은 재시도를 끈다. 하루 한 번 보호 장치는 성공한 날만 막는다.
- 컨테이너 이미지에 tzdata가 있어야 한다. 없으면 모든 명령이 실패한다.
- 잘못된 `catalog.json`은 `ConfigError`로 알린다. `LocalStore`가 만드는 파일 권한(0600)을 다른 계정이 읽어야 하는지 확인한다. 저장 키 이름을 한 모듈로 모은다.
- 실제 응답 표본을 `tests/fixtures/`에 두고(설계 12절), 수집 명령 핸들러의 테스트를 더한다.

3단계(화면과 2026 초록 요약):

- `build`는 `public/`을 원본에서 매번 다시 쓴다. 생성한 글은 `work/`에 두고 `build`가 합치게 해야 카탈로그를 갱신해도 지워지지 않는다.
- 분류 태그가 없는 What's New 공지(2026은 192건 중 43건)를 화면 전에 분류하려면 원본에 태그 전체를 남겨야 한다.
- 카탈로그 반복 묶음은 첫 항목의 제목과 초록만 쓴다. 날짜별 행사 서비스는 초록이 날마다 다르다.
- 주제가 없는 2026 세션이 55개다. 스폰서 세션 11개는 `SponsorSessionPrimaryTopic`으로 채울 수 있다. `Walkuponlysession`과 `AdditionalTags`는 지금 버린다.
- `titleOriginal`은 `title`과 항상 같다. 설계와 함께 정리할지 정한다.
- "Entrepreneur (Founder/Co-Founder)"의 한국어 이름 "창업자"가 적절한지 확인한다.

4단계(2025 내용 생성과 매핑):

- What's New의 제품 식별자와 카탈로그의 서비스 식별자는 93개 중 50개만 그대로 맞는다(EC2, EKS, S3 등은 다르다). 별칭이 필요하다.
- 2025 초록 3개에 채널의 홍보 링크 줄이 남아 있다.
- 자막 가져오기는 사람이 만든 비영어 자막을 영어 자동 자막보다 앞세우고, 나중 묶음의 자동 자막이 먼저 가져온 수동 자막을 덮을 수 있다. 묶음 크기 제한이 없다.

6단계(2026 영상):

- 코드가 겹친 영상은 `code`를 유지한 채 키가 `yt-`로 시작한다. 코드로 카탈로그 세션에 붙일 때 두 번 붙지 않게 한다.

