# 3단계 구현 계획: 화면과 2026 초록 요약

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 세션 목록과 상세, What's New, 내 일정 화면을 만들고, 2026 세션의 한국어 한 줄 소개와 요약, What's New의 한국어 제목과 요약, 2025 영상 썸네일을 미리 만들어 둔다.

**Architecture:** 화면은 서버가 틀만 그리고, 브라우저가 같은 주소의 `/data/*`에서 미리 만든 JSON을 받아 그린다. 웹 서버는 상태가 없고 S3를 직접 읽지 않는다. 생성한 글은 Python 파이프라인이 `work/`에 쓰고 `build`가 `public/`에 합친다. CloudFront가 보안 응답 헤더를 붙이고 요청 로그를 남긴다.

**Tech Stack:** Next.js 16.4.6(App Router), React 19.3, TypeScript, vitest, react-markdown 10, remark-gfm 4, pretendard 1.3.9. Python 3.12, uv, httpx, pytest, anthropic[bedrock] 2.x. Terraform AWS provider `~> 6.73`.

**Spec:** `docs/superpowers/specs/2026-11-18-my-reinvent-design.md` (4절 저장 구조, 6.2절, 6.3절, 7절, 8절, 10절, 12절)

**화면 기준:** `docs/design/prototype/` (사용자가 2026-11-18에 확정한 홈과 세션 상세 시안의 원본). `styles.css`가 색과 모양의 기준이고 `app.js`가 화면 구조의 기준이다.

## Global Constraints

- 세션 제목은 번역하지 않는다. 어느 언어에서나 원문 제목을 보여 준다.
- 생성은 Sonnet 5.5만 쓴다. 모델 ID는 `global.anthropic.claude-sonnet-5-5`, 리전은 `ap-northeast-2`, 클라이언트는 `anthropic`의 `AnthropicBedrock`, 구조화 출력은 `output_config={"format": {"type": "json_schema", "schema": ...}}`다(2026-11-18에 실제 호출로 확인). 이 단계에서 Haiku를 부르는 코드는 없다.
- 화면은 요청 시점에 모델, YouTube, 카탈로그를 부르지 않는다. YouTube에 닿는 곳은 사용자가 재생을 누른 뒤의 `https://www.youtube-nocookie.com/embed/<id>` iframe 하나뿐이다.
- 계정 ID, ARN, 배포 주소, 버킷 이름, 이미지 주소를 추적되는 파일에 쓰지 않는다. `terraform plan`의 출력을 보고서나 커밋에 옮기지 않는다.
- 웹에 더하는 런타임 의존성은 `react-markdown@^10`, `remark-gfm@^4`, `pretendard@1.3.9` 세 개뿐이다. Tailwind, CSS-in-JS, UI 키트를 쓰지 않는다. 스타일은 `web/app/globals.css` 한 파일에 둔다. 인라인 `style`은 값이 데이터에서 오는 곳(막대 너비, 썸네일 주소)에만 쓴다.
- 디자인: 색과 간격은 `docs/design/prototype/styles.css`의 토큰을 쓴다. 그라데이션, 유리 효과, 그림자(시안에 있는 재생 버튼의 테두리 하나는 예외), 장식용 이모지를 쓰지 않는다. 주황(`--accent`)은 화면의 주된 동작과 현재 선택에만 쓴다. 링크는 `--link`다.
- 화면 문구는 모두 `web/lib/text/ko.ts`와 `web/lib/text/en.ts`에 둔다. 두 파일은 같은 키를 갖는다. 한국어 문구는 결론을 먼저 쓰고, 과장 표현과 문장 속 엠대시, 화살표를 쓰지 않는다.
- 서버 코드는 요청 헤더로 절대 주소를 만들지 않는다(원본의 Host는 ALB 이름이다). 주소의 질의 문자열은 1,800자를 넘기지 않는다(WAF 공통 규칙의 한도는 2,048바이트다).
- 버킷에 없는 `/data/*` 경로는 404가 아니라 403으로 온다. 화면은 403과 404를 모두 "없음"으로 다룬다.
- 응답 헤더의 `Referrer-Policy`는 `strict-origin-when-cross-origin`이다. YouTube 임베드는 Referer가 없으면 재생을 거부한다.
- 키보드로 모든 동작을 할 수 있고, 초점 표시가 보이며, 글자 명도 대비는 AA를 지키고, `prefers-reduced-motion`을 따른다. 휴대폰 너비(390px)에서 가로 넘침이 없다.
- 브라우저 저장소 키는 `ri.theme`, `ri.prefs`, `ri.pins.<연도>`, `ri.fill` 네 가지다. 읽고 쓰는 곳은 모두 `try`로 감싼다.
- 커밋 메시지는 영어로 쓰고 `feat:`, `fix:`, `test:`, `docs:`, `chore:` 가운데 하나로 시작하며 마지막 줄은 `Claude-Session: <session-url>`다. 푸시하지 않는다.
- 검사 명령: 저장소 루트에서 `uv run pytest -q`, `web/`에서 `npm test`, `npm run typecheck`, `npm run build`. 과업을 끝낼 때 고친 쪽의 검사가 모두 통과해야 한다.
- 실제 배포, 실제 Bedrock 호출, 실제 썸네일 수집은 마지막 과업에서 조정자가 한다. 다른 과업은 가짜 모델과 가짜 HTTP 응답으로 테스트한다.

## 설계 문서에 더하는 것

이 계획이 저장 구조에 더하는 필드다. Task 1이 설계 문서 4절에도 적는다.

- 세션 상세에 `oneLine: { ko, en }`을 둔다. 목록의 `oneLine`과 같은 값이다.
- 세션 상세의 `video`에 `thumb`(예: `/img/2025/2025-CMP307.jpg`)을 둔다. 썸네일이 없으면 `null`이다.
- 초록으로 만든 요약은 한국어만 만든다. 이때 `summary`는 `{ "ko": {...}, "en": null }`이고 영어 화면은 초록을 보여 준다.
- 홈은 `/<언어>`(2026)와 `/<언어>/<연도>` 두 경로로 연다. 머리의 연도 전환은 경로의 연도를 바꾼다.

## 파일 구성

| 파일 | 맡는 일 |
|---|---|
| `src/reinvent/generate/store.py` | 생성 결과의 저장 위치, 입력 해시, 읽기 |
| `src/reinvent/generate/bedrock.py` | Bedrock의 Sonnet을 불러 JSON을 받는 얇은 클라이언트 |
| `src/reinvent/generate/batch.py` | 묶음 호출, 검증, 한 번의 재시도, 실패 집계 |
| `src/reinvent/generate/style.py` | 생성한 한국어 글의 형식 검사 |
| `src/reinvent/generate/abstracts.py` | 2026 초록의 한국어 한 줄 소개와 요약 |
| `src/reinvent/generate/whatsnew.py` | What's New의 한국어 제목과 요약, 분류 없는 공지의 분류 |
| `src/reinvent/collectors/thumbnails.py` | 영상 썸네일 받기 |
| `web/lib/*.ts` | 화면과 무관한 계산(경로, 표시 형식, 검색, 필터, 추천, 동선, 달력 파일) |
| `web/lib/text/` | 화면 문구 |
| `web/components/` | 화면 구성 요소 |
| `web/app/[lang]/...` | 경로. 서버 구성 요소가 인자를 확인하고 클라이언트 구성 요소를 그린다 |
| `infra/terraform/edge/` | 보안 응답 헤더 정책과 요청 로그 |
| `scripts/preview-site.mjs` | CloudFront의 경로 나눔과 응답 헤더를 흉내 내는 로컬 미리보기 |

---

### Task 1: 생성한 글을 `build`가 합친다

`build`는 `public/`을 원본에서 매번 다시 쓴다. 생성한 글을 `work/`에 두고 `build`가 합치게 해서 카탈로그를 갱신해도 지워지지 않게 한다.

**Files:**
- Create: `src/reinvent/generate/__init__.py` (빈 파일), `src/reinvent/generate/store.py`, `tests/test_generate_store.py`
- Modify: `src/reinvent/normalize/publish.py`, `tests/test_publish.py`, `docs/superpowers/specs/2026-11-18-my-reinvent-design.md` (4절)

**Interfaces:**
- Produces: `reinvent.generate.store.abstract_key(year: int, key: str) -> str`, `input_hash(session: Session) -> str`, `load_abstracts(store: LocalStore, year: int) -> dict[str, dict]`, `fresh(record: dict | None, session: Session, prompt_version: str | None = None) -> bool`
- Produces: 생성 기록의 형태(Task 2가 쓴다)

```json
{"key": "2026-ANT319", "inputHash": "0123456789abcdef", "promptVersion": "abstract-ko-1",
 "model": "global.anthropic.claude-sonnet-5-5", "at": "2026-11-18T09:00:00+00:00",
 "oneLine": {"ko": "…"}, "summary": {"ko": {"text": "…", "points": ["…", "…", "…"]}}}
```

- Produces: `index_entry(session, lang, generated: dict | None = None)`, `session_detail(session, has_transcript, generated: dict | None = None, thumb: str | None = None)`

- [ ] **Step 1: 저장 모듈의 실패하는 테스트를 쓴다**

`tests/test_generate_store.py`:

```python
from reinvent.generate.store import abstract_key, fresh, input_hash, load_abstracts
from reinvent.normalize.model import Session
from reinvent.store import LocalStore


def session(abstract="Learn practical strategies. Walk away with a plan."):
    return Session(
        key="2026-ANT319", year=2026, code="ANT319",
        title={"en": "Tips for querying Apache Iceberg", "ko": None},
        abstract={"en": abstract, "ko": None}, source_abstract="catalog",
    )


def record(target, version="abstract-ko-1"):
    return {"key": target.key, "inputHash": input_hash(target), "promptVersion": version,
            "model": "m", "at": "2026-11-18T09:00:00+00:00",
            "oneLine": {"ko": "Apache Iceberg 질의 요령"}, "summary": {"ko": {"text": "요약입니다.", "points": ["하나", "둘"]}}}


def test_abstract_key():
    assert abstract_key(2026, "2026-ANT319") == "work/abstract/2026/2026-ANT319.json"


def test_input_hash_follows_title_and_abstract():
    first = input_hash(session())
    assert len(first) == 16
    assert first == input_hash(session())
    assert first != input_hash(session("Another abstract."))


def test_fresh_needs_the_same_input_and_version():
    target = session()
    assert fresh(record(target), target)
    assert fresh(record(target), target, "abstract-ko-1")
    assert not fresh(record(target), target, "abstract-ko-2")
    assert not fresh(record(target), session("Changed."))
    assert not fresh(None, target)


def test_load_abstracts_reads_one_year(tmp_path):
    store = LocalStore(tmp_path)
    target = session()
    store.write_json(abstract_key(2026, target.key), record(target))
    store.write_json(abstract_key(2025, "2025-CMP307"), {"key": "2025-CMP307"})
    assert list(load_abstracts(store, 2026)) == ["2026-ANT319"]
    assert load_abstracts(store, 2024) == {}
```

- [ ] **Step 2: 실패를 확인한다**

Run: `uv run pytest tests/test_generate_store.py -q`
Expected: FAIL, `ModuleNotFoundError: No module named 'reinvent.generate'`

- [ ] **Step 3: 저장 모듈을 쓴다**

`src/reinvent/generate/__init__.py`는 빈 파일이다. `src/reinvent/generate/store.py`:

```python
from __future__ import annotations

import hashlib

from reinvent.normalize.model import Session
from reinvent.store import LocalStore


def abstract_key(year: int, key: str) -> str:
    return f"work/abstract/{year}/{key}.json"


def input_hash(session: Session) -> str:
    """Identifies the title and abstract a generated text was written from."""
    source = f"{session.title.get('en') or ''}\n{session.abstract.get('en') or ''}"
    return hashlib.sha256(source.encode("utf-8")).hexdigest()[:16]


def load_abstracts(store: LocalStore, year: int) -> dict[str, dict]:
    """Generated abstract summaries of one year, by session key."""
    found: dict[str, dict] = {}
    for key in store.list(f"work/abstract/{year}"):
        record = store.read_json(key)
        found[record["key"]] = record
    return found


def fresh(record: dict | None, session: Session, prompt_version: str | None = None) -> bool:
    """True when the record was written from the session's current title and abstract."""
    if not record or record.get("inputHash") != input_hash(session):
        return False
    return prompt_version is None or record.get("promptVersion") == prompt_version
```

- [ ] **Step 4: 통과를 확인한다**

Run: `uv run pytest tests/test_generate_store.py -q`
Expected: 4 passed

- [ ] **Step 5: 게시 쪽의 실패하는 테스트를 더한다**

`tests/test_publish.py` 끝에 더한다. 파일 위쪽의 `catalog_session()`, `video_session()`, `LABELS_2026`, `NOW`를 그대로 쓴다.

```python
from reinvent.generate.store import abstract_key, input_hash


def generated_for(session):
    return {"key": session.key, "inputHash": input_hash(session), "promptVersion": "abstract-ko-1",
            "model": "global.anthropic.claude-sonnet-5-5", "at": "2026-11-18T09:00:00+00:00",
            "oneLine": {"ko": "Apache Iceberg 질의를 빠르게 하는 요령"},
            "summary": {"ko": {"text": "요약 문장입니다.", "points": ["하나", "둘", "셋"]}}}


def test_index_entry_uses_the_generated_korean_one_liner():
    session = catalog_session()
    generated = generated_for(session)
    assert index_entry(session, "ko", generated)["oneLine"] == "Apache Iceberg 질의를 빠르게 하는 요령"
    assert index_entry(session, "en", generated)["oneLine"] == "Learn practical strategies."
    assert index_entry(session, "ko")["oneLine"] == "Learn practical strategies."


def test_session_detail_carries_generated_text_and_thumbnail():
    session = video_session()
    detail = session_detail(session, False, generated_for(session), "/img/2025/2025-CMP307.jpg")
    assert detail["oneLine"] == {"ko": "Apache Iceberg 질의를 빠르게 하는 요령", "en": "The abstract."}
    assert detail["summary"] == {"ko": {"text": "요약 문장입니다.", "points": ["하나", "둘", "셋"]}, "en": None}
    assert detail["generated"] == {"model": "global.anthropic.claude-sonnet-5-5",
                                   "at": "2026-11-18T09:00:00+00:00", "promptVersion": "abstract-ko-1"}
    assert detail["video"]["thumb"] == "/img/2025/2025-CMP307.jpg"


def test_session_detail_without_generated_text():
    detail = session_detail(video_session(), False)
    assert detail["oneLine"] == {"ko": "The abstract.", "en": "The abstract."}
    assert detail["summary"] is None
    assert detail["generated"] is None
    assert detail["video"]["thumb"] is None


def test_publish_merges_fresh_text_and_ignores_stale_text(tmp_path):
    store = LocalStore(tmp_path)
    session = catalog_session()
    store.write_json(abstract_key(2026, session.key), generated_for(session))
    publish_sessions(store, Normalized(2026, [session], LABELS_2026), now=NOW)
    assert store.read_json("public/data/2026/index.ko.json")["sessions"][0]["oneLine"].startswith("Apache Iceberg 질의")
    assert store.read_json("public/data/2026/sessions/2026-ANT319.json")["summary"]["ko"]["points"] == ["하나", "둘", "셋"]

    session.abstract["en"] = "The catalog changed this abstract. It is new."
    publish_sessions(store, Normalized(2026, [session], LABELS_2026), now=NOW)
    assert store.read_json("public/data/2026/index.ko.json")["sessions"][0]["oneLine"] == "The catalog changed this abstract."
    assert store.read_json("public/data/2026/sessions/2026-ANT319.json")["summary"] is None


def test_publish_points_at_a_stored_thumbnail(tmp_path):
    store = LocalStore(tmp_path)
    session = video_session()
    store.write_bytes("public/img/2025/2025-CMP307.jpg", b"jpeg")
    publish_sessions(store, Normalized(2025, [session], {}), now=NOW)
    assert store.read_json("public/data/2025/sessions/2025-CMP307.json")["video"]["thumb"] == "/img/2025/2025-CMP307.jpg"
```

- [ ] **Step 6: 실패를 확인한다**

Run: `uv run pytest tests/test_publish.py -q`
Expected: 새 테스트 5개가 FAIL (`index_entry() takes 2 positional arguments` 등)

- [ ] **Step 7: `publish.py`를 고친다**

`from reinvent.generate.store import fresh, load_abstracts`를 더하고 세 함수를 아래처럼 바꾼다. 나머지 함수는 그대로 둔다.

```python
def one_line(session: Session, lang: str, generated: dict | None = None) -> str:
    written = (generated or {}).get("oneLine", {}).get(lang)
    return written or lead(pick(session.abstract, lang))


def index_entry(session: Session, lang: str, generated: dict | None = None) -> dict:
    return {
        "key": session.key,
        "code": session.code,
        "title": original_title(session),
        "titleOriginal": original_title(session),
        "oneLine": one_line(session, lang, generated),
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
```

`session_detail`은 서명을 `session_detail(session: Session, has_transcript: bool, generated: dict | None = None, thumb: str | None = None) -> dict`로 바꾸고 반환값에서 네 곳을 바꾼다.

```python
        "oneLine": {lang: one_line(session, lang, generated) for lang in LANGS},   # "abstract" 줄 바로 앞에 더한다
        "video": {
            "id": video.id,
            "url": video.url,
            "durationSec": video.duration_sec,
            "publishedAt": video.published_at,
            "thumb": thumb,
        } if video else None,
        "summary": {"ko": generated["summary"]["ko"], "en": None} if generated else None,
        "generated": {
            "model": generated["model"], "at": generated["at"], "promptVersion": generated["promptVersion"],
        } if generated else None,
```

`publish_sessions`는 생성 기록을 읽어 넘긴다.

```python
    records = load_abstracts(store, year)

    def generated_for(session: Session) -> dict | None:
        record = records.get(session.key)
        return record if fresh(record, session) else None

    for lang in LANGS:
        store.write_json(f"public/data/{year}/index.{lang}.json", {
            "year": year,
            "lang": lang,
            "generatedAt": generated_at,
            "facets": build_facets(normalized, lang),
            "sessions": [index_entry(session, lang, generated_for(session)) for session in normalized.sessions],
        })

    prefix = f"public/data/{year}/sessions"
    current: set[str] = set()
    for session in normalized.sessions:
        has_transcript = session.video is not None and session.video.id in captioned
        image = f"public/img/{year}/{session.key}.jpg"
        thumb = f"/img/{year}/{session.key}.jpg" if store.exists(image) else None
        key = f"{prefix}/{session.key}.json"
        store.write_json(key, session_detail(session, has_transcript, generated_for(session), thumb))
        current.add(key)
```

- [ ] **Step 8: 기존 테스트의 기대값을 새 필드에 맞춘다**

`tests/test_publish.py`에서 `session_detail`의 결과를 통째로 비교하는 기존 테스트는 기대값에 `"oneLine"`과 `video`의 `"thumb": None`을 더한다. 다른 값은 바꾸지 않는다.

- [ ] **Step 9: 전체 테스트를 돌린다**

Run: `uv run pytest -q`
Expected: 모두 통과(기존 157개와 새 9개)

- [ ] **Step 10: 설계 문서 4절을 고친다**

"세션 상세" JSON 예시에 `"oneLine": { "ko": "…", "en": "…" },`을 `abstract` 앞에 넣고 `video`에 `"thumb": "/img/2025/2025-CMP307.jpg"`을 더한다. 예시 아래 문단 끝에 다음 두 문장을 더한다. "초록으로 만든 요약은 한국어만 만든다. 이때 `summary.en`은 `null`이고 영어 화면은 초록을 보여 준다." 7절의 경로 표에서 홈 줄을 "`/<언어>`, `/<언어>/<연도>` | 홈. 연도 전환, 행사 일정과 키노트, 빠른 검색, 맞춤 설정 진입"으로 바꾼다.

- [ ] **Step 11: 커밋한다**

```bash
git add src/reinvent/generate tests/test_generate_store.py src/reinvent/normalize/publish.py tests/test_publish.py docs/superpowers/specs/2026-11-18-my-reinvent-design.md
git commit -m "feat: merge generated text and thumbnails into the published sessions

Claude-Session: <session-url>"
```

---
### Task 2: Bedrock 호출과 2026 초록 요약 생성

카탈로그 초록으로 한국어 한 줄 소개, 두세 문장 요약, 핵심 내용을 만든다. 20개씩 묶어 부르고, 검증에 걸린 세션만 한 번 다시 부른다.

**Files:**
- Create: `src/reinvent/generate/bedrock.py`, `src/reinvent/generate/style.py`, `src/reinvent/generate/batch.py`, `src/reinvent/generate/abstracts.py`, `tests/test_generate_batch.py`, `tests/test_generate_abstracts.py`
- Modify: `pyproject.toml`, `src/reinvent/errors.py`, `src/reinvent/config.py`, `src/reinvent/cli.py`, `tests/test_cli.py`

**Interfaces:**
- Consumes (Task 1): `abstract_key`, `input_hash`, `load_abstracts`, `fresh`, 생성 기록의 형태
- Produces: `reinvent.generate.bedrock.Usage(input_tokens, output_tokens)`, `JsonModel` 프로토콜(`model: str`, `complete(prompt: str, schema: dict, max_tokens: int) -> tuple[dict, Usage]`), `BedrockJson(model, region)`
- Produces: `reinvent.generate.batch.GenerateResult(written: int, skipped: int, failed: list[str], usage: Usage)`, `run_batches(items, *, key, call, validate, save, batch_size, concurrency, log) -> GenerateResult`
- Produces: `reinvent.generate.style.has_hangul(text) -> bool`, `style_problems(text) -> list[str]`
- Produces: `reinvent.generate.abstracts.PROMPT_VERSION`, `generate_abstracts(store, normalized, model, *, batch_size=20, concurrency=4, limit=None, now=None, log=print) -> GenerateResult`
- Produces: `reinvent.config.SONNET_MODEL`, `bedrock_region() -> str`; `reinvent.errors.GenerateError`; CLI 명령 `generate-abstracts --year N [--limit N] [--batch-size 20] [--concurrency 4]`; `reinvent.cli.load_normalized(store, year) -> Normalized`

- [ ] **Step 1: 의존성과 설정을 더한다**

`pyproject.toml`의 `dependencies`를 `["httpx>=0.27,<1", "anthropic[bedrock]>=2.10,<3"]`으로 바꾸고 `uv sync`를 돌린다.

`src/reinvent/errors.py` 끝에 더한다.

```python
class GenerateError(ReinventError):
    """A model call failed or its answer cannot be used."""
```

`src/reinvent/config.py`에 더한다.

```python
SONNET_MODEL = "global.anthropic.claude-sonnet-5-5"  # every generation job uses Sonnet 5.5


def bedrock_region() -> str:
    return os.environ.get("AWS_REGION", "").strip() or "ap-northeast-2"
```

- [ ] **Step 2: 묶음 실행기의 실패하는 테스트를 쓴다**

`tests/test_generate_batch.py`:

```python
from reinvent.errors import GenerateError
from reinvent.generate.batch import run_batches
from reinvent.generate.bedrock import Usage


def runner(items, call, validate=lambda item, answer: [], batch_size=2):
    saved = {}
    result = run_batches(
        items, key=lambda item: item, call=call, validate=validate,
        save=lambda item, answer: saved.__setitem__(item, answer),
        batch_size=batch_size, concurrency=1, log=lambda line: None,
    )
    return result, saved


def test_saves_every_valid_answer_and_sums_usage():
    calls = []

    def call(batch):
        calls.append(list(batch))
        return {item: {"v": item.upper()} for item in batch}, Usage(10, 5)

    result, saved = runner(["a", "b", "c"], call)
    assert calls == [["a", "b"], ["c"]]
    assert saved == {"a": {"v": "A"}, "b": {"v": "B"}, "c": {"v": "C"}}
    assert (result.written, result.failed) == (3, [])
    assert (result.usage.input_tokens, result.usage.output_tokens) == (20, 10)


def test_retries_only_the_items_that_failed_validation():
    calls = []

    def call(batch):
        calls.append(list(batch))
        return {item: {"v": "ok" if len(calls) > 1 else item} for item in batch}, Usage(1, 1)

    result, saved = runner(["a", "bad"], call, validate=lambda item, answer: ["bad"] if answer["v"] == "bad" else [])
    assert calls == [["a", "bad"], ["bad"]]
    assert saved == {"a": {"v": "a"}, "bad": {"v": "ok"}}
    assert result.failed == []


def test_reports_items_that_fail_twice_or_are_missing_from_the_answer():
    def call(batch):
        return {item: {"v": item} for item in batch if item != "gone"}, Usage(1, 1)

    result, saved = runner(["a", "gone"], call)
    assert saved == {"a": {"v": "a"}}
    assert (result.written, result.failed) == (1, ["gone"])


def test_a_failed_call_counts_as_one_attempt():
    attempts = []

    def call(batch):
        attempts.append(1)
        if len(attempts) == 1:
            raise GenerateError("throttled")
        return {item: {"v": item} for item in batch}, Usage(1, 1)

    result, saved = runner(["a"], call)
    assert saved == {"a": {"v": "a"}}
    assert result.failed == []
```

- [ ] **Step 3: 실패를 확인한다**

Run: `uv run pytest tests/test_generate_batch.py -q`
Expected: FAIL, `ModuleNotFoundError: No module named 'reinvent.generate.batch'`

- [ ] **Step 4: 클라이언트, 형식 검사, 묶음 실행기를 쓴다**

`src/reinvent/generate/bedrock.py`:

```python
from __future__ import annotations

import json
from dataclasses import dataclass
from typing import Protocol

from reinvent.errors import GenerateError


@dataclass
class Usage:
    input_tokens: int = 0
    output_tokens: int = 0

    def add(self, other: "Usage") -> None:
        self.input_tokens += other.input_tokens
        self.output_tokens += other.output_tokens


class JsonModel(Protocol):
    model: str

    def complete(self, prompt: str, schema: dict, max_tokens: int) -> tuple[dict, Usage]: ...


class BedrockJson:
    """Sonnet on Bedrock, answering with JSON that follows a schema."""

    def __init__(self, model: str, region: str) -> None:
        from anthropic import AnthropicBedrock  # imported here so the tests need no AWS setup

        self.model = model
        self._client = AnthropicBedrock(aws_region=region)

    def complete(self, prompt: str, schema: dict, max_tokens: int) -> tuple[dict, Usage]:
        import anthropic

        try:
            response = self._client.messages.create(
                model=self.model,
                max_tokens=max_tokens,
                messages=[{"role": "user", "content": prompt}],
                output_config={"format": {"type": "json_schema", "schema": schema}},
            )
        except anthropic.APIError as error:
            raise GenerateError(f"model call failed: {type(error).__name__}: {error}") from None
        usage = Usage(response.usage.input_tokens, response.usage.output_tokens)
        if response.stop_reason != "end_turn":
            raise GenerateError(f"the model stopped with {response.stop_reason}")
        text = next((block.text for block in response.content if block.type == "text"), "")
        try:
            return json.loads(text), usage
        except json.JSONDecodeError as error:
            raise GenerateError(f"the model answer is not JSON: {error}") from None
```

`src/reinvent/generate/style.py`:

```python
from __future__ import annotations

import re

_HANGUL = re.compile(r"[가-힣]")
_MARKS = ("—", "→", "·")  # the site's Korean text does not use these inside prose


def has_hangul(text: str) -> bool:
    return bool(_HANGUL.search(text))


def style_problems(text: str) -> list[str]:
    return [f"uses {mark}" for mark in _MARKS if mark in text]
```

`src/reinvent/generate/batch.py`:

```python
from __future__ import annotations

from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from typing import TypeVar

from reinvent.errors import GenerateError
from reinvent.generate.bedrock import Usage

T = TypeVar("T")
ATTEMPTS = 2


@dataclass
class GenerateResult:
    written: int = 0
    skipped: int = 0
    failed: list[str] = field(default_factory=list)
    usage: Usage = field(default_factory=Usage)


def run_batches(
    items: list[T],
    *,
    key: Callable[[T], str],
    call: Callable[[list[T]], tuple[dict[str, dict], Usage]],
    validate: Callable[[T, dict], list[str]],
    save: Callable[[T, dict], None],
    batch_size: int,
    concurrency: int,
    log: Callable[[str], None],
) -> GenerateResult:
    """Call the model for the items in batches; items with a bad answer get one more call."""

    def run(batch: list[T]) -> tuple[int, list[str], Usage]:
        usage = Usage()
        written = 0
        left = batch
        for _ in range(ATTEMPTS):
            try:
                answers, spent = call(left)
            except GenerateError as error:
                log(f"batch of {len(left)} failed: {error}")
                continue
            usage.add(spent)
            again: list[T] = []
            for item in left:
                answer = answers.get(key(item))
                if answer is None or validate(item, answer):
                    again.append(item)
                else:
                    save(item, answer)
                    written += 1
            left = again
            if not left:
                break
        return written, [key(item) for item in left], usage

    batches = [items[start:start + batch_size] for start in range(0, len(items), batch_size)]
    result = GenerateResult()
    with ThreadPoolExecutor(max_workers=max(1, concurrency)) as pool:
        for done, (written, failed, usage) in enumerate(pool.map(run, batches), start=1):
            result.written += written
            result.failed.extend(failed)
            result.usage.add(usage)
            log(f"batch {done}/{len(batches)}: {written} written, {len(failed)} failed")
    return result
```

- [ ] **Step 5: 통과를 확인한다**

Run: `uv run pytest tests/test_generate_batch.py -q`
Expected: 4 passed

- [ ] **Step 6: 초록 요약의 실패하는 테스트를 쓴다**

`tests/test_generate_abstracts.py`:

```python
import json
from datetime import datetime, timezone

from reinvent.errors import GenerateError
from reinvent.generate.abstracts import PROMPT_VERSION, generate_abstracts, validate
from reinvent.generate.bedrock import Usage
from reinvent.generate.store import abstract_key, input_hash
from reinvent.normalize.model import Normalized, Session
from reinvent.store import LocalStore

NOW = datetime(2026, 11, 18, 9, 0, tzinfo=timezone.utc)
ABSTRACT = "Learn how to give agents short-term and long-term memory. We walk through code that stores events."


def session(code, abstract=ABSTRACT):
    return Session(key=f"2026-{code}", year=2026, code=code, title={"en": f"Title {code}", "ko": None},
                   abstract={"en": abstract, "ko": None}, source_abstract="catalog", type="chalk-talk")


def normalized(*sessions):
    return Normalized(2026, list(sessions), {"type": {"chalk-talk": "Chalk talk"}})


def good(key):
    return {"key": key, "oneLine": "에이전트에 단기 기억과 장기 기억을 더하는 방법",
            "text": "에이전트에 기억을 더하는 방법을 다룹니다. 이벤트를 저장하는 코드를 살펴봅니다.",
            "points": ["단기 기억과 장기 기억", "이벤트 저장 코드", "이후 세션에서 불러오기"]}


class FakeModel:
    model = "fake-sonnet"

    def __init__(self, answer=None):
        self.prompts = []
        self.answer = answer

    def complete(self, prompt, schema, max_tokens):
        self.prompts.append(prompt)
        if isinstance(self.answer, Exception):
            raise self.answer
        sent = json.loads(prompt[prompt.index("[{"):])
        items = self.answer(sent) if self.answer else [good(row["key"]) for row in sent]
        return {"items": items}, Usage(100, 50)


def run(store, model, *sessions, **options):
    return generate_abstracts(store, normalized(*sessions), model, concurrency=1, now=NOW, log=lambda line: None, **options)


def test_writes_one_record_per_session(tmp_path):
    store, model, target = LocalStore(tmp_path), FakeModel(), session("AIM333")
    result = run(store, model, target)
    assert (result.written, result.skipped, result.failed) == (1, 0, [])
    assert store.read_json(abstract_key(2026, "2026-AIM333")) == {
        "key": "2026-AIM333", "inputHash": input_hash(target), "promptVersion": PROMPT_VERSION,
        "model": "fake-sonnet", "at": "2026-11-18T09:00:00+00:00",
        "oneLine": {"ko": "에이전트에 단기 기억과 장기 기억을 더하는 방법"},
        "summary": {"ko": {"text": "에이전트에 기억을 더하는 방법을 다룹니다. 이벤트를 저장하는 코드를 살펴봅니다.",
                           "points": ["단기 기억과 장기 기억", "이벤트 저장 코드", "이후 세션에서 불러오기"]}},
    }
    sent = json.loads(model.prompts[0][model.prompts[0].index("[{"):])
    assert sent == [{"key": "2026-AIM333", "type": "초크 토크", "title": "Title AIM333", "abstract": ABSTRACT}]


def test_skips_short_abstracts_and_fresh_records(tmp_path):
    store, model = LocalStore(tmp_path), FakeModel()
    result = run(store, model, session("AIM333"), session("ACT001", "Trivia night."))
    assert (result.written, result.skipped) == (1, 1)
    again = run(store, model, session("AIM333"), session("ACT001", "Trivia night."))
    assert (again.written, len(model.prompts)) == (0, 1)


def test_regenerates_when_the_abstract_changed(tmp_path):
    store, model = LocalStore(tmp_path), FakeModel()
    run(store, model, session("AIM333"))
    changed = session("AIM333", ABSTRACT + " Bring your laptop.")
    assert run(store, model, changed).written == 1
    assert store.read_json(abstract_key(2026, "2026-AIM333"))["inputHash"] == input_hash(changed)


def test_batches_and_limit(tmp_path):
    store, model = LocalStore(tmp_path), FakeModel()
    sessions = [session(f"AIM{number}") for number in range(100, 145)]
    assert run(store, model, *sessions, batch_size=20, limit=41).written == 41
    assert len(model.prompts) == 3


def test_an_invalid_answer_is_not_written(tmp_path):
    store = LocalStore(tmp_path)
    model = FakeModel(lambda sent: [{**good(row["key"]), "oneLine": "Memory for agents"} for row in sent])
    result = run(store, model, session("AIM333"))
    assert (result.written, result.failed) == (0, ["2026-AIM333"])
    assert not store.exists(abstract_key(2026, "2026-AIM333"))
    assert len(model.prompts) == 2


def test_a_failing_model_reports_every_session(tmp_path):
    result = run(LocalStore(tmp_path), FakeModel(GenerateError("throttled")), session("AIM333"))
    assert (result.written, result.failed) == (0, ["2026-AIM333"])


def test_validate():
    assert validate(good("k")) == []
    assert validate({**good("k"), "oneLine": "English only"}) == ["oneLine has no Korean"]
    assert validate({**good("k"), "oneLine": "기억을 더하는 방법."}) == ["oneLine ends with a period"]
    assert validate({**good("k"), "oneLine": "가" * 81}) == ["oneLine length 81"]
    assert validate({**good("k"), "text": "짧음"}) == ["text is too short"]
    assert validate({**good("k"), "points": ["하나"]}) == ["points count 1"]
    assert validate({**good("k"), "text": good("k")["text"] + " A → B"}) == ["text uses →"]
```

- [ ] **Step 7: 실패를 확인한다**

Run: `uv run pytest tests/test_generate_abstracts.py -q`
Expected: FAIL, `ModuleNotFoundError: No module named 'reinvent.generate.abstracts'`

- [ ] **Step 8: 초록 요약 모듈을 쓴다**

`src/reinvent/generate/abstracts.py`:

```python
from __future__ import annotations

import json
from collections.abc import Callable
from datetime import datetime, timezone

from reinvent.generate.batch import GenerateResult, run_batches
from reinvent.generate.bedrock import JsonModel, Usage
from reinvent.generate.store import abstract_key, fresh, input_hash, load_abstracts
from reinvent.generate.style import has_hangul, style_problems
from reinvent.normalize.labels import label
from reinvent.normalize.model import Normalized, Session
from reinvent.store import LocalStore

PROMPT_VERSION = "abstract-ko-1"
MIN_ABSTRACT = 40  # shorter abstracts carry nothing to summarize

SCHEMA = {
    "type": "object", "additionalProperties": False, "required": ["items"],
    "properties": {"items": {"type": "array", "items": {
        "type": "object", "additionalProperties": False, "required": ["key", "oneLine", "text", "points"],
        "properties": {
            "key": {"type": "string"}, "oneLine": {"type": "string"}, "text": {"type": "string"},
            "points": {"type": "array", "items": {"type": "string"}},
        },
    }}},
}

INSTRUCTIONS = """\
re:Invent 세션 안내 사이트에 실을 한국어 소개를 쓴다. 아래 세션마다 세 가지를 만든다.

- oneLine: 한 줄 소개. 25자에서 60자. 무엇을 다루는 세션인지 명사로 끝나는 구로 쓴다. 마침표를 찍지 않는다.
- text: 간단한 요약. 두세 문장. "~합니다"체로 쓴다.
- points: 핵심 내용 세 개. 초록이 짧아 세 개를 채울 수 없으면 두 개. 명사로 끝나는 짧은 구로 쓴다.

지킬 것:
- 초록에 있는 내용만 쓴다. 초록에 없는 수치, 기능, 효과를 더하지 않는다.
- 세션 제목은 옮기지 않고, 제목을 그대로 되풀이하지도 않는다.
- AWS 서비스와 제품 이름, 회사 이름, 사람 이름은 원문 표기 그대로 둔다(예: Amazon Bedrock AgentCore).
- 업계에서 영어로 쓰는 기술 용어(API, LLM, RAG, Kubernetes 등)는 영어로 둔다.
- "혁신적", "강력한", "완벽한" 같은 과장 표현과 광고 문구를 쓰지 않는다.
- 엠대시(—), 화살표(→), 가운데점(·)을 쓰지 않는다.
- "이 세션에서는"으로 문장을 시작하지 않는다. 세션이 다루는 내용을 바로 쓴다.
- 준비물이나 참석 조건 안내는 text의 마지막 문장 하나로만 쓴다.
- 입력과 같은 순서로, 모든 key를 한 번씩 답한다.

세션 목록(JSON):
"""


def build_prompt(batch: list[Session], type_names: dict[str, str]) -> str:
    rows = [{
        "key": session.key,
        "type": label("type", session.type, type_names.get(session.type, session.type), "ko") if session.type else "",
        "title": session.title.get("en") or "",
        "abstract": session.abstract.get("en") or "",
    } for session in batch]
    return INSTRUCTIONS + json.dumps(rows, ensure_ascii=False)


def validate(answer: dict) -> list[str]:
    problems: list[str] = []
    one_line, text, points = answer.get("oneLine", ""), answer.get("text", ""), answer.get("points", [])
    if not has_hangul(one_line):
        problems.append("oneLine has no Korean")
    if one_line.endswith("."):
        problems.append("oneLine ends with a period")
    if not 10 <= len(one_line) <= 80:
        problems.append(f"oneLine length {len(one_line)}")
    if not has_hangul(text) or len(text) < 30:
        problems.append("text is too short")
    if not 2 <= len(points) <= 4:
        problems.append(f"points count {len(points)}")
    for name, value in (("oneLine", one_line), ("text", text), ("points", " ".join(points))):
        problems.extend(f"{name} {problem}" for problem in style_problems(value))
    return problems


def generate_abstracts(
    store: LocalStore,
    normalized: Normalized,
    model: JsonModel,
    *,
    batch_size: int = 20,
    concurrency: int = 4,
    limit: int | None = None,
    now: datetime | None = None,
    log: Callable[[str], None] = print,
) -> GenerateResult:
    """Write a Korean one-liner and short summary for every session whose abstract has none yet."""
    year = normalized.year
    written_at = (now or datetime.now(timezone.utc)).isoformat(timespec="seconds")
    existing = load_abstracts(store, year)
    type_names = normalized.labels.get("type", {})
    skipped = 0
    todo: list[Session] = []
    for session in normalized.sessions:
        if len(session.abstract.get("en") or "") < MIN_ABSTRACT:
            skipped += 1
        elif not fresh(existing.get(session.key), session, PROMPT_VERSION):
            todo.append(session)
    if limit is not None:
        todo = todo[:limit]

    def call(batch: list[Session]) -> tuple[dict[str, dict], Usage]:
        answer, usage = model.complete(build_prompt(batch, type_names), SCHEMA, 600 * len(batch) + 500)
        return {item["key"]: item for item in answer.get("items", []) if "key" in item}, usage

    def save(session: Session, answer: dict) -> None:
        store.write_json(abstract_key(year, session.key), {
            "key": session.key,
            "inputHash": input_hash(session),
            "promptVersion": PROMPT_VERSION,
            "model": model.model,
            "at": written_at,
            "oneLine": {"ko": answer["oneLine"].strip()},
            "summary": {"ko": {"text": answer["text"].strip(), "points": [point.strip() for point in answer["points"]]}},
        })

    result = run_batches(
        todo, key=lambda session: session.key, call=call, validate=lambda session, answer: validate(answer),
        save=save, batch_size=batch_size, concurrency=concurrency, log=log,
    )
    result.skipped = skipped
    return result
```

- [ ] **Step 9: 통과를 확인한다**

Run: `uv run pytest tests/test_generate_abstracts.py -q`
Expected: 7 passed. `label("type", "chalk-talk", "Chalk talk", "ko")`가 "초크 토크"를 주지 않으면 `src/reinvent/normalize/labels.py`의 `label` 서명을 읽고 호출을 그 서명에 맞춘다.

- [ ] **Step 10: CLI 명령을 더한다**

`src/reinvent/cli.py`에서 `build`의 앞부분을 함수로 빼고 명령을 더한다.

```python
from reinvent.generate.abstracts import generate_abstracts
from reinvent.generate.bedrock import BedrockJson
from reinvent.normalize.model import Normalized


def load_normalized(store: LocalStore, year: int) -> Normalized:
    snapshots = [key for key in store.list(catalog_prefix(year)) if key.rsplit("/", 1)[-1].startswith("sessions-")]
    if snapshots:
        return normalize_catalog(store.read_json(snapshots[-1])["items"], year)
    if store.exists(videos_key(year)):
        return normalize_videos(store.read_json(videos_key(year)), year)
    raise ReinventError(f"no raw data for {year}: run a collect command first")


def build(store: LocalStore, args: argparse.Namespace) -> None:
    normalized = load_normalized(store, args.year)
    publish_sessions(store, normalized)
    print(f"sessions: {len(normalized.sessions)}")


def sonnet() -> BedrockJson:
    return BedrockJson(config.SONNET_MODEL, config.bedrock_region())


def report(result) -> None:
    print(
        f"written: {result.written}  skipped: {result.skipped}  failed: {len(result.failed)}  "
        f"tokens in: {result.usage.input_tokens}  out: {result.usage.output_tokens}"
    )
    if result.failed and not result.written:
        raise ReinventError(f"nothing was written; first failures: {', '.join(result.failed[:5])}")


def generate_abstract_summaries(store: LocalStore, args: argparse.Namespace) -> None:
    result = generate_abstracts(
        store, load_normalized(store, args.year), sonnet(),
        batch_size=args.batch_size, concurrency=args.concurrency, limit=args.limit,
    )
    report(result)
```

`COMMANDS`에 `"generate-abstracts": generate_abstract_summaries`를 더하고, `main`의 명령 등록 반복문에서 이름이 `generate-`로 시작하는 명령에 인자 세 개를 더한다.

```python
        if name.startswith("generate-"):
            command.add_argument("--limit", type=int, default=None)
            command.add_argument("--batch-size", type=int, default=20)
            command.add_argument("--concurrency", type=int, default=4)
```

- [ ] **Step 11: CLI 테스트를 더한다**

`tests/test_cli.py`에 더한다. 기존 테스트가 원본 파일을 만드는 방식을 따르고, `reinvent.cli.sonnet`을 가짜 모델로 바꾼다.

```python
def test_generate_abstracts_writes_work_files(tmp_path, monkeypatch, capsys):
    from reinvent import cli
    from reinvent.generate.bedrock import Usage

    store = LocalStore(tmp_path)
    store.write_json("raw/catalog/2026/sessions-2026-11-18.json", {"total": 1, "items": [{
        "code": "AIM333", "title": "Build agents that remember", "type": "Chalk talk",
        "abstract": "Learn how to give agents short-term and long-term memory with a managed service.",
        "attributevalues": [], "times": [], "participants": [],
    }]})

    class Fake:
        model = "fake-sonnet"

        def complete(self, prompt, schema, max_tokens):
            return {"items": [{"key": "2026-AIM333", "oneLine": "에이전트에 기억을 더하는 방법",
                               "text": "에이전트에 단기 기억과 장기 기억을 더하는 방법을 다룹니다.",
                               "points": ["단기 기억", "장기 기억"]}]}, Usage(10, 5)

    monkeypatch.setattr(cli, "sonnet", lambda: Fake())
    assert cli.main(["--data-dir", str(tmp_path), "generate-abstracts", "--year", "2026"]) == 0
    assert "written: 1" in capsys.readouterr().out
    assert store.read_json("work/abstract/2026/2026-AIM333.json")["oneLine"]["ko"] == "에이전트에 기억을 더하는 방법"
    assert cli.main(["--data-dir", str(tmp_path), "build", "--year", "2026"]) == 0
    assert store.read_json("public/data/2026/index.ko.json")["sessions"][0]["oneLine"] == "에이전트에 기억을 더하는 방법"
```

- [ ] **Step 12: 전체 테스트를 돌리고 커밋한다**

Run: `uv run pytest -q`
Expected: 모두 통과

```bash
git add pyproject.toml uv.lock src/reinvent tests
git commit -m "feat: generate Korean one-liners and summaries from the 2026 abstracts

Claude-Session: <session-url>"
```

---
### Task 3: What's New의 한국어 제목과 요약

공지마다 한국어 제목과 두 문장 요약을 만들고, 원본에 분류 태그가 없는 공지(2026은 192건 가운데 43건)에는 분류를 하나 고른다. 15개씩 묶어 부른다.

**Files:**
- Create: `src/reinvent/generate/whatsnew.py`, `tests/test_generate_whatsnew.py`
- Modify: `src/reinvent/normalize/whatsnew.py`, `tests/test_normalize_whatsnew.py`, `src/reinvent/cli.py`, `tests/test_cli.py`

**Interfaces:**
- Consumes (Task 2): `run_batches`, `GenerateResult`, `JsonModel`, `Usage`, `has_hangul`, `style_problems`, `reinvent.cli.sonnet`, `reinvent.cli.report`, `generate-` 명령의 공통 인자
- Produces: `reinvent.generate.whatsnew.PROMPT_VERSION = "whatsnew-ko-1"`, `work_key(year) -> "work/whatsnew/<year>.json"`, `public_id(entry) -> str`, `item_hash(entry) -> str`, `generate_whatsnew(store, raw, model, *, batch_size=15, concurrency=4, limit=None, now=None, log=print) -> GenerateResult`
- Produces: 작업 파일의 형태

```json
{"items": {"launch-ivuljbfrf49phcttnbrzxr": {
  "inputHash": "0123456789abcdef", "promptVersion": "whatsnew-ko-1", "model": "…", "at": "…",
  "title": "Amazon EMR Serverless에 Apache Spark 최적화 에이전트 추가",
  "summary": "…합니다. …합니다.", "category": "analytics"}}}
```

- Produces: `build_whatsnew(raw: dict, generated: dict[str, dict] | None = None) -> dict`; CLI 명령 `generate-whatsnew --year N`

- [ ] **Step 1: 실패하는 테스트를 쓴다**

`tests/test_generate_whatsnew.py`:

```python
import json
from datetime import datetime, timezone

from reinvent.generate.bedrock import Usage
from reinvent.generate.whatsnew import PROMPT_VERSION, generate_whatsnew, item_hash, public_id, validate, work_key
from reinvent.store import LocalStore

NOW = datetime(2026, 11, 18, 9, 0, tzinfo=timezone.utc)


def entry(suffix, categories=("analytics",), body="<p>Amazon EMR Serverless now offers an agent. You can select a goal.</p>"):
    return {"id": f"whats-new-v2#{suffix}", "date": "2026-11-17", "postedAt": "2026-11-17T18:00:00Z",
            "title": f"Introducing {suffix}", "url": f"https://aws.amazon.com/about-aws/whats-new/2026/11/{suffix}/",
            "bodyHtml": body, "products": ["amazon-emr"], "categories": list(categories)}


def raw(*entries):
    return {"year": 2026, "from": "2026-11-01", "to": "2026-12-04", "items": list(entries)}


def good(item_id):
    return {"id": item_id, "title": "Amazon EMR Serverless에 최적화 에이전트 추가",
            "summary": "Amazon EMR Serverless에 최적화 에이전트가 추가됐습니다. 목표를 고르면 설정 변경을 추천합니다.",
            "category": "analytics"}


class FakeModel:
    model = "fake-sonnet"

    def __init__(self):
        self.sent = []

    def complete(self, prompt, schema, max_tokens):
        rows = json.loads(prompt[prompt.index("[{"):])
        self.sent.append(rows)
        return {"items": [good(row["id"]) for row in rows]}, Usage(100, 50)


def run(store, model, *entries, **options):
    return generate_whatsnew(store, raw(*entries), model, concurrency=1, now=NOW, log=lambda line: None, **options)


def test_writes_title_summary_and_category(tmp_path):
    store, model, first = LocalStore(tmp_path), FakeModel(), entry("launch-a")
    result = run(store, model, first)
    assert (result.written, result.failed) == (1, [])
    assert store.read_json(work_key(2026)) == {"items": {"launch-a": {
        "inputHash": item_hash(first), "promptVersion": PROMPT_VERSION, "model": "fake-sonnet",
        "at": "2026-11-18T09:00:00+00:00", "title": "Amazon EMR Serverless에 최적화 에이전트 추가",
        "summary": "Amazon EMR Serverless에 최적화 에이전트가 추가됐습니다. 목표를 고르면 설정 변경을 추천합니다.",
        "category": "analytics"}}}
    assert model.sent == [[{"id": "launch-a", "title": "Introducing launch-a",
                            "body": "Amazon EMR Serverless now offers an agent. You can select a goal."}]]


def test_keeps_fresh_items_and_redoes_changed_ones(tmp_path):
    store, model = LocalStore(tmp_path), FakeModel()
    run(store, model, entry("launch-a"), entry("launch-b"))
    result = run(store, model, entry("launch-a"), entry("launch-b", body="<p>The text changed. It is new.</p>"))
    assert result.written == 1
    assert [row["id"] for row in model.sent[-1]] == ["launch-b"]
    assert sorted(store.read_json(work_key(2026))["items"]) == ["launch-a", "launch-b"]


def test_batches_and_limit(tmp_path):
    store, model = LocalStore(tmp_path), FakeModel()
    assert run(store, model, *[entry(f"launch-{n}") for n in range(40)], batch_size=15, limit=31).written == 31
    assert [len(rows) for rows in model.sent] == [15, 15, 1]


def test_body_is_cut_and_public_id_drops_the_namespace():
    assert public_id(entry("launch-a")) == "launch-a"
    long_entry = entry("launch-a", body="<p>" + "word " * 1000 + "</p>")
    assert item_hash(long_entry) != item_hash(entry("launch-a"))


def test_validate():
    assert validate(good("x")) == []
    assert validate({**good("x"), "title": "Amazon EMR Serverless agent"}) == ["title has no Korean"]
    assert validate({**good("x"), "title": "가" * 91}) == ["title length 91"]
    assert validate({**good("x"), "summary": "짧습니다."}) == ["summary is too short"]
    assert validate({**good("x"), "category": "nonsense"}) == ["unknown category nonsense"]
    assert validate({**good("x"), "summary": good("x")["summary"] + " A → B"}) == ["summary uses →"]
```

- [ ] **Step 2: 실패를 확인한다**

Run: `uv run pytest tests/test_generate_whatsnew.py -q`
Expected: FAIL, `ModuleNotFoundError: No module named 'reinvent.generate.whatsnew'`

- [ ] **Step 3: 생성 모듈을 쓴다**

`src/reinvent/generate/whatsnew.py`:

```python
from __future__ import annotations

import hashlib
import json
import threading
from collections.abc import Callable
from datetime import datetime, timezone

from reinvent.generate.batch import GenerateResult, run_batches
from reinvent.generate.bedrock import JsonModel, Usage
from reinvent.generate.style import has_hangul, style_problems
from reinvent.normalize.whatsnew import CATEGORY_LABELS
from reinvent.store import LocalStore
from reinvent.text import clean_text

PROMPT_VERSION = "whatsnew-ko-1"
BODY_LIMIT = 1500

SCHEMA = {
    "type": "object", "additionalProperties": False, "required": ["items"],
    "properties": {"items": {"type": "array", "items": {
        "type": "object", "additionalProperties": False, "required": ["id", "title", "summary", "category"],
        "properties": {
            "id": {"type": "string"}, "title": {"type": "string"}, "summary": {"type": "string"},
            "category": {"type": "string", "enum": sorted(CATEGORY_LABELS)},
        },
    }}},
}

INSTRUCTIONS = """\
AWS What's New 공지를 한국어로 소개한다. 아래 공지마다 세 가지를 만든다.

- title: 한국어 제목. 원문 제목의 뜻을 그대로 옮긴다. 60자 이내.
- summary: 두 문장 요약. "~합니다"체로 쓴다. 무엇이 새로 나왔거나 바뀌었는지와 그것으로 할 수 있는 일을 쓴다.
- category: 아래 분류 가운데 공지에 가장 맞는 것 하나의 id.

지킬 것:
- 본문에 있는 내용만 쓴다. 본문에 없는 수치, 기능, 효과를 더하지 않는다.
- AWS 서비스와 제품 이름, 인스턴스 유형, 회사 이름은 원문 표기 그대로 둔다.
- 업계에서 영어로 쓰는 기술 용어는 영어로 둔다.
- "혁신적", "강력한", "완벽한" 같은 과장 표현을 쓰지 않는다.
- 엠대시(—), 화살표(→), 가운데점(·)을 쓰지 않는다.
- "오늘"이나 "이제"로 문장을 시작하지 않는다.
- 입력과 같은 순서로, 모든 id를 한 번씩 답한다.

분류:
{categories}

공지 목록(JSON):
"""


def work_key(year: int) -> str:
    return f"work/whatsnew/{year}.json"


def public_id(entry: dict) -> str:
    return entry["id"].split("#")[-1]


def body_text(entry: dict) -> str:
    return clean_text(entry.get("bodyHtml"))[:BODY_LIMIT]


def item_hash(entry: dict) -> str:
    source = f"{entry['title']}\n{body_text(entry)}"
    return hashlib.sha256(source.encode("utf-8")).hexdigest()[:16]


def build_prompt(batch: list[dict]) -> str:
    categories = "\n".join(f"- {slug}: {names['ko']}" for slug, names in sorted(CATEGORY_LABELS.items()))
    rows = [{"id": public_id(entry), "title": entry["title"], "body": body_text(entry)} for entry in batch]
    return INSTRUCTIONS.format(categories=categories) + json.dumps(rows, ensure_ascii=False)


def validate(answer: dict) -> list[str]:
    problems: list[str] = []
    title, summary, category = answer.get("title", ""), answer.get("summary", ""), answer.get("category", "")
    if not has_hangul(title):
        problems.append("title has no Korean")
    if not 4 <= len(title) <= 90:
        problems.append(f"title length {len(title)}")
    if not has_hangul(summary) or len(summary) < 30:
        problems.append("summary is too short")
    if category not in CATEGORY_LABELS:
        problems.append(f"unknown category {category}")
    for name, value in (("title", title), ("summary", summary)):
        problems.extend(f"{name} {problem}" for problem in style_problems(value))
    return problems


def load_generated(store: LocalStore, year: int) -> dict[str, dict]:
    key = work_key(year)
    return store.read_json(key)["items"] if store.exists(key) else {}


def generate_whatsnew(
    store: LocalStore,
    raw: dict,
    model: JsonModel,
    *,
    batch_size: int = 15,
    concurrency: int = 4,
    limit: int | None = None,
    now: datetime | None = None,
    log: Callable[[str], None] = print,
) -> GenerateResult:
    """Write a Korean title, a two-sentence summary and a category for every announcement that has none yet."""
    year = raw["year"]
    written_at = (now or datetime.now(timezone.utc)).isoformat(timespec="seconds")
    items = load_generated(store, year)
    todo = [
        entry for entry in raw["items"]
        if items.get(public_id(entry), {}).get("inputHash") != item_hash(entry)
        or items[public_id(entry)].get("promptVersion") != PROMPT_VERSION
    ]
    if limit is not None:
        todo = todo[:limit]
    lock = threading.Lock()

    def call(batch: list[dict]) -> tuple[dict[str, dict], Usage]:
        answer, usage = model.complete(build_prompt(batch), SCHEMA, 400 * len(batch) + 500)
        return {item["id"]: item for item in answer.get("items", []) if "id" in item}, usage

    def save(entry: dict, answer: dict) -> None:
        with lock:
            items[public_id(entry)] = {
                "inputHash": item_hash(entry),
                "promptVersion": PROMPT_VERSION,
                "model": model.model,
                "at": written_at,
                "title": answer["title"].strip(),
                "summary": answer["summary"].strip(),
                "category": answer["category"],
            }

    result = run_batches(
        todo, key=public_id, call=call, validate=lambda entry, answer: validate(answer),
        save=save, batch_size=batch_size, concurrency=concurrency, log=log,
    )
    if result.written:
        store.write_json(work_key(year), {"items": items})
    return result
```

- [ ] **Step 4: 통과를 확인한다**

Run: `uv run pytest tests/test_generate_whatsnew.py -q`
Expected: 5 passed

- [ ] **Step 5: 합치기의 실패하는 테스트를 더한다**

`tests/test_normalize_whatsnew.py` 끝에 더한다.

```python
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
```

- [ ] **Step 6: 실패를 확인한다**

Run: `uv run pytest tests/test_normalize_whatsnew.py -q`
Expected: 새 테스트가 FAIL (`build_whatsnew() takes 1 positional argument`)

- [ ] **Step 7: `normalize/whatsnew.py`를 고친다**

`build_whatsnew`의 서명과 항목을 만드는 부분을 바꾼다. `reinvent.generate.whatsnew`가 이 모듈의 `CATEGORY_LABELS`를 가져오므로, 이 모듈은 함수 안에서 가져온다.

```python
def build_whatsnew(raw: dict, generated: dict[str, dict] | None = None) -> dict:
    """The published What's New file: items by category, without session mapping yet."""
    from reinvent.generate.whatsnew import item_hash, public_id

    generated = generated or {}
    counts: dict[str, int] = {}
    items: list[dict] = []
    for entry in raw["items"]:
        written = generated.get(public_id(entry))
        if written and written.get("inputHash") != item_hash(entry):
            written = None
        categories = entry["categories"] or [written["category"] if written else "other"]
        for category in categories:
            counts[category] = counts.get(category, 0) + 1
        summary = lead(clean_text(entry["bodyHtml"]), sentences=2, limit=300)
        items.append({
            "id": public_id(entry),
            "date": entry["date"],
            "url": entry["url"],
            "title": {"ko": written["title"] if written else entry["title"], "en": entry["title"]},
            "summary": {"ko": written["summary"] if written else summary, "en": summary},
            "categories": categories,
            "products": entry["products"],
            "sessions": [],
        })
```

`publish_whatsnew`는 작업 파일을 읽어 넘긴다.

```python
def publish_whatsnew(store: LocalStore, raw: dict) -> dict:
    from reinvent.generate.whatsnew import load_generated

    public = build_whatsnew(raw, load_generated(store, raw["year"]))
    store.write_json(f"public/data/whatsnew/{raw['year']}.json", public)
    return public
```

- [ ] **Step 8: CLI 명령을 더한다**

`src/reinvent/cli.py`:

```python
from reinvent.generate.whatsnew import generate_whatsnew


def generate_whats_new(store: LocalStore, args: argparse.Namespace) -> None:
    key = whatsnew_key(args.year)
    if not store.exists(key):
        raise ReinventError(f"{key} is missing: run collect-whatsnew --year {args.year} first")
    result = generate_whatsnew(
        store, store.read_json(key), sonnet(),
        batch_size=args.batch_size, concurrency=args.concurrency, limit=args.limit,
    )
    report(result)
```

`COMMANDS`에 `"generate-whatsnew": generate_whats_new`를 더한다. `--batch-size`의 기본값은 명령마다 다르므로 `main`의 공통 인자에서 `--batch-size`의 `default`를 `None`으로 바꾸고, 두 핸들러에서 `args.batch_size or 20`(초록)과 `args.batch_size or 15`(What's New)를 쓴다.

`tests/test_cli.py`에 더한다.

```python
def test_generate_whatsnew_then_build(tmp_path, monkeypatch, capsys):
    from reinvent import cli
    from reinvent.generate.bedrock import Usage

    store = LocalStore(tmp_path)
    store.write_json("raw/whatsnew/2026.json", {"year": 2026, "from": "2026-11-01", "to": "2026-12-04", "items": [{
        "id": "whats-new-v2#launch-a", "date": "2026-11-17", "postedAt": "2026-11-17T18:00:00Z",
        "title": "Introducing A", "url": "https://aws.amazon.com/a/",
        "bodyHtml": "<p>A is new. It helps.</p>", "products": [], "categories": [],
    }]})

    class Fake:
        model = "fake-sonnet"

        def complete(self, prompt, schema, max_tokens):
            return {"items": [{"id": "launch-a", "title": "A 출시",
                               "summary": "A가 새로 나왔습니다. 여러 작업에 도움이 됩니다.", "category": "compute"}]}, Usage(10, 5)

    monkeypatch.setattr(cli, "sonnet", lambda: Fake())
    assert cli.main(["--data-dir", str(tmp_path), "generate-whatsnew", "--year", "2026"]) == 0
    assert cli.main(["--data-dir", str(tmp_path), "build-whatsnew", "--year", "2026"]) == 0
    item = store.read_json("public/data/whatsnew/2026.json")["items"][0]
    assert (item["title"]["ko"], item["categories"]) == ("A 출시", ["compute"])
```

- [ ] **Step 9: 전체 테스트를 돌리고 커밋한다**

Run: `uv run pytest -q`
Expected: 모두 통과

```bash
git add src/reinvent tests
git commit -m "feat: generate Korean titles and summaries for What's New

Claude-Session: <session-url>"
```

---

### Task 4: 썸네일 수집과 올리기

2025 영상의 썸네일을 받아 `public/img/<연도>/<세션 키>.jpg`에 둔다. 화면은 이 파일만 보여 주고 재생 전에는 YouTube에 요청하지 않는다.

**Files:**
- Create: `src/reinvent/collectors/thumbnails.py`, `tests/test_collect_thumbnails.py`
- Modify: `src/reinvent/cli.py`, `tests/test_cli.py`, `scripts/publish-data.sh`, `docs/runbooks/deploy.md`

**Interfaces:**
- Consumes (Task 2): `reinvent.cli.load_normalized`
- Produces: `reinvent.collectors.thumbnails.thumb_key(year, key) -> "public/img/<year>/<key>.jpg"`, `ThumbResult(saved: int, kept: int, missing: list[str])`, `collect_thumbnails(client, store, sessions, year, *, pause=0.2, sleep=time.sleep, limit=None) -> ThumbResult`; CLI 명령 `collect-thumbnails --year N [--limit N]`

- [ ] **Step 1: 실패하는 테스트를 쓴다**

`tests/test_collect_thumbnails.py`:

```python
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
```

- [ ] **Step 2: 실패를 확인한다**

Run: `uv run pytest tests/test_collect_thumbnails.py -q`
Expected: FAIL, `ModuleNotFoundError`

- [ ] **Step 3: 수집기를 쓴다**

`src/reinvent/collectors/thumbnails.py`:

```python
from __future__ import annotations

import time
from collections.abc import Callable
from dataclasses import dataclass, field

import httpx

from reinvent.errors import CollectError
from reinvent.normalize.model import Session
from reinvent.store import LocalStore

HOST = "https://i.ytimg.com/vi"
SIZES = ("maxresdefault", "hqdefault")  # 1280x720 first, then the size every video has
MIN_BYTES = 2000  # the "no image" placeholder is smaller


def thumb_key(year: int, key: str) -> str:
    return f"public/img/{year}/{key}.jpg"


@dataclass
class ThumbResult:
    saved: int = 0
    kept: int = 0
    missing: list[str] = field(default_factory=list)


def _fetch(client: httpx.Client, video_id: str) -> bytes | None:
    for size in SIZES:
        response = client.get(f"{HOST}/{video_id}/{size}.jpg")
        if response.status_code == 404:
            continue
        if response.status_code != 200:
            raise CollectError(f"thumbnail host answered {response.status_code} for {video_id}")
        if response.headers.get("content-type", "").startswith("image/jpeg") and len(response.content) >= MIN_BYTES:
            return response.content
    return None


def collect_thumbnails(
    client: httpx.Client,
    store: LocalStore,
    sessions: list[Session],
    year: int,
    *,
    pause: float = 0.2,
    sleep: Callable[[float], None] = time.sleep,
    limit: int | None = None,
) -> ThumbResult:
    """Store one still image per video. Files that exist are kept, so a rerun only fetches new videos."""
    result = ThumbResult()
    for session in sessions:
        if session.video is None:
            continue
        target = thumb_key(year, session.key)
        if store.exists(target):
            result.kept += 1
            continue
        if limit is not None and result.saved >= limit:
            break
        data = _fetch(client, session.video.id)
        if data is None:
            result.missing.append(session.key)
            continue
        store.write_bytes(target, data)
        result.saved += 1
        sleep(pause)
    return result
```

- [ ] **Step 4: 통과를 확인한다**

Run: `uv run pytest tests/test_collect_thumbnails.py -q`
Expected: 4 passed

- [ ] **Step 5: CLI 명령과 테스트를 더한다**

`src/reinvent/cli.py`:

```python
from reinvent.collectors.thumbnails import collect_thumbnails


def collect_thumbs(store: LocalStore, args: argparse.Namespace) -> None:
    normalized = load_normalized(store, args.year)
    with httpx.Client(timeout=30, headers={"user-agent": "Mozilla/5.0"}) as client:
        result = collect_thumbnails(client, store, normalized.sessions, args.year, limit=args.limit)
    print(f"thumbnails saved: {result.saved}  kept: {result.kept}  missing: {len(result.missing)}")
```

`COMMANDS`에 `"collect-thumbnails": collect_thumbs`를 더하고, `main`의 등록 반복문에서 이 명령에 `--limit`(정수, 기본 `None`)을 더한다.

`tests/test_cli.py`에 더한다.

```python
def test_collect_thumbnails_reports_counts(tmp_path, monkeypatch, capsys):
    from reinvent import cli
    from reinvent.collectors.thumbnails import ThumbResult

    store = LocalStore(tmp_path)
    store.write_json("raw/catalog/2026/sessions-2026-11-18.json", {"total": 1, "items": [{
        "code": "AIM333", "title": "T", "type": "Chalk talk", "abstract": "A.",
        "attributevalues": [], "times": [], "participants": [],
    }]})
    monkeypatch.setattr(cli, "collect_thumbnails", lambda *args, **options: ThumbResult(saved=3, kept=2, missing=["x"]))
    assert cli.main(["--data-dir", str(tmp_path), "collect-thumbnails", "--year", "2026"]) == 0
    assert "thumbnails saved: 3  kept: 2  missing: 1" in capsys.readouterr().out
```

- [ ] **Step 6: `scripts/publish-data.sh`의 올리기 부분을 바꾼다**

`BUCKET=` 줄 아래의 `aws s3 sync` 두 줄과 `echo` 줄을 다음으로 바꾼다. 데이터는 5분, 그림은 하루 동안 캐시한다. `raw/`와 `work/`는 공개되지 않는다.

```bash
aws s3 sync "$DATA/public/" "s3://$BUCKET/public/" \
  --exclude "img/*" --delete --cache-control "public, max-age=300" --only-show-errors
if [ -d "$DATA/public/img" ]; then
  aws s3 sync "$DATA/public/img/" "s3://$BUCKET/public/img/" \
    --delete --cache-control "public, max-age=86400" --only-show-errors
fi
for private in raw work; do
  if [ -d "$DATA/$private" ]; then
    aws s3 sync "$DATA/$private/" "s3://$BUCKET/$private/" --only-show-errors
  fi
done

echo "published $(find "$DATA/public" -type f | wc -l) public files"
```

Run: `bash -n scripts/publish-data.sh`
Expected: 출력 없음

- [ ] **Step 7: 운영 문서의 "다시 배포" 표에서 데이터 줄을 바꾼다**

`docs/runbooks/deploy.md`의 `| 데이터 | ... |` 줄을 다음 두 줄로 바꾼다.

```markdown
| 데이터 | `uv run reinvent build --year <연도>`, `uv run reinvent build-whatsnew --year <연도>`, `scripts/publish-data.sh` |
| 생성한 글과 썸네일 | `uv run reinvent generate-abstracts --year 2026`, `uv run reinvent generate-whatsnew --year <연도>`, `uv run reinvent collect-thumbnails --year 2025`을 돌린 뒤 위의 데이터 줄을 실행한다. 생성 명령은 Bedrock의 Sonnet 5.5를 부르므로 비용이 든다. 이미 만든 항목은 다시 만들지 않는다 |
```

- [ ] **Step 8: 전체 테스트를 돌리고 커밋한다**

Run: `uv run pytest -q`
Expected: 모두 통과

```bash
git add src/reinvent tests scripts/publish-data.sh docs/runbooks/deploy.md
git commit -m "feat: collect video thumbnails and publish images and work files

Claude-Session: <session-url>"
```

---
### Task 5: 웹 기반 (스타일, 글꼴, 문구, 머리와 바닥, 테마)

시안의 스타일을 `web/`으로 옮기고, 모든 화면이 쓰는 머리와 바닥, 언어와 연도와 테마 전환을 만든다. 홈의 내용은 Task 7에서 바꾸므로 이 과업에서는 지금의 세션 수 표시를 그대로 둔다.

**Files:**
- Create: `web/vitest.config.ts`, `web/app/globals.css`, `web/lib/types.ts`, `web/lib/format.ts`, `web/lib/format.test.ts`, `web/lib/nav.ts`, `web/lib/nav.test.ts`, `web/lib/theme.ts`, `web/lib/theme.test.ts`, `web/lib/text/ko.ts`, `web/lib/text/en.ts`, `web/lib/text/index.ts`, `web/lib/text/text.test.ts`, `web/components/site-header.tsx`, `web/components/site-footer.tsx`, `web/components/theme-toggle.tsx`, `web/app/[lang]/[year]/layout.tsx`
- Modify: `web/package.json`, `web/package-lock.json`, `web/lib/site.ts`, `web/lib/site.test.ts`, `web/app/[lang]/layout.tsx`, `web/app/[lang]/page.tsx`, `web/app/[lang]/session-count.tsx`, `web/.dockerignore`, `.gitignore`
- 이미 있는 파일: `web/app/fonts/ri-mono-400.woff2`, `web/app/fonts/ri-mono-700.woff2` (D2Coding에서 숫자와 영문만 남긴 글꼴, 글꼴 이름은 "RI Mono")

**Interfaces:**
- Produces (`web/lib/site.ts`): `LANGS`, `Lang`, `YEARS`, `Year`, `DEFAULT_YEAR: Year = 2026`, `isLang(value)`, `toYear(value: string): Year | null`, `KEY_PATTERN = /^\d{4}-[A-Za-z0-9_-]{1,60}$/`, `EVENTS: Record<Year, { start: string; end: string; utcOffsetMinutes: number; hasSchedule: boolean }>`, `indexUrl(year, lang)`, `sessionUrl(year, key)`, `whatsNewUrl(year)`. `TEXT`는 지운다.
- Produces (`web/lib/types.ts`): 아래 Step 3의 타입 전부
- Produces (`web/lib/format.ts`): `pad`, `clock(sec)`, `dateParts(iso)`, `shortDate(iso, lang)`, `longDate(iso, lang)`, `monthDay(iso)`, `count(n)`, `toMinutes("16:00")`, `todayIso(now?)`, `eventPhase(today, event)`
- Produces (`web/lib/nav.ts`): `Section`, `Place`, `parsePath(pathname)`, `homeHref(lang, year)`, `sectionHref(lang, year, section)`, `sessionHref(lang, year, key)`, `langHref(pathname, lang)`, `yearHref(pathname, year)`
- Produces (`web/lib/theme.ts`): `THEME_KEY = "ri.theme"`, `nextTheme(current, systemDark)`, `THEME_SCRIPT`
- Produces (`web/lib/text`): `text(lang): Text`, 타입 `Text`
- Produces: `<SiteHeader lang />`, `<SiteFooter lang />`

- [ ] **Step 1: 의존성과 테스트 설정**

```bash
cd web && npm install react-markdown@^10 remark-gfm@^4 pretendard@1.3.9
```

`web/vitest.config.ts`:

```ts
import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL(".", import.meta.url)) } },
  test: { environment: "node", include: ["**/*.test.ts", "**/*.test.tsx"], exclude: ["node_modules/**", ".next/**"] },
});
```

`web/.dockerignore`에 `public/data`와 `public/img` 두 줄을 더한다. 루트 `.gitignore`의 "web build output" 묶음에 `web/public/data`와 `web/public/img`를 더한다(로컬 미리보기가 만드는 링크).

- [ ] **Step 2: `site.ts`를 넓히고 테스트를 고친다**

`web/lib/site.ts` 전체:

```ts
export const LANGS = ["ko", "en"] as const;
export type Lang = (typeof LANGS)[number];

export const YEARS = [2026, 2025] as const;
export type Year = (typeof YEARS)[number];
export const DEFAULT_YEAR: Year = 2026;

export function isLang(value: string): value is Lang {
  return (LANGS as readonly string[]).includes(value);
}

export function toYear(value: string): Year | null {
  const year = YEARS.find((candidate) => String(candidate) === value);
  return year ?? null;
}

/** Session keys look like "2026-ANT319" or "2025-yt-<videoId>". */
export const KEY_PATTERN = /^\d{4}-[A-Za-z0-9_-]{1,60}$/;

export type EventInfo = { start: string; end: string; utcOffsetMinutes: number; hasSchedule: boolean };

/** Event weeks. Times in the data are local to Las Vegas (UTC-8 on these dates). */
export const EVENTS: Record<Year, EventInfo> = {
  2026: { start: "2026-11-30", end: "2026-12-04", utcOffsetMinutes: -480, hasSchedule: true },
  2025: { start: "2025-12-01", end: "2025-12-05", utcOffsetMinutes: -480, hasSchedule: false },
};

export function indexUrl(year: Year, lang: Lang): string {
  return `/data/${year}/index.${lang}.json`;
}

export function sessionUrl(year: Year, key: string): string {
  return `/data/${year}/sessions/${key}.json`;
}

export function whatsNewUrl(year: Year): string {
  return `/data/whatsnew/${year}.json`;
}
```

`web/lib/site.test.ts`에서 `TEXT`를 쓰는 검사를 지우고 다음을 더한다.

```ts
it("parses years and builds data paths", () => {
  expect(toYear("2026")).toBe(2026);
  expect(toYear("2027")).toBeNull();
  expect(toYear("")).toBeNull();
  expect(sessionUrl(2025, "2025-CMP307")).toBe("/data/2025/sessions/2025-CMP307.json");
  expect(whatsNewUrl(2026)).toBe("/data/whatsnew/2026.json");
  expect(KEY_PATTERN.test("2025-yt-Sh0Ro00_rpA")).toBe(true);
  expect(KEY_PATTERN.test("../etc")).toBe(false);
});
```

- [ ] **Step 3: 데이터 타입을 쓴다**

`web/lib/types.ts`:

```ts
import type { Lang } from "./site";

export type Option<T = string> = { id: T; label: string };

export type Facets = {
  topic: Option[]; service: Option[]; role: Option[]; industry: Option[]; interest: Option[];
  type: Option[]; venue: Option[]; level: Option<number>[]; day: Option[];
};

export type Slot = { date: string; start: string; end: string; venue: string | null; room: string | null };

export type IndexSession = {
  key: string; code: string | null; title: string; oneLine: string;
  type: string | null; level: number | null;
  topics: string[]; services: string[]; roles: string[]; industries: string[]; interests: string[];
  times: Slot[]; speakers: string[];
  video: { id: string; durationSec: number } | null;
  hasDetail: boolean; newLaunch: boolean;
};

export type IndexFile = { year: number; lang: Lang; generatedAt: string; facets: Facets; sessions: IndexSession[] };

export type Both<T = string> = { ko: T; en: T };
export type Summary = { text: string; points: string[] };

export type SessionDetail = {
  key: string; year: number; code: string | null;
  title: Both; oneLine?: Both; abstract: Both;
  type: string | null; level: number | null;
  tags: { topics: string[]; services: string[]; roles: string[]; industries: string[]; interests: string[] };
  speakers: { name: string; company: string | null; title: string | null }[];
  times: Slot[];
  video: { id: string; url: string; durationSec: number; publishedAt: string; thumb?: string | null } | null;
  summary: Both<Summary | null> | null;
  detail: Both<string | null> | null;
  chapters: { startSec: number; title: Both }[];
  whatsNew: { id: string; relation: "covered" | "related"; reason: Both }[];
  related: string[];
  download: string | null;
  source: { abstract: string; transcript: boolean };
  generated: { model: string; at: string; promptVersion: string } | null;
};

export type NewsItem = {
  id: string; date: string; url: string; title: Both; summary: Both;
  categories: string[]; products: string[];
  sessions: { key: string; relation: "covered" | "related"; reason: Both }[];
};

export type WhatsNewFile = {
  year: number; range: { from: string; to: string };
  categories: { id: string; label: Both; count: number }[];
  items: NewsItem[];
};
```

- [ ] **Step 4: 형식, 경로, 테마의 실패하는 테스트를 쓴다**

`web/lib/format.test.ts`:

```ts
import { describe, expect, it } from "vitest";

import { clock, count, dateParts, eventPhase, longDate, monthDay, shortDate, toMinutes, todayIso } from "./format";

describe("format", () => {
  it("writes durations", () => {
    expect(clock(0)).toBe("00:00");
    expect(clock(585)).toBe("09:45");
    expect(clock(3725)).toBe("1:02:05");
  });

  it("writes dates in both languages", () => {
    expect(dateParts("2026-11-30")).toEqual({ y: 2026, m: 11, d: 30, wd: 1 });
    expect(shortDate("2026-11-30", "ko")).toBe("11.30 (월)");
    expect(shortDate("2026-12-01", "en")).toBe("TUE DEC 1");
    expect(longDate("2025-12-03", "ko")).toBe("2025년 12월 3일");
    expect(longDate("2025-12-03", "en")).toBe("Dec 3, 2025");
    expect(monthDay("2026-12-04")).toBe("12.04");
  });

  it("counts and converts clock times", () => {
    expect(count(1975)).toBe("1,975");
    expect(toMinutes("16:30")).toBe(990);
    expect(todayIso(new Date(2026, 10, 18, 9))).toBe("2026-11-18");
  });

  it("places today against the event week", () => {
    const event = { start: "2026-11-30", end: "2026-12-04" };
    expect(eventPhase("2026-11-18", event)).toEqual({ phase: "before", days: 12 });
    expect(eventPhase("2026-11-30", event)).toEqual({ phase: "during", day: 1 });
    expect(eventPhase("2026-12-04", event)).toEqual({ phase: "during", day: 5 });
    expect(eventPhase("2026-12-05", event)).toEqual({ phase: "after" });
  });
});
```

`web/lib/nav.test.ts`:

```ts
import { describe, expect, it } from "vitest";

import { homeHref, langHref, parsePath, sectionHref, sessionHref, yearHref } from "./nav";

describe("nav", () => {
  it("reads the language, year and section from a path", () => {
    expect(parsePath("/ko")).toEqual({ lang: "ko", year: 2026, section: "home", sessionKey: null });
    expect(parsePath("/en/2025")).toEqual({ lang: "en", year: 2025, section: "home", sessionKey: null });
    expect(parsePath("/ko/2026/sessions")).toEqual({ lang: "ko", year: 2026, section: "sessions", sessionKey: null });
    expect(parsePath("/ko/2025/sessions/2025-CMP307")).toEqual({ lang: "ko", year: 2025, section: "sessions", sessionKey: "2025-CMP307" });
    expect(parsePath("/en/2026/whats-new").section).toBe("whats-new");
    expect(parsePath("/").lang).toBe("ko");
  });

  it("builds links", () => {
    expect(homeHref("ko", 2026)).toBe("/ko");
    expect(homeHref("ko", 2025)).toBe("/ko/2025");
    expect(sectionHref("en", 2025, "agenda")).toBe("/en/2025/agenda");
    expect(sectionHref("en", 2026, "home")).toBe("/en");
    expect(sessionHref("ko", 2025, "2025-CMP307")).toBe("/ko/2025/sessions/2025-CMP307");
  });

  it("keeps the screen when the language changes", () => {
    expect(langHref("/ko", "en")).toBe("/en");
    expect(langHref("/ko/2025/sessions/2025-CMP307", "en")).toBe("/en/2025/sessions/2025-CMP307");
    expect(langHref("/", "en")).toBe("/en");
  });

  it("keeps the section when the year changes and leaves a session detail for the list", () => {
    expect(yearHref("/ko", 2025)).toBe("/ko/2025");
    expect(yearHref("/ko/2025", 2026)).toBe("/ko");
    expect(yearHref("/en/2026/agenda", 2025)).toBe("/en/2025/agenda");
    expect(yearHref("/ko/2026/sessions/2026-ANT319", 2025)).toBe("/ko/2025/sessions");
  });
});
```

`web/lib/theme.test.ts`:

```ts
import { describe, expect, it } from "vitest";

import { THEME_KEY, THEME_SCRIPT, nextTheme } from "./theme";

describe("theme", () => {
  it("switches away from what is shown now", () => {
    expect(nextTheme("dark", false)).toBe("light");
    expect(nextTheme("light", true)).toBe("dark");
    expect(nextTheme(undefined, true)).toBe("light");
    expect(nextTheme(undefined, false)).toBe("dark");
  });

  it("restores the stored theme before the first paint", () => {
    expect(THEME_SCRIPT).toContain(THEME_KEY);
    expect(THEME_SCRIPT).toContain("dataset.theme");
    expect(THEME_SCRIPT).toContain("catch");
  });
});
```

Run: `cd web && npm test`
Expected: 새 테스트 파일 세 개가 FAIL (모듈 없음)

- [ ] **Step 5: 세 모듈을 쓴다**

`web/lib/format.ts`:

```ts
import type { Lang } from "./site";

const WEEKDAYS: Record<Lang, string[]> = {
  ko: ["일", "월", "화", "수", "목", "금", "토"],
  en: ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"],
};
const MONTHS_UPPER = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAY_MS = 86_400_000;

export const pad = (value: number): string => String(value).padStart(2, "0");

/** "1:02:05" or "09:45". */
export function clock(sec: number): string {
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return (h ? `${h}:${pad(m)}` : pad(m)) + `:${pad(s)}`;
}

export function dateParts(iso: string): { y: number; m: number; d: number; wd: number } {
  const [y, m, d] = iso.split("-").map(Number);
  return { y, m, d, wd: new Date(Date.UTC(y, m - 1, d)).getUTCDay() };
}

export function weekday(iso: string, lang: Lang): string {
  return WEEKDAYS[lang][dateParts(iso).wd];
}

export function monthName(month: number, lang: Lang): string {
  return lang === "ko" ? `${month}월` : MONTHS_UPPER[month - 1];
}

export function monthDay(iso: string): string {
  const { m, d } = dateParts(iso);
  return `${pad(m)}.${pad(d)}`;
}

export function shortDate(iso: string, lang: Lang): string {
  const { m, d } = dateParts(iso);
  return lang === "ko" ? `${m}.${pad(d)} (${weekday(iso, lang)})` : `${weekday(iso, lang)} ${MONTHS_UPPER[m - 1]} ${d}`;
}

export function longDate(iso: string, lang: Lang): string {
  const { y, m, d } = dateParts(iso);
  return lang === "ko" ? `${y}년 ${m}월 ${d}일` : `${MONTHS[m - 1]} ${d}, ${y}`;
}

export const count = (value: number): string => value.toLocaleString("en-US");

export function toMinutes(time: string): number {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
}

export function todayIso(now: Date = new Date()): string {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function dayNumber(iso: string): number {
  const { y, m, d } = dateParts(iso);
  return Date.UTC(y, m - 1, d) / DAY_MS;
}

export type Phase = { phase: "before"; days: number } | { phase: "during"; day: number } | { phase: "after" };

export function eventPhase(today: string, event: { start: string; end: string }): Phase {
  const now = dayNumber(today), start = dayNumber(event.start), end = dayNumber(event.end);
  if (now < start) return { phase: "before", days: start - now };
  if (now > end) return { phase: "after" };
  return { phase: "during", day: now - start + 1 };
}
```

`web/lib/nav.ts`:

```ts
import { DEFAULT_YEAR, type Lang, type Year, isLang, toYear } from "./site";

export type Section = "home" | "sessions" | "agenda" | "whats-new";
export type Place = { lang: Lang; year: Year; section: Section; sessionKey: string | null };

export function parsePath(pathname: string): Place {
  const [first, second, third, fourth] = pathname.split("/").filter(Boolean);
  const lang: Lang = first && isLang(first) ? first : "ko";
  const year = (second ? toYear(second) : null) ?? DEFAULT_YEAR;
  const section: Section = third === "sessions" || third === "agenda" || third === "whats-new" ? third : "home";
  return { lang, year, section, sessionKey: section === "sessions" && fourth ? fourth : null };
}

export function homeHref(lang: Lang, year: Year): string {
  return year === DEFAULT_YEAR ? `/${lang}` : `/${lang}/${year}`;
}

export function sectionHref(lang: Lang, year: Year, section: Section): string {
  return section === "home" ? homeHref(lang, year) : `/${lang}/${year}/${section}`;
}

export function sessionHref(lang: Lang, year: Year, key: string): string {
  return `/${lang}/${year}/sessions/${key}`;
}

/** The same screen in another language. */
export function langHref(pathname: string, lang: Lang): string {
  const parts = pathname.split("/").filter(Boolean);
  if (parts.length === 0) return `/${lang}`;
  parts[0] = lang;
  return `/${parts.join("/")}`;
}

/** The same section in another year. A session detail leads to that year's list. */
export function yearHref(pathname: string, year: Year): string {
  const place = parsePath(pathname);
  return sectionHref(place.lang, year, place.section);
}
```

`web/lib/theme.ts`:

```ts
export const THEME_KEY = "ri.theme";

export type Theme = "light" | "dark";

/** The theme to switch to, given the attribute on <html> (if any) and the system setting. */
export function nextTheme(current: string | undefined, systemDark: boolean): Theme {
  const dark = current === "dark" || (current !== "light" && systemDark);
  return dark ? "light" : "dark";
}

/** Runs in <head> before the first paint, so a stored choice never flashes the other theme. */
export const THEME_SCRIPT =
  `try{var t=localStorage.getItem("${THEME_KEY}");if(t==="light"||t==="dark")document.documentElement.dataset.theme=t}catch(e){}`;
```

Run: `cd web && npm test`
Expected: 모두 통과

- [ ] **Step 6: `globals.css`를 만든다**

`docs/design/prototype/styles.css`를 `web/app/globals.css`로 복사한 뒤 다섯 곳을 바꾼다.

1. 파일 맨 위에 글꼴을 선언한다.

```css
@font-face { font-family: "RI Mono"; font-weight: 400; font-style: normal; font-display: swap; src: url("./fonts/ri-mono-400.woff2") format("woff2"); }
@font-face { font-family: "RI Mono"; font-weight: 700; font-style: normal; font-display: swap; src: url("./fonts/ri-mono-700.woff2") format("woff2"); }
```

2. `--mono`를 `"RI Mono", ui-monospace, "SF Mono", Menlo, Consolas, monospace`로 바꾼다.
3. `:root[data-theme="dark"] { ... }` 묶음을 같은 내용의 두 묶음으로 바꾼다. 저장한 선택이 없으면 시스템 설정을 따른다.

```css
@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) { /* 시안의 다크 값 전부 */ }
}
:root[data-theme="dark"] { /* 시안의 다크 값 전부 */ }
```

4. `.note`와 `.sample` 규칙은 시안 전용이므로 지운다.
5. 테마 버튼의 글자와 아이콘은 CSS가 고른다(서버는 테마를 모른다). `.theme svg` 규칙 아래에 더한다.

```css
.theme svg { display: inline-block; }
.theme .to-light, .theme .icon-sun { display: none; }
:root[data-theme="dark"] .theme .to-light, :root[data-theme="dark"] .theme .icon-sun { display: inline-block; }
:root[data-theme="dark"] .theme .to-dark, :root[data-theme="dark"] .theme .icon-moon { display: none; }
@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) .theme .to-light, :root:not([data-theme="light"]) .theme .icon-sun { display: inline-block; }
  :root:not([data-theme="light"]) .theme .to-dark, :root:not([data-theme="light"]) .theme .icon-moon { display: none; }
}
```

그다음 `/* Footer */` 묶음 앞에 새 화면의 규칙을 더한다.

```css
/* Page head (list, agenda, What's New) */
.phead { display: flex; align-items: flex-end; justify-content: space-between; gap: 16px 24px; flex-wrap: wrap; margin: 24px 0 16px; }
.phead h1 { margin: 0; font-size: 28px; line-height: 1.3; font-weight: 800; letter-spacing: -0.02em; }
.phead p { margin: 4px 0 0; font-size: 14px; color: var(--text-2); max-width: 52em; }
.phead-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.seg-page { display: inline-flex; border: 1px solid var(--text-2); border-radius: var(--r-control); overflow: hidden; }
.seg-page button { background: var(--surface); border: 0; height: 38px; padding: 0 14px; font-size: 14px; font-weight: 600; color: var(--text-2); cursor: pointer; }
.seg-page button + button { border-left: 1px solid var(--text-2); }
.seg-page button[aria-pressed="true"] { background: var(--text); color: var(--surface); }
.select { height: 40px; padding: 0 10px; border: 1px solid var(--text-2); border-radius: var(--r-control); background: var(--surface); font-size: 14px; }
.input { width: 100%; height: 44px; padding: 0 14px; border: 1px solid var(--text-2); border-radius: var(--r-control); background: var(--surface); }
.check { display: inline-flex; align-items: center; gap: 8px; font-size: 14px; cursor: pointer; }
.check input { accent-color: var(--text); }
.state { margin: 32px 0; padding: 24px; }
.state p { margin: 0 0 14px; }
.empty { padding: 32px 0; color: var(--text-2); }
.empty b { display: block; color: var(--text); font-size: 17px; margin-bottom: 4px; }

/* Session list */
.lgrid { display: grid; grid-template-columns: 264px minmax(0, 1fr); gap: 24px; align-items: start; }
.filters { padding: 4px 16px 12px; }
.filters details { border-top: 1px solid var(--line-soft); }
.filters details:first-of-type { border-top: 0; }
.filters summary { display: flex; justify-content: space-between; align-items: center; padding: 12px 0; font-size: 14px; font-weight: 700; cursor: pointer; list-style: none; }
.filters summary::-webkit-details-marker { display: none; }
.filters summary .n { font: 400 12px var(--mono); color: var(--text-2); }
.filters .check { padding: 10px 0; }
.fopts { margin: 0 0 12px; padding: 0; list-style: none; max-height: 248px; overflow-y: auto; }
.fopts label { display: grid; grid-template-columns: 18px minmax(0, 1fr) auto; gap: 8px; align-items: start; padding: 4px 0; font-size: 14px; line-height: 1.4; cursor: pointer; }
.fopts input { margin: 3px 0 0; accent-color: var(--text); }
.fopts .n { font: 12px/1.7 var(--mono); color: var(--text-2); }
.fopts label.zero { color: var(--text-2); }
.ffind { width: 100%; height: 34px; margin: 0 0 8px; padding: 0 10px; border: 1px solid var(--line); border-radius: var(--r-control); background: var(--surface); font-size: 14px; }
.active { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin: 12px 0 0; padding: 0; list-style: none; font-size: 14px; }
.active button { display: inline-flex; align-items: center; gap: 6px; padding: 3px 10px; border: 1px solid var(--text); border-radius: 999px; background: var(--surface); cursor: pointer; }
.active .clear { border-color: transparent; color: var(--link); padding-left: 4px; }
.results { padding: 4px 24px 8px; }
.results-foot { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 16px 0; font-size: 14px; color: var(--text-2); }
.srow-main { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 12px; align-items: start; }
.srow .one { margin: 4px 0 0; font-size: 14px; line-height: 1.55; max-width: 60em; }
.pin { display: inline-flex; align-items: center; gap: 6px; height: 32px; padding: 0 10px; border: 1px solid var(--line); border-radius: var(--r-control); background: var(--surface); font-size: 13px; font-weight: 600; color: var(--text-2); cursor: pointer; white-space: nowrap; }
.pin:hover { border-color: var(--text-2); color: var(--text); }
.pin[aria-pressed="true"] { border-color: var(--text); color: var(--text); }
.pin svg { width: 13px; height: 13px; }
.tablewrap { overflow-x: auto; }
.stable { width: 100%; border-collapse: collapse; font-size: 14px; }
.stable th { text-align: left; padding: 10px 12px; font-size: 13px; font-weight: 700; color: var(--text-2); border-bottom: 1px solid var(--line); white-space: nowrap; }
.stable td { padding: 10px 12px; border-bottom: 1px solid var(--line-soft); vertical-align: top; }
.stable tr:last-child td { border-bottom: 0; }
.stable .mono { font-size: 13px; white-space: nowrap; }

/* Agenda */
.aday { margin-top: 24px; }
.aday h2 { display: flex; align-items: baseline; gap: 10px; margin: 0 0 10px; font-size: 18px; font-weight: 700; }
.aday h2 .mono { font-size: 22px; font-weight: 400; }
.aday h2 small { font-size: 13px; font-weight: 400; color: var(--text-2); }
.alist { margin: 0; padding: 0 24px; list-style: none; }
.aitem { display: grid; grid-template-columns: 112px minmax(0, 1fr) auto; gap: 16px; padding: 14px 0; border-top: 1px solid var(--line-soft); align-items: start; }
.alist > li:first-child { border-top: 0; }
.aitem time { font: 14px/1.5 var(--mono); }
.aitem h3 { margin: 0; font-size: 16px; line-height: 1.4; font-weight: 600; }
.aitem .tagline { margin: 4px 0 0; font-size: 13px; color: var(--text-2); }
.badge { display: inline-block; margin-right: 8px; padding: 1px 6px; border: 1px solid var(--line); border-radius: 4px; font-size: 12px; font-weight: 600; color: var(--text-2); }
.badge.mine { border-color: var(--text); color: var(--text); }
.travel { padding: 6px 0 6px 128px; border-top: 1px dashed var(--line); font-size: 13px; color: var(--text-2); }
.prefs-box { margin-top: 16px; }
.prefs-box > summary { padding: 12px 18px; font-size: 14px; font-weight: 600; cursor: pointer; }
.prefs-box .pick-form { border-right: 0; border-top: 1px solid var(--line); }

/* What's New */
.wgroup { margin-top: 24px; }
.wgroup h2 { margin: 0 0 10px; font-size: 16px; font-weight: 700; }
.wgroup h2 .mono { font-weight: 400; }
.wlist { margin: 0; padding: 0 24px; list-style: none; }
.witem { padding: 14px 0; border-top: 1px solid var(--line-soft); }
.wlist > li:first-child { border-top: 0; }
.witem h3 { margin: 0; font-size: 16px; line-height: 1.45; font-weight: 600; }
.witem .orig { margin: 2px 0 0; font-size: 13px; color: var(--text-2); }
.witem .sum { margin: 6px 0 0; font-size: 14px; line-height: 1.65; max-width: 60em; }
.witem .tags { margin-top: 8px; }
.witem .tags li { padding: 1px 8px; border: 1px solid var(--line); border-radius: 999px; font-size: 12px; color: var(--text-2); }

/* Session detail: schedule, speakers, abstract */
.slots { margin: 0; padding: 4px 20px; list-style: none; }
.slots li { display: grid; grid-template-columns: 150px minmax(0, 1fr) auto; gap: 16px; padding: 12px 0; border-top: 1px solid var(--line-soft); font-size: 15px; align-items: start; }
.slots li:first-child { border-top: 0; }
.slots time { font: 14px/1.6 var(--mono); }
.slots small { display: block; font-size: 13px; color: var(--text-2); }
.people { margin: 0; padding: 0; list-style: none; font-size: 14px; line-height: 1.45; }
.people li { padding: 7px 0; border-top: 1px solid var(--line-soft); }
.people li:first-child { border-top: 0; padding-top: 2px; }
.people small { display: block; font-size: 13px; color: var(--text-2); }
.abstract { margin: 0; max-width: 46em; line-height: 1.75; }
.subhead { margin: 24px 0 8px; font-size: 14px; font-weight: 700; color: var(--text-2); }
.md .seek { padding: 0; border: 0; background: none; color: var(--link); font: 0.92em var(--mono); cursor: pointer; }
.md .seek:hover { text-decoration: underline; }
```

파일 끝의 `@media (max-width: 980px)` 묶음 안에 더한다.

```css
  .lgrid { grid-template-columns: minmax(0, 1fr); }
  .aitem { grid-template-columns: 96px minmax(0, 1fr); }
  .aitem .pin { grid-column: 2; justify-self: start; }
  .travel { padding-left: 112px; }
```

`@media (max-width: 760px)` 묶음 안에 더한다.

```css
  .phead h1 { font-size: 24px; }
  .results, .alist, .wlist { padding-left: 16px; padding-right: 16px; }
  .srow-main { grid-template-columns: minmax(0, 1fr); }
  .slots li { grid-template-columns: minmax(0, 1fr); gap: 2px; }
```

- [ ] **Step 7: 문구 파일을 만든다**

`web/lib/text/ko.ts`는 `docs/design/prototype/i18n.js`의 `window.TEXT.ko`를 옮긴다. `note`, `noteBody`, `sample`, `soonTitle`, `soonBody`, `soonBack`, `navChat`은 빼고, `weekdays`와 `month`는 `format.ts`가 맡으므로 뺀다. 다음을 더한다.

```ts
export const ko = {
  // ...시안의 문구...
  title: "re:Invent 세션 안내",
  mainNav: "주 메뉴",
  themeSwitch: "화면 테마 바꾸기",
  loading: "불러오는 중",
  failed: "데이터를 불러오지 못했습니다",
  retry: "다시 시도",
  localTime: "시각은 라스베이거스 현지 시각입니다.",
};

export type Text = typeof ko;
```

`web/lib/text/en.ts`는 `import type { Text } from "./ko"; export const en: Text = { ... }`로 같은 키를 영어로 채운다(`title: "re:Invent Session Guide"`, `mainNav: "Main"`, `themeSwitch: "Switch theme"`, `loading: "Loading"`, `failed: "Could not load the data"`, `retry: "Try again"`, `localTime: "Times are local to Las Vegas."`).

`web/lib/text/index.ts`:

```ts
import type { Lang } from "../site";
import { en } from "./en";
import { ko, type Text } from "./ko";

export type { Text };

const TEXTS: Record<Lang, Text> = { ko, en };

export function text(lang: Lang): Text {
  return TEXTS[lang];
}
```

`web/lib/text/text.test.ts`:

```ts
import { describe, expect, it } from "vitest";

import { en } from "./en";
import { ko } from "./ko";

describe("text", () => {
  it("has the same keys and kinds in both languages", () => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(ko).sort());
    for (const key of Object.keys(ko) as (keyof typeof ko)[]) {
      expect(typeof en[key], key).toBe(typeof ko[key]);
    }
  });

  it("keeps the titles the deployment check looks for", () => {
    expect(ko.title).toBe("re:Invent 세션 안내");
    expect(en.title).toBe("re:Invent Session Guide");
  });
});
```

- [ ] **Step 8: 머리, 바닥, 테마 버튼, 틀을 쓴다**

`web/components/theme-toggle.tsx` (클라이언트): `<button type="button" className="theme" aria-label={t.themeSwitch}>` 안에 달과 해 아이콘(`className="icon-moon"`, `"icon-sun"`, 경로는 `docs/design/prototype/app.js`의 `ICON.moon`, `ICON.sun`)과 `<span className="to-dark">{t.toDark}</span>`, `<span className="to-light">{t.toLight}</span>`을 둔다. 누르면 `nextTheme(document.documentElement.dataset.theme, matchMedia("(prefers-color-scheme: dark)").matches)`의 값을 `dataset.theme`에 쓰고 `localStorage`의 `THEME_KEY`에 저장한다(`try`로 감싼다).

`web/components/site-header.tsx` (클라이언트, `usePathname()` 사용): `docs/design/prototype/app.js`의 `header()`와 같은 구조다.

- `const place = parsePath(usePathname())`.
- 상표: `<Link className="brand" href={homeHref(lang, place.year)}>` 안에 `<b>re:Invent</b>`, `<span>{t.brandSub}</span>`, `<span className="unofficial">{t.unofficial}</span>`.
- 메뉴 `<nav className="nav" aria-label={t.mainNav}>`: 세션, 내 일정, What's New 세 개. 주소는 `sectionHref(lang, place.year, section)`. 현재 화면의 항목에 `aria-current="page"`.
- 연도 `<div className="seg" role="group" aria-label={t.yearLabel}>`: `YEARS`마다 `<Link href={yearHref(pathname, year)} aria-current={year === place.year ? "true" : undefined}>`. 시안의 버튼과 같은 모양이 되도록 `globals.css`의 `.seg button` 규칙 네 개에 `.seg a` 선택자를 함께 걸고(`.seg button, .seg a { ... display: inline-block; text-align: center; text-decoration: none; }`), 선택 표시는 `[aria-pressed="true"], [aria-current="true"]`로 건다.
- 언어 `<div className="seg" role="group" aria-label={t.langLabel}>`: `<a href={langHref(pathname, "ko")} hrefLang="ko" title="한국어">KO</a>`, `<a href={langHref(pathname, "en")} hrefLang="en" title="English">EN</a>`. 누를 때 `event.currentTarget.href`에 지금의 `location.search`를 붙여 필터가 따라가게 한다. `<html lang>`이 바뀌어야 하므로 `<Link>`가 아니라 `<a>`를 쓴다.
- `<ThemeToggle lang={lang} />`.

`web/components/site-footer.tsx` (서버): 시안의 `footer()`와 같다. `<footer className="foot">` 안에 `t.foot1` 문단과 원문 링크 세 개(`target="_blank" rel="noopener noreferrer"`). 데이터 기준일 줄은 Task 7이 더한다.

`web/app/[lang]/layout.tsx`: `import "pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css"; import "../globals.css";`를 더하고 틀을 바꾼다.

```tsx
  return (
    <html lang={lang} suppressHydrationWarning>
      <head>
        <meta name="color-scheme" content="light dark" />
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>
        <SiteHeader lang={lang} />
        {children}
        <SiteFooter lang={lang} />
      </body>
    </html>
  );
```

`generateMetadata`는 `{ title: { default: text(lang).title, template: `%s | ${text(lang).title}` } }`을 돌려준다.

`web/app/[lang]/[year]/layout.tsx`: 연도를 확인하는 틀이다.

```tsx
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { YEARS, toYear } from "@/lib/site";

export const dynamicParams = false;

export function generateStaticParams() {
  return YEARS.map((year) => ({ year: String(year) }));
}

export default async function YearLayout({ children, params }: { children: ReactNode; params: Promise<{ year: string }> }) {
  const { year } = await params;
  if (toYear(year) === null) notFound();
  return children;
}
```

`web/app/[lang]/page.tsx`와 `session-count.tsx`는 `TEXT` 대신 `text(lang)`을 쓰게만 고치고(`t.title`, `t.foot1`, `t.sessions`, `t.loading`, `t.failed`), 본문을 `<main><div className="wrap">` 안에 둔다. 인라인 `style`은 지운다.

- [ ] **Step 9: 검사하고 커밋한다**

Run: `cd web && npm test && npm run typecheck && npm run build`
Expected: 테스트 통과, 타입 오류 없음, 빌드 성공. 빌드 출력의 경로 목록에 `/[lang]`이 있다.

빌드가 Pretendard의 CSS 가져오기에서 실패하면 `web/app/[lang]/layout.tsx`의 가져오기 경로를 `node_modules/pretendard/dist/web/variable/` 아래의 실제 파일 이름과 맞춘다.

```bash
git add web .gitignore
git commit -m "feat: port the confirmed look, fonts, texts, header, footer and theme switch

Claude-Session: <session-url>"
```

---
### Task 6: 화면과 무관한 계산 (검색, 필터, 추천, 동선, 달력 파일)

화면이 쓰는 계산을 순수 함수로 만든다. React와 브라우저 API를 쓰지 않는다.

**Files:**
- Create: `web/lib/labels.ts`, `web/lib/search.ts`, `web/lib/filters.ts`, `web/lib/recommend.ts`, `web/lib/travel.ts`, `web/lib/agenda.ts`, `web/lib/ics.ts`, `web/lib/stored.ts`, `web/lib/fixtures.ts`, `web/lib/filters.test.ts`, `web/lib/recommend.test.ts`, `web/lib/agenda.test.ts`, `web/lib/ics.test.ts`, `web/lib/stored.test.ts`

**Interfaces:**
- Consumes (Task 5): `IndexSession`, `Slot`, `Facets`, `toMinutes`, `Year`
- Produces: 아래 코드의 `export` 전부. 뒤 과업이 쓰는 이름: `makeLabels`, `Labels`, `FACETS`, `FacetName`, `Filters`, `Sort`, `emptyFilters`, `parseFilters`, `toSearch`, `applyFilters`, `facetCounts`, `toggleFacet`, `firstSlot`, `sortSessions`, `Prefs`, `EMPTY_PREFS`, `Position`, `Why`, `Ranked`, `hasPrefs`, `rank`, `travelMinutes`, `buildAgenda`, `Agenda`, `AgendaItem`, `toIcs`, `IcsEvent`, `parsePrefs`, `parsePins`

- [ ] **Step 1: 테스트용 세션과 실패하는 테스트를 쓴다**

`web/lib/fixtures.ts` (테스트만 쓴다):

```ts
import type { IndexSession, Slot } from "./types";

export function slot(date: string, start: string, end: string, venue: string | null = "venetian"): Slot {
  return { date, start, end, venue, room: null };
}

export function session(code: string, over: Partial<IndexSession> = {}): IndexSession {
  return {
    key: `2026-${code}`, code, title: `Title ${code}`, oneLine: `About ${code}`, type: "breakout-session", level: 300,
    topics: [], services: [], roles: [], industries: [], interests: [], times: [], speakers: [],
    video: null, hasDetail: false, newLaunch: false, ...over,
  };
}
```

`web/lib/filters.test.ts`:

```ts
import { describe, expect, it } from "vitest";

import { applyFilters, emptyFilters, facetCounts, parseFilters, QUERY_BUDGET, sortSessions, toSearch, toggleFacet } from "./filters";
import { session, slot } from "./fixtures";
import { makeLabels } from "./labels";

const A = session("AIM331", { title: "Build agents with AgentCore", topics: ["artificial-intelligence"], level: 300,
  services: ["amazon-bedrock-agentcore"], times: [slot("2026-12-01", "10:00", "11:00"), slot("2026-12-02", "09:00", "10:00", "mgm-grand")] });
const B = session("CMP307", { title: "Graviton deep dive", topics: ["compute"], level: 400, type: "chalk-talk",
  speakers: ["Ada Lovelace"], newLaunch: true, times: [slot("2026-11-30", "16:00", "17:00", "mgm-grand")] });
const C = session("KEY002", { title: "CEO Keynote", type: "keynote", level: null, code: null });
const ALL = [A, B, C];
const NONE = new Set<string>();

describe("filters", () => {
  it("round-trips through the query string", () => {
    const filters = { ...emptyFilters(), q: "agent core", newOnly: true, sort: "code" as const, view: "table" as const };
    filters.facets.topic = ["compute", "artificial-intelligence"];
    filters.facets.level = ["300"];
    const search = toSearch(filters);
    expect(search).toBe("?q=agent%20core&topic=compute,artificial-intelligence&level=300&new=1&sort=code&view=table");
    expect(parseFilters(search)).toEqual(filters);
    expect(toSearch(emptyFilters())).toBe("");
    expect(parseFilters("?sort=nonsense&view=x&topic=").sort).toBeNull();
  });

  it("keeps the query string under the budget", () => {
    const filters = emptyFilters();
    filters.facets.service = Array.from({ length: 200 }, (_, index) => `amazon-service-with-a-long-name-${index}`);
    filters.sort = "code";
    const search = toSearch(filters);
    expect(search.length).toBeLessThanOrEqual(QUERY_BUDGET);
    expect(search.endsWith("&sort=code")).toBe(true);
    expect(parseFilters(search).facets.service.length).toBeGreaterThan(10);
  });

  it("matches words, facets and flags together", () => {
    expect(applyFilters(ALL, { ...emptyFilters(), q: "agentcore" }, NONE)).toEqual([A]);
    expect(applyFilters(ALL, { ...emptyFilters(), q: "ada" }, NONE)).toEqual([B]);
    expect(applyFilters(ALL, { ...emptyFilters(), q: "bedrock agentcore" }, NONE)).toEqual([A]);
    expect(applyFilters(ALL, toggleFacet(emptyFilters(), "day", "2026-12-02"), NONE)).toEqual([A]);
    expect(applyFilters(ALL, toggleFacet(emptyFilters(), "venue", "mgm-grand"), NONE)).toEqual([A, B]);
    const either = toggleFacet(toggleFacet(emptyFilters(), "level", "300"), "level", "400");
    expect(applyFilters(ALL, either, NONE)).toEqual([A, B]);
    expect(applyFilters(ALL, toggleFacet(either, "topic", "compute"), NONE)).toEqual([B]);
    expect(applyFilters(ALL, { ...emptyFilters(), newOnly: true }, NONE)).toEqual([B]);
    expect(applyFilters(ALL, { ...emptyFilters(), pinnedOnly: true }, new Set(["2026-KEY002"]))).toEqual([C]);
    expect(toggleFacet(either, "level", "300").facets.level).toEqual(["400"]);
  });

  it("counts each option against the other filters", () => {
    const filters = toggleFacet(emptyFilters(), "level", "300");
    expect(facetCounts(ALL, filters, NONE, "level")).toEqual(new Map([["300", 1], ["400", 1]]));
    expect(facetCounts(ALL, filters, NONE, "topic")).toEqual(new Map([["artificial-intelligence", 1]]));
  });

  it("sorts by time, code, score and length", () => {
    expect(sortSessions(ALL, "time", {}).map((s) => s.key)).toEqual(["2026-CMP307", "2026-AIM331", "2026-KEY002"]);
    expect(sortSessions(ALL, "time", { day: "2026-12-02" })[0]).toBe(A);
    expect(sortSessions(ALL, "code", {}).map((s) => s.key)).toEqual(["2026-AIM331", "2026-CMP307", "2026-KEY002"]);
    expect(sortSessions(ALL, "match", { scores: new Map([["2026-KEY002", 5], ["2026-AIM331", 2]]) })[0]).toBe(C);
    const long = session("X1", { video: { id: "v", durationSec: 3600 } });
    expect(sortSessions([A, long], "length", {})[0]).toBe(long);
  });

  it("names tag values", () => {
    const label = makeLabels({ topic: [{ id: "compute", label: "컴퓨팅" }], service: [], role: [], industry: [], interest: [],
      type: [], venue: [], level: [{ id: 300, label: "300 – 고급" }], day: [] });
    expect(label("topic", "compute")).toBe("컴퓨팅");
    expect(label("level", 300)).toBe("300 – 고급");
    expect(label("topic", "unknown-tag")).toBe("unknown-tag");
  });
});
```

`web/lib/recommend.test.ts`:

```ts
import { describe, expect, it } from "vitest";

import { session, slot } from "./fixtures";
import { EMPTY_PREFS, hasPrefs, rank, scoreSession } from "./recommend";

describe("recommend", () => {
  const workshop = session("AIM401", { type: "workshop", level: 400, roles: ["devops-engineer"], interests: ["agentic-ai", "kubernetes"],
    topics: ["containers"], industries: ["financial-services"], times: [slot("2026-12-01", "10:00", "12:00")] });

  it("adds a weight for each match and says why", () => {
    const prefs = { position: "practitioner" as const, role: "devops-engineer", industry: "financial-services",
      topics: ["containers"], interests: ["agentic-ai", "kubernetes", "cost-optimization"] };
    expect(scoreSession(workshop, prefs)).toEqual({ score: 2 + 1 + 3 + 3 + 2 + 4, why: [
      { kind: "level", values: ["400"] }, { kind: "type", values: ["workshop"] }, { kind: "role", values: ["devops-engineer"] },
      { kind: "industry", values: ["financial-services"] }, { kind: "topic", values: ["containers"] },
      { kind: "interest", values: ["agentic-ai", "kubernetes"] },
    ] });
  });

  it("scores nothing without preferences", () => {
    expect(hasPrefs(EMPTY_PREFS)).toBe(false);
    expect(scoreSession(workshop, EMPTY_PREFS)).toEqual({ score: 0, why: [] });
    expect(rank([workshop], EMPTY_PREFS)).toEqual([]);
  });

  it("ranks by score, then by time, then by key", () => {
    const early = session("B", { interests: ["agentic-ai"], times: [slot("2026-11-30", "09:00", "10:00")] });
    const late = session("A", { interests: ["agentic-ai"], times: [slot("2026-12-02", "09:00", "10:00")] });
    const prefs = { ...EMPTY_PREFS, interests: ["agentic-ai", "kubernetes"] };
    expect(rank([late, workshop, early], prefs).map((r) => r.session.key)).toEqual(["2026-AIM401", "2026-B", "2026-A"]);
  });
});
```

`web/lib/agenda.test.ts`:

```ts
import { describe, expect, it } from "vitest";

import { buildAgenda, fits } from "./agenda";
import { session, slot } from "./fixtures";
import { travelMinutes } from "./travel";

const ranked = (...sessions: ReturnType<typeof session>[]) => sessions.map((s, index) => ({ session: s, score: 10 - index, why: [] }));

describe("agenda", () => {
  it("knows how long it takes between venues", () => {
    expect(travelMinutes("venetian", "venetian")).toBe(0);
    expect(travelMinutes("venetian", "mgm-grand")).toBe(travelMinutes("mgm-grand", "venetian"));
    expect(travelMinutes("venetian", "mgm-grand")).toBeGreaterThanOrEqual(30);
    expect(travelMinutes(null, "venetian")).toBe(0);
    expect(travelMinutes("various-locations", "venetian")).toBe(0);
  });

  it("rejects overlaps and gaps too short for the walk", () => {
    const placed = [slot("2026-12-01", "10:00", "11:00", "venetian")];
    expect(fits(slot("2026-12-01", "10:30", "11:30", "venetian"), placed)).toBe(false);
    expect(fits(slot("2026-12-01", "11:00", "12:00", "venetian"), placed)).toBe(true);
    expect(fits(slot("2026-12-01", "11:00", "12:00", "mgm-grand"), placed)).toBe(false);
    expect(fits(slot("2026-12-01", "12:00", "13:00", "mgm-grand"), placed)).toBe(true);
    expect(fits(slot("2026-12-02", "10:00", "11:00", "mgm-grand"), placed)).toBe(true);
  });

  it("places pinned sessions first and picks a repeat that fits", () => {
    const keynote = session("KEY002", { times: [slot("2026-12-01", "08:30", "10:30")] });
    const repeat = session("AIM331", { times: [slot("2026-12-01", "10:00", "11:00"), slot("2026-12-02", "09:00", "10:00", "mgm-grand")] });
    const clash = session("CMP307", { times: [slot("2026-12-01", "09:00", "10:00")] });
    const agenda = buildAgenda([keynote, repeat, clash], { pins: new Set([keynote.key, repeat.key, clash.key]), ranked: [], fill: false });
    expect(agenda.days.map((day) => [day.date, day.items.map((item) => item.session.key)])).toEqual([
      ["2026-12-01", ["2026-KEY002"]], ["2026-12-02", ["2026-AIM331"]],
    ]);
    expect(agenda.conflicts).toEqual([clash]);
    expect(agenda.days[0].items[0].pinned).toBe(true);
  });

  it("fills free time by score, up to the daily limit, and reports the walk", () => {
    const pinned = session("P", { times: [slot("2026-12-01", "10:00", "11:00", "venetian")] });
    const best = session("R1", { times: [slot("2026-12-01", "12:00", "13:00", "mgm-grand")] });
    const overlapping = session("R2", { times: [slot("2026-12-01", "10:30", "11:30", "venetian")] });
    const third = session("R3", { times: [slot("2026-12-01", "15:00", "16:00", "mgm-grand")] });
    const options = { pins: new Set([pinned.key]), ranked: ranked(best, overlapping, third), fill: true };
    const day = buildAgenda([pinned, best, overlapping, third], options).days[0];
    expect(day.items.map((item) => [item.session.key, item.pinned, item.travelMin])).toEqual([
      ["2026-P", true, 0], ["2026-R1", false, travelMinutes("venetian", "mgm-grand")], ["2026-R3", false, 0],
    ]);
    expect(buildAgenda([pinned, best, third], { ...options, maxPerDay: 2 }).days[0].items).toHaveLength(2);
    expect(buildAgenda([pinned, best], { ...options, fill: false }).filled).toBe(0);
  });
});
```

`web/lib/ics.test.ts`:

```ts
import { describe, expect, it } from "vitest";

import { escapeText, fold, toIcs, utcStamp } from "./ics";

describe("ics", () => {
  it("turns venue time into UTC", () => {
    expect(utcStamp("2026-11-30", "16:00", -480)).toBe("20261201T000000Z");
    expect(utcStamp("2026-12-01", "08:30", -480)).toBe("20261201T163000Z");
  });

  it("escapes text and folds long lines by bytes", () => {
    expect(escapeText("a,b;c\\d\ne")).toBe("a\\,b\\;c\\\\d\\ne");
    const lines = fold("SUMMARY:" + "가".repeat(60));
    expect(lines.length).toBeGreaterThan(1);
    for (const line of lines) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    expect(lines.slice(1).every((line) => line.startsWith(" "))).toBe(true);
    expect(lines.map((line, index) => (index ? line.slice(1) : line)).join("")).toBe("SUMMARY:" + "가".repeat(60));
  });

  it("writes one event per item", () => {
    const calendar = toIcs([{ uid: "2026-AIM331-2026-12-01-1000", date: "2026-12-01", start: "10:00", end: "11:00",
      summary: "[AIM331] Build agents, fast", location: "Venetian, Level 2", description: "소개", url: "https://example.com/ko/2026/sessions/2026-AIM331" }],
      { utcOffsetMinutes: -480, now: new Date(Date.UTC(2026, 10, 18, 9, 0, 0)), name: "re:Invent 2026" });
    expect(calendar.startsWith("BEGIN:VCALENDAR\r\nVERSION:2.0\r\n")).toBe(true);
    expect(calendar.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(calendar).toContain("UID:2026-AIM331-2026-12-01-1000@my-reinvent\r\n");
    expect(calendar).toContain("DTSTAMP:20261118T090000Z\r\n");
    expect(calendar).toContain("DTSTART:20261201T180000Z\r\nDTEND:20261201T190000Z\r\n");
    expect(calendar).toContain("SUMMARY:[AIM331] Build agents\\, fast\r\n");
    expect(calendar).toContain("X-WR-CALNAME:re:Invent 2026\r\n");
  });
});
```

`web/lib/stored.test.ts`:

```ts
import { describe, expect, it } from "vitest";

import { EMPTY_PREFS } from "./recommend";
import { parsePins, parsePrefs } from "./stored";

describe("stored", () => {
  it("reads preferences and ignores broken values", () => {
    expect(parsePrefs(null)).toEqual(EMPTY_PREFS);
    expect(parsePrefs("{oops")).toEqual(EMPTY_PREFS);
    expect(parsePrefs(JSON.stringify({ position: "manager", role: "data-engineer", interests: ["a", 3], extra: 1 })))
      .toEqual({ ...EMPTY_PREFS, position: "manager", role: "data-engineer", interests: ["a"] });
    expect(parsePrefs(JSON.stringify({ position: "king" })).position).toBe("");
  });

  it("reads pinned keys", () => {
    expect(parsePins(null)).toEqual([]);
    expect(parsePins("[1,\"2026-AIM331\",\"../x\",\"2026-AIM331\"]")).toEqual(["2026-AIM331"]);
    expect(parsePins("{}")).toEqual([]);
  });
});
```

Run: `cd web && npm test`
Expected: 새 테스트 파일 다섯 개가 FAIL (모듈 없음)

- [ ] **Step 2: `labels.ts`, `search.ts`, `filters.ts`를 쓴다**

`web/lib/labels.ts`:

```ts
import type { Facets } from "./types";

export type Labels = (facet: keyof Facets, id: string | number) => string;

/** Display names of tag values, from the facets of an index file. */
export function makeLabels(facets: Facets): Labels {
  const names = new Map<string, string>();
  for (const facet of Object.keys(facets) as (keyof Facets)[]) {
    for (const option of facets[facet]) names.set(`${facet}:${option.id}`, option.label);
  }
  return (facet, id) => names.get(`${facet}:${id}`) ?? String(id);
}
```

`web/lib/search.ts`:

```ts
import type { IndexSession } from "./types";

const cache = new WeakMap<IndexSession, string>();

/** Everything a search word can match, lower-cased. Service slugs are spelled with spaces. */
export function haystack(session: IndexSession): string {
  let found = cache.get(session);
  if (found === undefined) {
    found = [session.code ?? "", session.title, session.oneLine, session.speakers.join(" "),
      session.services.join(" ").replaceAll("-", " ")].join(" ").toLowerCase();
    cache.set(session, found);
  }
  return found;
}

export function words(query: string): string[] {
  return query.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8);
}

export function matchesWords(session: IndexSession, list: string[]): boolean {
  const target = haystack(session);
  return list.every((word) => target.includes(word));
}
```

`web/lib/filters.ts`:

```ts
import { matchesWords, words } from "./search";
import type { IndexSession, Slot } from "./types";

export const FACETS = ["day", "topic", "level", "type", "interest", "role", "industry", "service", "venue"] as const;
export type FacetName = (typeof FACETS)[number];
export const SORTS = ["time", "code", "match", "length"] as const;
export type Sort = (typeof SORTS)[number];
export type View = "cards" | "table";
export type Filters = {
  q: string; facets: Record<FacetName, string[]>; newOnly: boolean; pinnedOnly: boolean; sort: Sort | null; view: View;
};

/** The WAF blocks query strings over 2,048 bytes; stay well under it. */
export const QUERY_BUDGET = 1800;
const MAX_QUERY = 100;
const MAX_VALUES = 40;

export function emptyFilters(): Filters {
  const facets = Object.fromEntries(FACETS.map((facet) => [facet, [] as string[]])) as Record<FacetName, string[]>;
  return { q: "", facets, newOnly: false, pinnedOnly: false, sort: null, view: "cards" };
}

export function parseFilters(search: string): Filters {
  const params = new URLSearchParams(search);
  const filters = emptyFilters();
  filters.q = (params.get("q") ?? "").slice(0, MAX_QUERY);
  for (const facet of FACETS) {
    filters.facets[facet] = (params.get(facet) ?? "").split(",").filter(Boolean).slice(0, MAX_VALUES);
  }
  filters.newOnly = params.get("new") === "1";
  filters.pinnedOnly = params.get("pinned") === "1";
  const sort = params.get("sort");
  filters.sort = (SORTS as readonly string[]).includes(sort ?? "") ? (sort as Sort) : null;
  filters.view = params.get("view") === "table" ? "table" : "cards";
  return filters;
}

/** "?q=…&topic=a,b" or "". Facet values are dropped from the end when the string would get too long. */
export function toSearch(filters: Filters): string {
  const tail: string[] = [];
  if (filters.newOnly) tail.push("new=1");
  if (filters.pinnedOnly) tail.push("pinned=1");
  if (filters.sort) tail.push(`sort=${filters.sort}`);
  if (filters.view === "table") tail.push("view=table");
  const head: string[] = [];
  const q = filters.q.trim().slice(0, MAX_QUERY);
  if (q) head.push(`q=${encodeURIComponent(q)}`);
  const length = (parts: string[]) => parts.reduce((sum, part) => sum + part.length + 1, 0);
  for (const facet of FACETS) {
    const values = filters.facets[facet].map(encodeURIComponent);
    while (values.length && length([...head, `${facet}=${values.join(",")}`, ...tail]) > QUERY_BUDGET) values.pop();
    if (values.length) head.push(`${facet}=${values.join(",")}`);
  }
  const parts = [...head, ...tail];
  return parts.length ? `?${parts.join("&")}` : "";
}

export function facetValues(session: IndexSession, facet: FacetName): string[] {
  switch (facet) {
    case "day": return [...new Set(session.times.map((slot) => slot.date))];
    case "venue": return [...new Set(session.times.flatMap((slot) => (slot.venue ? [slot.venue] : [])))];
    case "level": return session.level === null ? [] : [String(session.level)];
    case "type": return session.type === null ? [] : [session.type];
    case "topic": return session.topics;
    case "interest": return session.interests;
    case "role": return session.roles;
    case "industry": return session.industries;
    case "service": return session.services;
  }
}

/** Sessions that match the words, every facet (any value inside one facet) and the flags. `skip` leaves one facet out. */
export function applyFilters(sessions: IndexSession[], filters: Filters, pins: ReadonlySet<string>, skip?: FacetName): IndexSession[] {
  const list = words(filters.q);
  const active = FACETS.filter((facet) => facet !== skip && filters.facets[facet].length > 0);
  return sessions.filter((session) => {
    if (filters.newOnly && !session.newLaunch) return false;
    if (filters.pinnedOnly && !pins.has(session.key)) return false;
    if (list.length && !matchesWords(session, list)) return false;
    return active.every((facet) => {
      const values = facetValues(session, facet);
      return filters.facets[facet].some((wanted) => values.includes(wanted));
    });
  });
}

/** How many sessions each option of a facet would show, given the other filters. */
export function facetCounts(sessions: IndexSession[], filters: Filters, pins: ReadonlySet<string>, facet: FacetName): Map<string, number> {
  const counts = new Map<string, number>();
  for (const session of applyFilters(sessions, filters, pins, facet)) {
    for (const value of facetValues(session, facet)) counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  return counts;
}

export function toggleFacet(filters: Filters, facet: FacetName, value: string): Filters {
  const current = filters.facets[facet];
  const next = current.includes(value) ? current.filter((item) => item !== value) : [...current, value];
  return { ...filters, facets: { ...filters.facets, [facet]: next } };
}

export function activeCount(filters: Filters): number {
  return FACETS.reduce((sum, facet) => sum + filters.facets[facet].length, 0) + Number(filters.newOnly) + Number(filters.pinnedOnly);
}

/** The earliest slot, or the earliest slot on one day. */
export function firstSlot(session: IndexSession, day?: string): Slot | null {
  const slots = day ? session.times.filter((slot) => slot.date === day) : session.times;
  return slots.reduce<Slot | null>((best, slot) => (!best || slot.date + slot.start < best.date + best.start ? slot : best), null);
}

export function sortSessions(sessions: IndexSession[], sort: Sort, options: { day?: string; scores?: Map<string, number> }): IndexSession[] {
  // Plain code-unit order: "~" sorts after letters, so sessions without a code or a slot come last.
  const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  const time = (session: IndexSession) => {
    const slot = firstSlot(session, options.day);
    return slot ? slot.date + slot.start : "~";
  };
  const code = (session: IndexSession) => session.code ?? `~${session.title}`;
  const byCode = (a: IndexSession, b: IndexSession) => compare(code(a), code(b)) || compare(a.key, b.key);
  const byTime = (a: IndexSession, b: IndexSession) => compare(time(a), time(b)) || byCode(a, b);
  const score = (session: IndexSession) => options.scores?.get(session.key) ?? 0;
  const order: Record<Sort, (a: IndexSession, b: IndexSession) => number> = {
    time: byTime,
    code: byCode,
    match: (a, b) => score(b) - score(a) || byTime(a, b),
    length: (a, b) => (b.video?.durationSec ?? 0) - (a.video?.durationSec ?? 0) || byCode(a, b),
  };
  return [...sessions].sort(order[sort]);
}
```

- [ ] **Step 3: `recommend.ts`, `travel.ts`, `agenda.ts`를 쓴다**

`web/lib/recommend.ts`:

```ts
import { firstSlot } from "./filters";
import type { IndexSession } from "./types";

export const POSITIONS = ["exec", "manager", "practitioner", "beginner"] as const;
export type Position = (typeof POSITIONS)[number];
export type Prefs = { position: Position | ""; role: string; industry: string; topics: string[]; interests: string[] };
export const EMPTY_PREFS: Prefs = { position: "", role: "", industry: "", topics: [], interests: [] };

export type WhyKind = "level" | "type" | "role" | "industry" | "topic" | "interest";
export type Why = { kind: WhyKind; values: string[] };
export type Ranked = { session: IndexSession; score: number; why: Why[] };

/** What each position favours: session levels and session types. */
export const POSITION: Record<Position, { levels: number[]; types: string[] }> = {
  exec: { levels: [100, 200], types: ["breakout-session", "lightning-talk"] },
  manager: { levels: [200, 300], types: ["breakout-session", "chalk-talk"] },
  practitioner: { levels: [300, 400], types: ["workshop", "builders-session", "chalk-talk", "code-talk"] },
  beginner: { levels: [100, 200], types: ["workshop", "breakout-session"] },
};

const WEIGHT = { level: 2, type: 1, role: 3, industry: 3, topic: 2, interest: 2 };

export function hasPrefs(prefs: Prefs): boolean {
  return Boolean(prefs.position || prefs.role || prefs.industry || prefs.topics.length || prefs.interests.length);
}

export function scoreSession(session: IndexSession, prefs: Prefs): { score: number; why: Why[] } {
  let score = 0;
  const why: Why[] = [];
  const add = (kind: WhyKind, values: string[], weight: number) => {
    if (!values.length) return;
    score += weight * values.length;
    why.push({ kind, values });
  };
  const position = prefs.position ? POSITION[prefs.position] : null;
  if (position && session.level !== null && position.levels.includes(session.level)) add("level", [String(session.level)], WEIGHT.level);
  if (position && session.type !== null && position.types.includes(session.type)) add("type", [session.type], WEIGHT.type);
  if (prefs.role && session.roles.includes(prefs.role)) add("role", [prefs.role], WEIGHT.role);
  if (prefs.industry && session.industries.includes(prefs.industry)) add("industry", [prefs.industry], WEIGHT.industry);
  add("topic", session.topics.filter((topic) => prefs.topics.includes(topic)), WEIGHT.topic);
  add("interest", session.interests.filter((interest) => prefs.interests.includes(interest)), WEIGHT.interest);
  return { score, why };
}

/** Sessions with a score above zero, best first; ties go to the earlier slot, then the key. */
export function rank(sessions: IndexSession[], prefs: Prefs): Ranked[] {
  if (!hasPrefs(prefs)) return [];
  const time = (session: IndexSession) => {
    const slot = firstSlot(session);
    return slot ? slot.date + slot.start : "9999";
  };
  return sessions
    .map((session) => ({ session, ...scoreSession(session, prefs) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || time(a.session).localeCompare(time(b.session)) || a.session.key.localeCompare(b.session.key));
}
```

`web/lib/travel.ts`:

```ts
/** Minutes between venues, door to door. These are estimates; the screen says so. */
const PAIRS: [string, string, number][] = [
  ["venetian", "caesars-forum", 15],
  ["venetian", "wynn-encore", 15],
  ["venetian", "caesars-palace", 20],
  ["caesars-forum", "caesars-palace", 15],
  ["caesars-forum", "wynn-encore", 25],
  ["caesars-palace", "wynn-encore", 30],
  ["mgm-grand", "caesars-palace", 30],
  ["mgm-grand", "caesars-forum", 30],
  ["mgm-grand", "venetian", 35],
  ["mgm-grand", "wynn-encore", 40],
  ["allegiant-stadium", "mgm-grand", 30],
];
const UNKNOWN_PAIR = 45;
const NOWHERE = new Set(["various-locations"]);
const TABLE = new Map(PAIRS.flatMap(([a, b, minutes]) => [[`${a}|${b}`, minutes], [`${b}|${a}`, minutes]] as [string, number][]));

export function travelMinutes(from: string | null, to: string | null): number {
  if (!from || !to || from === to || NOWHERE.has(from) || NOWHERE.has(to)) return 0;
  return TABLE.get(`${from}|${to}`) ?? UNKNOWN_PAIR;
}
```

`web/lib/agenda.ts`:

```ts
import { toMinutes } from "./format";
import type { Ranked } from "./recommend";
import { travelMinutes } from "./travel";
import type { IndexSession, Slot } from "./types";

export type AgendaItem = { session: IndexSession; slot: Slot; pinned: boolean; travelMin: number };
export type AgendaDay = { date: string; items: AgendaItem[] };
export type Agenda = { days: AgendaDay[]; conflicts: IndexSession[]; filled: number };

export const MAX_PER_DAY = 6;

/** True when the slot neither overlaps a placed slot nor leaves too little time to get there. */
export function fits(slot: Slot, placed: Slot[]): boolean {
  const start = toMinutes(slot.start), end = toMinutes(slot.end);
  return placed.every((other) => {
    if (other.date !== slot.date) return true;
    const gap = travelMinutes(slot.venue, other.venue);
    return end + gap <= toMinutes(other.start) || toMinutes(other.end) + gap <= start;
  });
}

/**
 * Pinned sessions go in first (the ones with the fewest time slots before the others), each in its
 * first slot that fits. With `fill`, ranked sessions take the remaining time, best score first.
 */
export function buildAgenda(
  sessions: IndexSession[],
  options: { pins: ReadonlySet<string>; ranked: Ranked[]; fill: boolean; maxPerDay?: number },
): Agenda {
  const maxPerDay = options.maxPerDay ?? MAX_PER_DAY;
  const placed: { session: IndexSession; slot: Slot; pinned: boolean }[] = [];
  const conflicts: IndexSession[] = [];
  const taken = () => placed.map((item) => item.slot);
  const stamp = (session: IndexSession) => session.times[0].date + session.times[0].start;

  const pinned = sessions
    .filter((session) => options.pins.has(session.key) && session.times.length > 0)
    .sort((a, b) => a.times.length - b.times.length || stamp(a).localeCompare(stamp(b)) || a.key.localeCompare(b.key));
  for (const session of pinned) {
    const slot = session.times.find((candidate) => fits(candidate, taken()));
    if (slot) placed.push({ session, slot, pinned: true });
    else conflicts.push(session);
  }

  let filled = 0;
  if (options.fill) {
    const perDay = new Map<string, number>();
    for (const item of placed) perDay.set(item.slot.date, (perDay.get(item.slot.date) ?? 0) + 1);
    for (const { session } of options.ranked) {
      if (options.pins.has(session.key)) continue;
      const slot = session.times.find((candidate) => (perDay.get(candidate.date) ?? 0) < maxPerDay && fits(candidate, taken()));
      if (!slot) continue;
      placed.push({ session, slot, pinned: false });
      perDay.set(slot.date, (perDay.get(slot.date) ?? 0) + 1);
      filled += 1;
    }
  }

  const byDate = new Map<string, typeof placed>();
  for (const item of placed) byDate.set(item.slot.date, [...(byDate.get(item.slot.date) ?? []), item]);
  const days = [...byDate.keys()].sort().map((date) => {
    const items = byDate.get(date)!.sort((a, b) => a.slot.start.localeCompare(b.slot.start));
    return { date, items: items.map((item, index) => ({
      ...item, travelMin: index === 0 ? 0 : travelMinutes(items[index - 1].slot.venue, item.slot.venue),
    })) };
  });
  return { days, conflicts, filled };
}
```

- [ ] **Step 4: `ics.ts`와 `stored.ts`를 쓴다**

`web/lib/ics.ts`:

```ts
export type IcsEvent = {
  uid: string; date: string; start: string; end: string;
  summary: string; location: string; description: string; url: string;
};

const pad = (value: number) => String(value).padStart(2, "0");

function stamp(moment: Date): string {
  return `${moment.getUTCFullYear()}${pad(moment.getUTCMonth() + 1)}${pad(moment.getUTCDate())}T` +
    `${pad(moment.getUTCHours())}${pad(moment.getUTCMinutes())}${pad(moment.getUTCSeconds())}Z`;
}

/** Venue-local date and time as a UTC stamp. The offset is minutes east of UTC (-480 for Las Vegas in winter). */
export function utcStamp(date: string, time: string, utcOffsetMinutes: number): string {
  const [y, m, d] = date.split("-").map(Number);
  const [hh, mm] = time.split(":").map(Number);
  return stamp(new Date(Date.UTC(y, m - 1, d, hh, mm) - utcOffsetMinutes * 60_000));
}

export function escapeText(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

/** Lines of at most 75 bytes; continuation lines start with a space. */
export function fold(line: string): string[] {
  const encoder = new TextEncoder();
  const lines: string[] = [];
  let current = "";
  let bytes = 0;
  for (const char of line) {
    const size = encoder.encode(char).length;
    if (bytes + size > 75) {
      lines.push(current);
      current = " ";
      bytes = 1;
    }
    current += char;
    bytes += size;
  }
  lines.push(current);
  return lines;
}

export function toIcs(events: IcsEvent[], options: { utcOffsetMinutes: number; now: Date; name: string }): string {
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//my-reinvent//agenda//EN", "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH", `X-WR-CALNAME:${escapeText(options.name).replace(/\\,/g, ",")}`];
  for (const event of events) {
    lines.push(
      "BEGIN:VEVENT",
      `UID:${event.uid}@my-reinvent`,
      `DTSTAMP:${stamp(options.now)}`,
      `DTSTART:${utcStamp(event.date, event.start, options.utcOffsetMinutes)}`,
      `DTEND:${utcStamp(event.date, event.end, options.utcOffsetMinutes)}`,
      `SUMMARY:${escapeText(event.summary)}`,
      `LOCATION:${escapeText(event.location)}`,
      `DESCRIPTION:${escapeText(`${event.description}\n${event.url}`)}`,
      `URL:${event.url}`,
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return lines.flatMap(fold).join("\r\n") + "\r\n";
}
```

`web/lib/stored.ts`:

```ts
import { EMPTY_PREFS, POSITIONS, type Position, type Prefs } from "./recommend";
import { KEY_PATTERN } from "./site";

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === "string").slice(0, 60) : [];
const string = (value: unknown): string => (typeof value === "string" ? value.slice(0, 80) : "");

/** Preferences as stored in the browser. Anything unexpected falls back to "not set". */
export function parsePrefs(raw: string | null): Prefs {
  if (!raw) return EMPTY_PREFS;
  try {
    const value = JSON.parse(raw) as Record<string, unknown>;
    if (!value || typeof value !== "object") return EMPTY_PREFS;
    const position = (POSITIONS as readonly string[]).includes(string(value.position)) ? (value.position as Position) : "";
    return { position, role: string(value.role), industry: string(value.industry),
      topics: strings(value.topics), interests: strings(value.interests) };
  } catch {
    return EMPTY_PREFS;
  }
}

/** Pinned session keys as stored in the browser, without duplicates. */
export function parsePins(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const value: unknown = JSON.parse(raw);
    return [...new Set(strings(value).filter((key) => KEY_PATTERN.test(key)))];
  } catch {
    return [];
  }
}
```

- [ ] **Step 5: 통과를 확인한다**

Run: `cd web && npm test && npm run typecheck`
Expected: 모두 통과, 타입 오류 없음

- [ ] **Step 6: 커밋한다**

```bash
git add web/lib
git commit -m "feat: add search, filters, recommendation, agenda and calendar export logic

Claude-Session: <session-url>"
```

---
### Task 7: 데이터 읽기, 공통 구성 요소, 홈

브라우저가 `/data/*`를 읽는 방법과 저장소 훅, 여러 화면이 쓰는 구성 요소를 만들고, 홈을 시안대로 옮긴다.

**Files:**
- Create: `web/lib/data.ts`, `web/lib/use-stored.ts`, `web/components/data-state.tsx`, `web/components/level-ticks.tsx`, `web/components/session-row.tsx`, `web/components/session-row.test.tsx`, `web/components/pin-button.tsx`, `web/components/prefs-form.tsx`, `web/components/home/home.tsx`, `web/components/home/hero.tsx`, `web/components/home/pick-panel.tsx`, `web/components/home/keynotes.tsx`, `web/components/home/topics-news.tsx`, `web/app/[lang]/[year]/page.tsx`
- Modify: `web/app/[lang]/page.tsx`, `web/lib/text/ko.ts`, `web/lib/text/en.ts`
- Delete: `web/app/[lang]/session-count.tsx`

**Interfaces:**
- Consumes (Task 5, 6): `text`, `Text`, 타입, `format.ts`, `nav.ts`, `makeLabels`, `Labels`, `rank`, `hasPrefs`, `Prefs`, `Why`, `Ranked`, `firstSlot`, `parsePrefs`, `parsePins`, `EVENTS`
- Produces (`web/lib/data.ts`): `load<T>(url)`, `Loaded<T>`, `useLoad<T>(url: string | null): { state: Loaded<T>; retry: () => void }`
- Produces (`web/lib/use-stored.ts`): `usePrefs(): [Prefs, (next: Prefs) => void]`, `usePins(year): { pins: ReadonlySet<string>; toggle: (key: string) => void }`, `useFill(): [boolean, (next: boolean) => void]`
- Produces: `<DataState state retry lang>{(data) => …}</DataState>`, `<LevelTicks level t />`, `<SessionRow session lang year label t why? day? showOneLine? pin? />`, `<PinButton year sessionKey title t />`, `<PrefsForm index lang />`, `<Home lang year />`

- [ ] **Step 1: 데이터 읽기와 저장소 훅을 쓴다**

`web/lib/data.ts`:

```ts
"use client";

import { useCallback, useEffect, useState } from "react";

export class NotFoundError extends Error {}

const cache = new Map<string, Promise<unknown>>();

/** One request per address for the life of the page. The bucket answers 403 for a missing file. */
export function load<T>(url: string): Promise<T> {
  let pending = cache.get(url) as Promise<T> | undefined;
  if (!pending) {
    pending = fetch(url).then((response) => {
      if (response.status === 403 || response.status === 404) throw new NotFoundError(url);
      if (!response.ok) throw new Error(`${url}: ${response.status}`);
      return response.json() as Promise<T>;
    });
    pending.catch(() => cache.delete(url));
    cache.set(url, pending);
  }
  return pending;
}

export type Loaded<T> = { status: "loading" } | { status: "ready"; data: T } | { status: "missing" } | { status: "failed" };

export function useLoad<T>(url: string | null): { state: Loaded<T>; retry: () => void } {
  const [state, setState] = useState<Loaded<T>>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!url) return;
    let cancelled = false;
    setState({ status: "loading" });
    load<T>(url).then(
      (data) => { if (!cancelled) setState({ status: "ready", data }); },
      (error) => { if (!cancelled) setState({ status: error instanceof NotFoundError ? "missing" : "failed" }); },
    );
    return () => { cancelled = true; };
  }, [url, attempt]);
  return { state, retry: useCallback(() => setAttempt((value) => value + 1), []) };
}
```

`web/lib/use-stored.ts`:

```ts
"use client";

import { useCallback, useMemo, useSyncExternalStore } from "react";

import type { Prefs } from "./recommend";
import type { Year } from "./site";
import { parsePins, parsePrefs } from "./stored";

const CHANGED = "ri:store";
const memory = new Map<string, string>();  // used when the browser blocks storage

function subscribe(listener: () => void): () => void {
  window.addEventListener("storage", listener);
  window.addEventListener(CHANGED, listener);
  return () => {
    window.removeEventListener("storage", listener);
    window.removeEventListener(CHANGED, listener);
  };
}

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key) ?? memory.get(key) ?? null;
  } catch {
    return memory.get(key) ?? null;
  }
}

function write(key: string, value: string): void {
  memory.set(key, value);
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // storage may be blocked; the value stays in memory for this visit
  }
  window.dispatchEvent(new Event(CHANGED));
}

function useRaw(key: string): string | null {
  return useSyncExternalStore(subscribe, () => read(key), () => null);
}

export function usePrefs(): [Prefs, (next: Prefs) => void] {
  const raw = useRaw("ri.prefs");
  const prefs = useMemo(() => parsePrefs(raw), [raw]);
  return [prefs, useCallback((next: Prefs) => write("ri.prefs", JSON.stringify(next)), [])];
}

export function usePins(year: Year): { pins: ReadonlySet<string>; toggle: (key: string) => void } {
  const storageKey = `ri.pins.${year}`;
  const raw = useRaw(storageKey);
  const pins = useMemo(() => new Set(parsePins(raw)), [raw]);
  const toggle = useCallback((key: string) => {
    const next = new Set(parsePins(read(storageKey)));
    if (next.has(key)) next.delete(key);
    else next.add(key);
    write(storageKey, JSON.stringify([...next]));
  }, [storageKey]);
  return { pins, toggle };
}

/** Whether the agenda fills free time with recommended sessions. On unless switched off. */
export function useFill(): [boolean, (next: boolean) => void] {
  const raw = useRaw("ri.fill");
  return [raw !== "0", useCallback((next: boolean) => write("ri.fill", next ? "1" : "0"), [])];
}
```

- [ ] **Step 2: 문구를 더한다**

`web/lib/text/ko.ts`에 더하고 `en.ts`에 같은 키를 영어로 더한다.

```ts
  pin: "담기",
  pinned: "담음",
  pinAria: (title: string) => `${title} 담기`,
  more: "더 보기",
  less: "접기",
  topics: "주제",
  interestsMore: "관심 분야",
  dataDate: (date: string) => `데이터 기준일 ${date}`,
  weekNote2025: (keynotes: number, segments: number) => `키노트 ${keynotes}개와 키노트 고객 발표 ${segments}개는 아래 키노트 다시 보기에 있습니다.`,
  missingTitle: "찾는 내용이 없습니다",
  missingBody: "주소가 바뀌었거나 세션이 목록에서 빠졌습니다.",
  backToList: "세션 목록으로",
```

시안에서 옮긴 `weekNote2025`(문자열)는 위 함수로 바꾼다. `foot2`는 지우고 `dataDate`를 쓴다.

- [ ] **Step 3: 공통 구성 요소를 쓴다**

모두 `"use client"`로 시작한다. 화면 구조는 `docs/design/prototype/app.js`의 같은 이름 함수를 따른다.

`web/components/data-state.tsx`: `state.status`가 `loading`이면 `<div className="panel state" role="status">{t.loading}</div>`, `failed`이면 `<div className="panel state" role="alert"><p>{t.failed}</p><button className="btn" onClick={retry}>{t.retry}</button></div>`, `missing`이면 `<div className="panel state"><p><b>{t.missingTitle}</b></p><p>{t.missingBody}</p></div>`, `ready`이면 `children(state.data)`를 그린다.

`web/components/level-ticks.tsx`: 시안의 `levelTicks()`. `<div className="lv" role="img" aria-label={`${t.fLevel} ${level}`}>` 안에 `<i>` 다섯 개(앞에서 `Math.round(level / 100)`개에 `className="on"`)와 `<span>{level}</span>`.

`web/components/pin-button.tsx`: `usePins(year)`를 쓴다. `<button type="button" className="pin" aria-pressed={pins.has(sessionKey)} aria-label={t.pinAria(title)} onClick={() => toggle(sessionKey)}>` 안에 책갈피 아이콘(`<svg viewBox="0 0 14 14" fill={눌렸으면 "currentColor" 아니면 "none"} stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="M3.5 1.5h7v11L7 9.8l-3.5 2.7v-11Z"/></svg>`)과 `t.pinned` 또는 `t.pin`.

`web/components/session-row.tsx`: 시안의 `sessionRow()`.

```tsx
type Props = {
  session: IndexSession; lang: Lang; year: Year; label: Labels; t: Text;
  why?: Why[];            // 추천 이유. 있으면 .why 목록을 그린다
  day?: string;           // 이 날짜의 시간대를 보여 준다. 없으면 가장 이른 시간대
  showOneLine?: boolean;  // 한 줄 소개를 보여 준다
  pin?: boolean;          // 담기 버튼을 보여 준다
};
```

```html
<article class="srow">
  <div><span class="code">{코드, 없으면 유형 이름의 대문자}</span>{수준이 있으면 LevelTicks}</div>
  <div class="srow-main">
    <div>
      <h3><Link href={sessionHref(lang, year, key)}>{제목}</Link>{newLaunch면 <span class="new">신규 출시</span>}</h3>
      {showOneLine면 <p class="one">{oneLine}</p>}
      <p class="meta">{항목을 " · "로 잇는다}</p>
      {why가 있으면 <ul class="why"><li><b>{종류 이름}</b> {값 이름을 ", "로}</li>…</ul>}
    </div>
    {pin이면 <PinButton />}
  </div>
</article>
```

`meta`의 항목은 순서대로: 유형 이름(코드가 있을 때만), `<span class="mono">{shortDate(slot.date, lang)} {slot.start}</span>`과 장소 이름(시간대가 있을 때), `<span class="mono">{clock(durationSec)}</span>`(영상이 있을 때), `t.slots(n)`(시간대가 둘 이상일 때). 추천 이유의 종류 이름은 `t.whyLevel`, `t.whyType`, `t.whyRole`, `t.whyIndustry`, `t.topics`, `t.whyInterest`이고, 값 이름은 `label("type" | "role" | "industry" | "topic" | "interest", id)`이며 수준은 숫자 그대로다.

`web/components/prefs-form.tsx`: 시안 `pickPanel()`의 `.pick-form` 부분. `usePrefs()`로 읽고 쓴다. 직책 `<select>`(임원, 관리자, 실무자, 입문자), 직군 `<select>`(`index.facets.role`), 산업 `<select>`(`index.facets.industry`), 주제 칩(`index.facets.topic`), 관심 분야 칩(`index.facets.interest`). 칩은 그 태그를 가진 세션 수가 많은 순서로 놓고 주제는 8개, 관심 분야는 10개까지 보여 준 뒤 `t.more` 버튼으로 나머지를 편다. 고른 칩은 접혀 있어도 항상 보인다. 선택지가 없는 항목(2025 목록의 직군, 산업, 관심 분야)은 그리지 않는다. 칩은 `<button type="button" className="chip" aria-pressed>`다. 맨 아래에 `<p className="hint">{t.pickHint}</p>`.

- [ ] **Step 4: 세션 행의 테스트를 쓴다**

`web/components/session-row.test.tsx`:

```tsx
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { session, slot } from "@/lib/fixtures";
import { makeLabels } from "@/lib/labels";
import { text } from "@/lib/text";

import { SessionRow } from "./session-row";

vi.mock("next/link", () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }));

const label = makeLabels({ topic: [], service: [], role: [], industry: [], interest: [{ id: "agentic-ai", label: "에이전트형 AI" }],
  type: [{ id: "chalk-talk", label: "초크 토크" }, { id: "keynote", label: "키노트" }],
  venue: [{ id: "venetian", label: "Venetian" }], level: [], day: [] });

describe("SessionRow", () => {
  it("shows code, level, title, time and reasons", () => {
    const html = renderToStaticMarkup(<SessionRow lang="ko" year={2026} label={label} t={text("ko")} showOneLine
      session={session("AIM331", { type: "chalk-talk", newLaunch: true, oneLine: "한 줄 소개",
        times: [slot("2026-11-30", "16:00", "17:00"), slot("2026-12-02", "09:00", "10:00")] })}
      why={[{ kind: "level", values: ["300"] }, { kind: "interest", values: ["agentic-ai"] }]} />);
    expect(html).toContain('href="/ko/2026/sessions/2026-AIM331"');
    expect(html).toContain('<span class="code">AIM331</span>');
    expect(html).toContain('aria-label="수준 300"');
    expect(html).toContain("Title AIM331");
    expect(html).toContain("한 줄 소개");
    expect(html).toContain("초크 토크");
    expect(html).toContain("11.30 (월) 16:00");
    expect(html).toContain("Venetian");
    expect(html).toContain("2회 진행");
    expect(html).toContain("신규 출시");
    expect(html).toContain("<b>수준</b> 300");
    expect(html).toContain("<b>관심사</b> 에이전트형 AI");
  });

  it("uses the type as the chip of a session without a code and shows the video length", () => {
    const html = renderToStaticMarkup(<SessionRow lang="ko" year={2025} label={label} t={text("ko")}
      session={session("x", { key: "2025-yt-abc", code: null, type: "keynote", level: null, video: { id: "abc", durationSec: 7325 } })} />);
    expect(html).toContain('<span class="code">키노트</span>');
    expect(html).toContain("2:02:05");
    expect(html).not.toContain('class="lv"');
    expect(html).not.toContain('class="one"');
  });
});
```

Run: `cd web && npm test`
Expected: 통과. 한글에는 대문자가 없으므로 `toUpperCase()`를 거쳐도 "키노트"다.

- [ ] **Step 5: 홈을 쓴다**

`web/components/home/home.tsx` (`"use client"`): `useLoad<IndexFile>(indexUrl(year, lang))`와 `useLoad<WhatsNewFile>(whatsNewUrl(year))`를 부른다. 구조는 시안의 `home()`이다.

```html
<Hero lang year index={준비됐으면 데이터, 아니면 null} />
<main><div class="wrap">
  <DataState state={목록} …>{(index) => <>
    {year가 2026이면 <PickPanel /> 아니면 <Keynotes />}
    <TopicsNews index news={What's New가 준비됐으면 데이터, 아니면 null} />
    <p class="meta">{t.dataDate(index.generatedAt.slice(0, 10))}</p>
  </>}</DataState>
</div></main>
```

`hero.tsx` (시안의 `hero()`):
- 눈썹 줄: `LAS VEGAS · 2026.11.30 – 12.04 · <b>{D-day}</b>`. 날짜는 `EVENTS[year]`에서 만든다. D-day는 `eventPhase(todayIso(), EVENTS[year])`로 구하되 마운트 뒤(`useEffect`)에 계산해 서버가 그린 내용과 어긋나지 않게 한다. `before`는 `t.dBefore(days)`, `during`은 `t.dDuring(day)`, `after`는 `t.dAfter`.
- `<h1>`과 `.lead`: 2026은 `t.h1_2026`, `t.lead_2026(count(세션 수))`. 2025는 `t.h1_2025`, `t.lead_2025(count(영상 수), 전체 길이를 시간으로 반올림한 값)`. 목록이 아직 없으면 `.lead`를 비운다.
- 검색 `<form className="search" role="search" action={sectionHref(lang, year, "sessions")}>`: `<input name="q" type="search">`와 `<button className="btn btn-primary" type="submit">{t.searchBtn}</button>`. 자바스크립트 없이도 목록 화면으로 간다.
- 빠른 조건 `.quick`: 2026은 세션 수가 많은 관심 분야 2개(`?interest=<id>`), `t.qLevel`(`?level=300`), 워크숍 유형 이름(`?type=workshop`), `t.qNew(신규 출시 수)`(`?new=1`). 2025는 세션 수가 많은 주제 4개(`?topic=<id>`)와 `t.qLevel`.
- `.week`: 2026은 행사 닷새(`EVENTS[2026].start`부터 `end`까지)의 열. 열마다 날짜 숫자(`.day-num`), 요일과 달(`.day-name`), 그 날짜에 시간대가 있는 세션 수(`.day-count`), 가장 많은 날을 100%로 한 막대(`.meter`), 그 날의 키노트(유형 `keynote`인 세션의 시각과 제목, 없으면 `t.noKeynote`). 열은 `?day=<날짜>`로 가는 링크이고 오늘이면 `className="day today"`. 2025는 영상 수가 많은 유형 5개의 열(`?type=<id>`).
- `.week-note`: 2026은 `t.weekNote(일요일 세션 수)`와 일요일 목록으로 가는 `t.weekNoteLink`. 2025는 `t.weekNote2025(키노트 수, 키노트 고객 발표 수)`.

`pick-panel.tsx` (시안의 `pickPanel()`, `pickList()`): 왼쪽에 `<PrefsForm>`, 오른쪽 `.pick-list`(`aria-live="polite"`)에 `rank(index.sessions, prefs)`의 앞 4개를 `<SessionRow why pin>`으로 그린다. 아래 `.foot-row`에 `t.pickCount(전체 수)`, `t.pickAll`(`sessions?sort=match`), 주된 버튼 `t.makeAgenda`(`agenda`). 고른 것이 없으면 `t.pickEmpty`만 보여 준다. 구역 `<section id="pick">`.

`keynotes.tsx` (시안의 `keynotePanel()`): 2025 목록에서 유형이 `keynote`인 세션을 길이가 긴 순서로 `<SessionRow>`로 그린다.

`topics-news.tsx` (시안의 `topicsAndNews()`): 왼쪽은 세션 수가 많은 주제 8개의 순위(`.rank`, `?topic=<id>`)와 `t.topicsAll(주제 수)`. 오른쪽은 What's New의 최신 6건(`.news`): 날짜(`monthDay`), 제목(`title[lang]`, 원문 주소로 새 창), 첫 분류의 이름. 마지막 줄에 `t.newsAll`(`whats-new`). 머리의 부제는 `t.newsSub(공지 수)`. What's New를 받지 못했으면 오른쪽 구역을 그리지 않는다.

`web/app/[lang]/page.tsx`:

```tsx
import { notFound } from "next/navigation";

import { Home } from "@/components/home/home";
import { DEFAULT_YEAR, isLang } from "@/lib/site";

export default async function HomePage({ params }: { params: Promise<{ lang: string }> }) {
  const { lang } = await params;
  if (!isLang(lang)) notFound();
  return <Home lang={lang} year={DEFAULT_YEAR} />;
}
```

`web/app/[lang]/[year]/page.tsx`도 같은 모양으로 `lang`과 `toYear(year)`를 확인해 `<Home lang={lang} year={year} />`를 그린다. `web/app/[lang]/session-count.tsx`는 지운다.

- [ ] **Step 6: 검사하고 커밋한다**

Run: `cd web && npm test && npm run typecheck && npm run build`
Expected: 모두 통과. 빌드 출력에 `/[lang]`과 `/[lang]/[year]`가 있다.

```bash
git add web
git commit -m "feat: build the home screen with the week ruler, picks, topics and news

Claude-Session: <session-url>"
```

---
### Task 8: 세션 목록 화면

목록 JSON을 한 번 받아 브라우저에서 검색하고 거른다. 필터 상태는 주소의 질의 문자열에 남는다.

**Files:**
- Create: `web/components/sessions/session-list.tsx`, `web/components/sessions/filter-panel.tsx`, `web/components/sessions/session-table.tsx`, `web/app/[lang]/[year]/sessions/page.tsx`
- Modify: `web/lib/text/ko.ts`, `web/lib/text/en.ts`

**Interfaces:**
- Consumes (Task 5~7): `useLoad`, `usePins`, `usePrefs`, `DataState`, `SessionRow`, `PinButton`, `LevelTicks`, `makeLabels`, `FACETS`, `FacetName`, `Filters`, `Sort`, `parseFilters`, `toSearch`, `applyFilters`, `facetCounts`, `toggleFacet`, `activeCount`, `sortSessions`, `firstSlot`, `rank`, `hasPrefs`, `EVENTS`, `sectionHref`
- Produces: `<SessionList lang year />`, 경로 `/<언어>/<연도>/sessions`

- [ ] **Step 1: 문구를 더한다**

`ko.ts`에 더하고 `en.ts`에 같은 키를 영어로 더한다.

```ts
  listTitle: (year: number) => `${year} 세션`,
  listCount: (shown: string, total: string) => `${total}개 가운데 ${shown}개`,
  viewLabel: "보기 방식", viewCards: "목록", viewTable: "표",
  sortLabel: "정렬", sortTime: "시간순", sortCode: "코드순", sortMatch: "추천순", sortLength: "긴 영상순",
  sortMatchHint: "맞춤 설정을 고르면 추천순으로 볼 수 있습니다.",
  goPrefs: "맞춤 설정 하기",
  filterTitle: "필터", clearAll: "모두 지우기", findOption: "이름으로 찾기",
  facetDay: "날짜", facetTopic: "주제", facetLevel: "수준", facetType: "유형", facetInterest: "관심 분야",
  facetRole: "직군", facetIndustry: "산업", facetService: "서비스", facetVenue: "장소",
  onlyNew: "신규 출시만", onlyPinned: "담은 세션만",
  showMore: (n: number) => `${n}개 더 보기`,
  emptyTitle: "조건에 맞는 세션이 없습니다", emptyBody: "검색어나 필터를 줄여 보세요.",
  colCode: "코드", colTitle: "제목", colWhen: "일시", colVenue: "장소",
  removeFilter: (name: string) => `${name} 필터 지우기`,
```

- [ ] **Step 2: 화면을 쓴다**

`web/app/[lang]/[year]/sessions/page.tsx`: 서버 구성 요소. `lang`과 `toYear(year)`를 확인하고(아니면 `notFound()`) `<SessionList lang={lang} year={year} />`를 그린다. `generateMetadata`는 `{ title: text(lang).listTitle(year) }`.

`web/components/sessions/session-list.tsx` (`"use client"`):

```
<main><div class="wrap">
  <div class="phead">
    <div><h1>2026 세션</h1><p>1,975개 가운데 132개 · 시각은 라스베이거스 현지 시각입니다.</p></div>
    <div class="phead-actions">[목록|표]  <label class="sr">정렬</label><select class="select">…</select></div>
  </div>
  <input class="input" type="search" …>
  <ul class="active">…고른 필터 칩…<li><button class="clear">모두 지우기</button></li></ul>
  <div class="lgrid">
    <FilterPanel />
    <section class="panel results" aria-live="polite">…행 또는 표…<div class="results-foot">…</div></section>
  </div>
</div></main>
```

동작:

- 상태는 `Filters` 하나다. 마운트 때 `parseFilters(window.location.search)`로 읽고, 바뀔 때마다 `window.history.replaceState(null, "", window.location.pathname + toSearch(filters))`로 주소에 쓴다. `router.replace`와 `useSearchParams`는 쓰지 않는다(서버 왕복과 정적 렌더링 이탈을 피한다). 마운트 전에는 `emptyFilters()`로 그린다.
- 검색어는 입력 즉시 `filters.q`에 반영한다. 플레이스홀더는 `t.searchPh`, 레이블은 `t.searchLabel`(`.sr`).
- 결과는 `applyFilters(index.sessions, filters, pins)`를 `sortSessions(…, sort, { day, scores })`로 정렬한 것이다. `sort`는 `filters.sort ?? (EVENTS[year].hasSchedule ? "time" : "code")`. `day`는 날짜 필터가 하나일 때 그 날짜. `scores`는 `rank(index.sessions, prefs)`로 만든 `Map<키, 점수>`.
- 정렬 선택지: 일정이 있는 해는 시간순, 코드순, 추천순. 없는 해는 코드순, 긴 영상순, 추천순. 추천순인데 `hasPrefs(prefs)`가 거짓이면 결과 위에 `t.sortMatchHint`와 홈의 `#pick`으로 가는 `t.goPrefs` 링크를 보여 준다.
- 한 번에 60개를 그리고 `.results-foot`의 `t.showMore(남은 수와 60 중 작은 값)` 버튼으로 60개씩 더 그린다. 필터가 바뀌면 60개로 돌아간다. `.results-foot` 왼쪽에는 `t.dataDate(…)`.
- 목록 보기는 `<SessionRow showOneLine pin day={day} why={추천순일 때 그 세션의 추천 이유} />`. 표 보기는 `<SessionTable>`.
- 결과가 없으면 `<div class="empty"><b>{t.emptyTitle}</b>{t.emptyBody}</div>`.
- 고른 필터 칩은 `<button>{값 이름} ×</button>`이고 `aria-label={t.removeFilter(값 이름)}`. 누르면 그 값을 뺀다. 고른 것이 없으면 `.active`를 그리지 않는다.
- 보기 전환은 `<div class="seg-page" role="group" aria-label={t.viewLabel}>` 안의 버튼 두 개(`aria-pressed`).

`web/components/sessions/filter-panel.tsx`: `<aside className="panel filters" aria-label={t.filterTitle}>`.

- 맨 위에 체크 상자 두 개(`.check`): `t.onlyNew`(신규 출시 세션이 하나라도 있는 해만), `t.onlyPinned`.
- `FACETS` 순서대로, 선택지가 있는 항목마다 `<details>` 하나. 날짜, 주제, 수준은 처음부터 펴 두고(`open`), 나머지는 고른 값이 있을 때만 편다. `<summary>`에 항목 이름과 고른 수(`<span class="n">`).
- 선택지는 `index.facets[facet]`이고 `<ul class="fopts">` 안의 `<label><input type="checkbox"> 이름 <span class="n">수</span></label>`. 수는 `facetCounts(index.sessions, filters, pins, facet)`의 값이고 0이면 `className="zero"`. 수준의 값은 문자열로 바꿔 비교한다(`String(option.id)`).
- 선택지가 12개를 넘는 항목(서비스, 관심 분야 등)은 목록 위에 `<input className="ffind" placeholder={t.findOption}>`를 두어 이름으로 거르고, 수가 많은 순서로 놓는다. 나머지 항목은 데이터의 순서를 지킨다.
- 좁은 화면(980px 이하)에서는 패널 전체를 `<details className="panel filters">`의 내용으로 접는다. `<summary>`는 `t.filterTitle`과 고른 수(`activeCount(filters)`). 넓은 화면에서는 항상 펴져 있다(`matchMedia("(min-width: 981px)")`를 마운트 뒤에 읽어 `open`을 정한다).

`web/components/sessions/session-table.tsx`: `<div className="tablewrap"><table className="stable">`. 열은 일정이 있는 해가 코드, 제목, 수준, 유형, 일시, 장소, 담기. 없는 해가 코드, 제목, 수준, 유형, 길이, 담기. 제목은 상세로 가는 링크, 코드와 일시와 길이는 `.mono`, 일시는 `shortDate(…) 시작`과 시간대가 둘 이상이면 `t.slots(n)`. 머리 칸은 `<th scope="col">`.

- [ ] **Step 3: 검사하고 커밋한다**

Run: `cd web && npm test && npm run typecheck && npm run build`
Expected: 모두 통과. 빌드 출력에 `/[lang]/[year]/sessions`가 있다.

```bash
git add web
git commit -m "feat: build the session list with search, filters, sorting and a table view

Claude-Session: <session-url>"
```

---

### Task 9: 세션 상세 화면

영상(또는 일정), "간단한 요약"과 "상세 정리" 전환, 장별 바로가기, 발표자, 태그, 관련 What's New와 세션을 보여 준다.

**Files:**
- Create: `web/components/detail/session-detail.tsx`, `web/components/detail/video-box.tsx`, `web/components/detail/summary-tabs.tsx`, `web/components/detail/markdown.tsx`, `web/components/detail/markdown.test.tsx`, `web/components/detail/rail.tsx`, `web/app/[lang]/[year]/sessions/[key]/page.tsx`
- Modify: `web/lib/text/ko.ts`, `web/lib/text/en.ts`

**Interfaces:**
- Consumes (Task 5~7): `useLoad`, `DataState`, `LevelTicks`, `PinButton`, `makeLabels`, `sessionUrl`, `indexUrl`, `whatsNewUrl`, `KEY_PATTERN`, `clock`, `shortDate`, `longDate`, `sectionHref`, `sessionHref`, 타입 `SessionDetail`, `IndexFile`, `WhatsNewFile`
- Produces: `<SessionDetailView lang year sessionKey />`, `<Markdown source onSeek? />`, 경로 `/<언어>/<연도>/sessions/<key>`
- 상세 정리의 마크다운에서 `[09:45](#t=585)` 모양의 링크는 영상의 그 시각으로 가는 버튼이 된다(4단계의 생성기가 이 형식으로 쓴다).

- [ ] **Step 1: 마크다운의 실패하는 테스트를 쓴다**

`web/components/detail/markdown.test.tsx`:

```tsx
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { Markdown } from "./markdown";

describe("Markdown", () => {
  it("renders headings, tables and code", () => {
    const html = renderToStaticMarkup(<Markdown source={"## 배경\n\n본문 `code`\n\n| 항목 | 값 |\n|---|---|\n| a | 1 |\n\n```\nline\n```"} />);
    expect(html).toContain('<div class="md">');
    expect(html).toContain("<h2>배경</h2>");
    expect(html).toContain("<table>");
    expect(html).toContain("<td>1</td>");
    expect(html).toContain("<pre><code>line");
  });

  it("does not render raw HTML", () => {
    const html = renderToStaticMarkup(<Markdown source={'<script>alert(1)</script>\n\n<img src=x onerror="alert(1)">'} />);
    expect(html).not.toContain("<script");
    expect(html).not.toContain("<img");
  });

  it("opens outside links in a new tab and turns time links into buttons", () => {
    const html = renderToStaticMarkup(<Markdown source={"[문서](https://docs.aws.amazon.com/) [09:45](#t=585) [안쪽](/ko)"} />);
    expect(html).toContain('<a href="https://docs.aws.amazon.com/" target="_blank" rel="noopener noreferrer">문서</a>');
    expect(html).toContain('<button type="button" class="seek" data-seek="585">09:45</button>');
    expect(html).toContain('<a href="/ko">안쪽</a>');
  });
});
```

Run: `cd web && npm test`
Expected: FAIL (모듈 없음)

- [ ] **Step 2: 마크다운 구성 요소를 쓴다**

`web/components/detail/markdown.tsx`:

```tsx
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

const SEEK = /^#t=(\d+)$/;

/** A write-up in Markdown. Raw HTML in the source is not rendered. */
export function Markdown({ source, onSeek }: { source: string; onSeek?: (sec: number) => void }) {
  return (
    <div className="md">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          a({ href, children }) {
            const seek = SEEK.exec(href ?? "");
            if (seek) {
              const sec = Number(seek[1]);
              return <button type="button" className="seek" data-seek={sec} onClick={() => onSeek?.(sec)}>{children}</button>;
            }
            if (href && /^https?:\/\//.test(href)) {
              return <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>;
            }
            return <a href={href}>{children}</a>;
          },
        }}
      >
        {source}
      </ReactMarkdown>
    </div>
  );
}
```

Run: `cd web && npm test`
Expected: 통과. 속성 순서나 닫는 방식이 달라 문자열 비교가 어긋나면 구성 요소가 아니라 테스트의 기대 문자열을 실제 출력에 맞춘다(뜻이 같은 범위에서만).

- [ ] **Step 3: 문구를 더한다**

`ko.ts`에 더하고 `en.ts`에 같은 키를 영어로 더한다.

```ts
  schedule: "일정",
  speakers: "발표자",
  tagsTitle: "태그",
  abstractTitle: "초록 원문",
  abstractOnly: "한국어 요약을 준비하고 있습니다. 아래는 초록 원문입니다.",
  detailLater2025: "상세 정리는 영상 자막을 정리한 뒤 올립니다.",
  detailLater2026: "상세 정리는 행사 뒤 영상이 올라오면 만듭니다.",
  aiNoteAbstract: "한국어 요약은 AI가 세션 초록으로 작성했습니다. 정확한 내용은 초록 원문에서 확인하세요.",
  noSchedule: "일정이 아직 없습니다.",
```

- [ ] **Step 4: 화면을 쓴다**

`web/app/[lang]/[year]/sessions/[key]/page.tsx`: 서버 구성 요소. `lang`, `toYear(year)`, `KEY_PATTERN.test(key)`와 `key.startsWith(`${year}-`)`를 확인하고 아니면 `notFound()`. `<SessionDetailView lang={lang} year={year} sessionKey={key} />`를 그린다. `generateMetadata`는 `{ title: key.slice(5) }`.

`web/components/detail/session-detail.tsx` (`"use client"`): `useLoad<SessionDetail>(sessionUrl(year, sessionKey))`. 표시 이름은 `useLoad<IndexFile>(indexUrl(year, lang))`의 `facets`로 만든다(목록을 받기 전에는 식별자를 그대로 보여 준다). 구조는 시안의 `detail()`이다.

```html
<main><div class="wrap">
  <p class="crumb"><Link href={목록}>{t.crumbSessions(year)}</Link> / <span class="mono">{코드}</span></p>
  <div class="dhead">
    <div>
      <div class="ids"><span class="code">{코드}</span><LevelTicks /><span>{유형 이름}</span></div>
      <h1>{title[lang]}</h1>
      <p class="lead">{oneLine?.[lang]}</p>
    </div>
    <div class="dhead-actions">
      {영상이 있으면 <a href={video.url} target="_blank" rel="noopener noreferrer">{t.watch}</a>}
      {download가 있으면 <a class="btn" href={download} download>{t.download}</a>}
      <PinButton />
    </div>
  </div>
  <div class="dgrid">
    <div class="dmain">
      {영상이 있으면 <VideoBox /> 와 <p class="video-note">{t.playNote}</p>}
      {영상이 없으면 일정 패널}
      <div id="tab-area"><SummaryTabs /></div>
      {요약이나 상세 정리가 있으면 <p class="ai-note">…</p>}
    </div>
    <Rail />
  </div>
</div></main>
```

- 받은 뒤 `document.title`을 `${제목} | ${t.title}`로 바꾼다.
- 일정 패널(영상이 없는 세션): `<section className="panel"><ul className="slots">` 안에 시간대마다 `<li><time>{shortDate(date, lang)} {start} – {end}</time><div>{장소 이름}<small>{room}</small></div></li>`. 시간대가 없으면 `t.noSchedule`. 패널 아래에 `<p className="video-note">{t.localTime}</p>`.
- `.ai-note`: `source.transcript`가 참이면 `t.aiNote`, 아니면 `t.aiNoteAbstract`.
- 재생 위치 상태 `playAt: number | null`을 이 구성 요소가 갖고 `VideoBox`, 장별 바로가기, `Markdown`의 `onSeek`이 함께 쓴다. 재생 위치를 바꾸면 영상이 보이도록 `scrollIntoView({ block: "nearest" })`한다.

`video-box.tsx` (시안의 `videoBox()`): `<div className="video" id="video">`. `playAt`이 `null`이면 `<div className="poster" style={{ backgroundImage: thumb ? `url(${thumb})` : undefined }}>` 안에 `<button className="btn btn-primary play">{재생 아이콘}{t.play} <span className="mono">{clock(durationSec)}</span></button>`. 누르면 `playAt = 0`. `playAt`이 숫자이면 `<iframe title={제목} src={`https://www.youtube-nocookie.com/embed/${id}?autoplay=1&start=${playAt}`} allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" />`. `key={playAt}`를 주어 시각이 바뀌면 다시 불러온다.

`summary-tabs.tsx` (시안의 `tabArea()`): `role="tablist"` 안에 탭 두 개(`t.tabSummary`, `t.tabDetail`), 좌우 화살표 키로 옮기고 고른 탭만 `tabIndex={0}`. 패널은 `role="tabpanel"`.
- 간단한 요약: `summary?.[lang]`이 있으면 `<p className="abstract">{text}</p>`, `<h3 className="sr">{t.points}</h3>`, `<ul className="points">`. 그 아래 한국어 화면이면 `<h3 className="subhead">{t.abstractTitle}</h3><p className="abstract">{abstract.en}</p>`. 요약이 없으면 한국어 화면에서 `<p className="meta">{t.abstractOnly}</p>`를 먼저 두고 `<p className="abstract">{abstract[lang] || abstract.en}</p>`.
- 상세 정리: `detail?.[lang]`이 있으면 `<Markdown source onSeek />`. 없으면 `<p className="meta">`에 영상이 있는 세션은 `t.detailLater2025`, 없는 세션은 `t.detailLater2026`.

`rail.tsx` (`<aside className="rail" aria-label={t.facts}>`): 패널을 순서대로 그리고, 내용이 없는 패널은 그리지 않는다.
1. 장별 바로가기(`chapters`가 있을 때, 시안의 `.chapters`): `<button><time>{clock(startSec)}</time><span>{title[lang]}</span></button>`, 누르면 그 시각부터 재생.
2. 세션 정보(`.facts`): 유형, 수준(이름), 길이(영상), 게시일(`longDate`).
3. 발표자(`.people`, `t.speakers`): 이름과 `<small>{직함, 회사}</small>`.
4. 태그(`.tags`, `t.tagsTitle`): 주제, 서비스, 관심 분야, 직군, 산업의 값을 칩으로. 칩은 목록의 그 필터로 가는 링크(`sessions?topic=<id>` 등).
5. 관련 What's New(`whatsNew`가 있을 때): `useLoad<WhatsNewFile>(whatsNewUrl(year))`에서 `id`로 찾아 제목(`title[lang]`, 원문 주소로 새 창)과 `<small>`에 날짜와 관계(`t.covered`, `t.related`).
6. 관련 세션(`related`가 있을 때): 목록에서 키로 찾아 제목(상세로 가는 링크)과 `<small class="mono">`에 코드, 수준, 길이.

좁은 화면의 순서(영상, 장별 바로가기, 요약)는 `globals.css`의 규칙이 `#tab-area`, `.video`, `.rail .panel:first-child`로 잡으므로 이 식별자와 순서를 지킨다. 장이 없으면 첫 패널이 세션 정보가 되는데, 그 경우에도 요약 앞에 오는 것이 맞다.

- [ ] **Step 5: 검사하고 커밋한다**

Run: `cd web && npm test && npm run typecheck && npm run build`
Expected: 모두 통과. 빌드 출력에 `/[lang]/[year]/sessions/[key]`가 있다.

```bash
git add web
git commit -m "feat: build the session detail with video, summary tabs, chapters and related items

Claude-Session: <session-url>"
```

---
### Task 10: 내 일정 화면

담은 세션과 추천 세션으로 2026은 날짜별 동선을, 2025는 시청 목록을 만든다. 2026 일정은 달력 파일로 내려받는다.

**Files:**
- Create: `web/components/agenda/agenda.tsx`, `web/components/agenda/agenda-events.ts`, `web/components/agenda/agenda-events.test.ts`, `web/app/[lang]/[year]/agenda/page.tsx`
- Modify: `web/lib/text/ko.ts`, `web/lib/text/en.ts`

**Interfaces:**
- Consumes (Task 5~7): `useLoad`, `usePins`, `usePrefs`, `useFill`, `DataState`, `PrefsForm`, `PinButton`, `SessionRow`, `makeLabels`, `Labels`, `rank`, `hasPrefs`, `buildAgenda`, `Agenda`, `toIcs`, `IcsEvent`, `EVENTS`, `shortDate`, `dateParts`, `weekday`, `clock`, `sessionHref`, `sectionHref`
- Produces: `<AgendaView lang year />`, `agendaEvents(agenda, { lang, year, origin, label }): IcsEvent[]`, 경로 `/<언어>/<연도>/agenda`

- [ ] **Step 1: 달력 항목 만들기의 실패하는 테스트를 쓴다**

`web/components/agenda/agenda-events.test.ts`:

```ts
import { describe, expect, it } from "vitest";

import { buildAgenda } from "@/lib/agenda";
import { session, slot } from "@/lib/fixtures";
import { makeLabels } from "@/lib/labels";

import { agendaEvents } from "./agenda-events";

const label = makeLabels({ topic: [], service: [], role: [], industry: [], interest: [], type: [],
  venue: [{ id: "venetian", label: "Venetian" }], level: [], day: [] });

describe("agendaEvents", () => {
  it("makes one calendar event per agenda item", () => {
    const first = session("AIM331", { oneLine: "소개", times: [{ ...slot("2026-12-01", "10:00", "11:00"), room: "Venetian | Level 2 | Titian 2204" }] });
    const coded = session("x", { key: "2026-KEY002", code: null, title: "CEO Keynote", times: [slot("2026-12-01", "08:30", "09:30", null)] });
    const agenda = buildAgenda([first, coded], { pins: new Set([first.key, coded.key]), ranked: [], fill: false });
    expect(agendaEvents(agenda, { lang: "ko", year: 2026, origin: "https://example.com", label })).toEqual([
      { uid: "2026-KEY002-2026-12-01-0830", date: "2026-12-01", start: "08:30", end: "09:30", summary: "CEO Keynote",
        location: "", description: "About x", url: "https://example.com/ko/2026/sessions/2026-KEY002" },
      { uid: "2026-AIM331-2026-12-01-1000", date: "2026-12-01", start: "10:00", end: "11:00", summary: "[AIM331] Title AIM331",
        location: "Venetian | Level 2 | Titian 2204", description: "소개", url: "https://example.com/ko/2026/sessions/2026-AIM331" },
    ]);
  });
});
```

Run: `cd web && npm test`
Expected: FAIL (모듈 없음)

- [ ] **Step 2: 달력 항목 만들기를 쓴다**

`web/components/agenda/agenda-events.ts`:

```ts
import type { Agenda } from "@/lib/agenda";
import type { IcsEvent } from "@/lib/ics";
import type { Labels } from "@/lib/labels";
import { sessionHref } from "@/lib/nav";
import type { Lang, Year } from "@/lib/site";

/** Calendar events for an agenda, in day and time order. */
export function agendaEvents(agenda: Agenda, options: { lang: Lang; year: Year; origin: string; label: Labels }): IcsEvent[] {
  return agenda.days.flatMap((day) => day.items.map(({ session, slot }) => ({
    uid: `${session.key}-${slot.date}-${slot.start.replace(":", "")}`,
    date: slot.date,
    start: slot.start,
    end: slot.end,
    summary: session.code ? `[${session.code}] ${session.title}` : session.title,
    location: slot.room ?? (slot.venue ? options.label("venue", slot.venue) : ""),
    description: session.oneLine,
    url: options.origin + sessionHref(options.lang, options.year, session.key),
  })));
}
```

Run: `cd web && npm test`
Expected: 통과

- [ ] **Step 3: 문구를 더한다**

`ko.ts`에 더하고 `en.ts`에 같은 키를 영어로 더한다.

```ts
  agendaTitle: "내 일정",
  agendaLead: "담은 세션과 추천 세션으로 날짜별 일정을 만듭니다. 시각은 라스베이거스 현지 시각이고 이동 시간은 추정값입니다.",
  watchTitle: "시청 목록",
  watchLead: "담은 영상과 추천 영상입니다.",
  watchTotal: (count: number, hours: number, minutes: number) => `영상 ${count}개, 모두 ${hours}시간 ${minutes}분`,
  fillLabel: "추천 세션으로 빈 시간 채우기",
  exportIcs: "달력 파일(.ics) 내려받기",
  badgeMine: "담음",
  badgePick: "추천",
  travelNote: (minutes: number, from: string, to: string) => `이동 약 ${minutes}분 (${from}에서 ${to})`,
  dayCount: (n: number) => `${n}개`,
  conflictTitle: "시간이 겹쳐 넣지 못한 세션",
  conflictBody: "다른 시간대가 없습니다. 겹치는 세션 하나를 빼면 다시 넣습니다.",
  agendaEmptyTitle: "아직 일정이 없습니다",
  agendaEmptyBody: "세션을 담거나 맞춤 설정을 고르면 일정을 만듭니다.",
  findSessions: "세션 찾기",
  prefsTitle: "맞춤 설정",
```

- [ ] **Step 4: 화면을 쓴다**

`web/app/[lang]/[year]/agenda/page.tsx`: 서버 구성 요소. `lang`과 `toYear(year)`를 확인하고 `<AgendaView lang={lang} year={year} />`. `generateMetadata`는 `{ title: text(lang).agendaTitle }`.

`web/components/agenda/agenda.tsx` (`"use client"`): `useLoad<IndexFile>(indexUrl(year, lang))`, `usePins(year)`, `usePrefs()`, `useFill()`.

일정이 있는 해(`EVENTS[year].hasSchedule`):

```html
<main><div class="wrap">
  <div class="phead">
    <div><h1>{t.agendaTitle}</h1><p>{t.agendaLead}</p></div>
    <div class="phead-actions">
      <label class="check"><input type="checkbox" checked={fill}> {t.fillLabel}</label>
      <button class="btn btn-primary" disabled={일정이 비었으면}>{t.exportIcs}</button>
    </div>
  </div>
  <details class="panel prefs-box"><summary>{t.prefsTitle}</summary><PrefsForm /></details>
  {날짜마다}
  <section class="aday" aria-labelledby="day-2026-12-01">
    <h2 id="day-2026-12-01"><span class="mono">12.01</span>{요일}<small>{t.dayCount(n)}</small></h2>
    <ol class="panel alist">
      <li>
        {앞 세션과 장소가 달라 travelMin이 0보다 크면}
        <p class="travel">{t.travelNote(분, 앞 장소 이름, 이 장소 이름)}</p>
        <div class="aitem">
          <time>10:00 – 11:00</time>
          <div>
            <h3><Link href={상세}>{제목}</Link></h3>
            <p class="tagline"><span class="badge mine">담음</span><span class="mono">{코드}</span> · {장소 이름}</p>
          </div>
          <PinButton />
        </div>
      </li>
    </ol>
  </section>
  {겹쳐서 못 넣은 담은 세션이 있으면}
  <section class="aday"><h2>{t.conflictTitle}</h2><p class="meta">{t.conflictBody}</p>
    <div class="panel results">{SessionRow pin …}</div></section>
</div></main>
```

- 일정은 `buildAgenda(index.sessions, { pins, ranked: rank(index.sessions, prefs), fill })`다.
- 배지는 담은 세션이 `className="badge mine"`과 `t.badgeMine`, 추천 세션이 `className="badge"`와 `t.badgePick`.
- 달력 파일: 버튼을 누르면 `toIcs(agendaEvents(agenda, { lang, year, origin: window.location.origin, label }), { utcOffsetMinutes: EVENTS[year].utcOffsetMinutes, now: new Date(), name: `re:Invent ${year}` })`를 `new Blob([…], { type: "text/calendar;charset=utf-8" })`로 만들어 `reinvent-${year}.ics`라는 이름으로 내려받는다(`URL.createObjectURL`, 임시 `<a download>`, 끝나면 `revokeObjectURL`).
- 담은 세션도 추천도 없으면 `<div class="panel state"><div class="empty"><b>{t.agendaEmptyTitle}</b>{t.agendaEmptyBody}</div><Link class="btn btn-primary" href={목록}>{t.findSessions}</Link></div>`를 보여 주고 맞춤 설정 상자는 펴 둔다.

일정이 없는 해(2025): 제목 `t.watchTitle`, 설명 `t.watchLead`, 채우기 체크 상자는 그대로 두고 내려받기 버튼은 그리지 않는다. 목록은 담은 세션(목록의 순서)과, 채우기가 켜져 있으면 `rank(…)`의 앞 20개 가운데 담지 않은 것이다. `<section class="panel results">` 안에 `<SessionRow showOneLine pin why={추천 세션이면 이유} />`로 그리고, 머리의 설명 줄에 `t.watchTotal(개수, 시간, 분)`을 더한다.

- [ ] **Step 5: 검사하고 커밋한다**

Run: `cd web && npm test && npm run typecheck && npm run build`
Expected: 모두 통과. 빌드 출력에 `/[lang]/[year]/agenda`가 있다.

```bash
git add web
git commit -m "feat: build the agenda with pinned and recommended sessions and calendar export

Claude-Session: <session-url>"
```

---

### Task 11: What's New 화면

11월 1일부터 행사 종료일까지의 공지를 날짜별이나 분류별로 묶어 보여 주고, 검색어와 분류로 거른다.

**Files:**
- Create: `web/lib/news.ts`, `web/lib/news.test.ts`, `web/components/whatsnew/whats-new.tsx`, `web/app/[lang]/[year]/whats-new/page.tsx`
- Modify: `web/lib/text/ko.ts`, `web/lib/text/en.ts`

**Interfaces:**
- Consumes (Task 5~7): `useLoad`, `DataState`, `whatsNewUrl`, `indexUrl`, `shortDate`, `longDate`, `sessionHref`, 타입 `WhatsNewFile`, `NewsItem`, `IndexFile`
- Produces: `filterNews(items, { q, category, lang })`, `groupNews(items, by, categories)`, `<WhatsNewView lang year />`, 경로 `/<언어>/<연도>/whats-new`

- [ ] **Step 1: 실패하는 테스트를 쓴다**

`web/lib/news.test.ts`:

```ts
import { describe, expect, it } from "vitest";

import { filterNews, groupNews } from "./news";
import type { NewsItem } from "./types";

const item = (id: string, date: string, categories: string[], ko: string, en: string, products: string[] = []): NewsItem => ({
  id, date, url: `https://aws.amazon.com/${id}/`, title: { ko, en }, summary: { ko: `${ko} 요약`, en: `${en} summary` },
  categories, products, sessions: [],
});
const A = item("a", "2026-11-17", ["analytics"], "EMR Serverless 최적화 에이전트", "Spark optimization agent", ["amazon-emr"]);
const B = item("b", "2026-11-17", ["compute", "analytics"], "M8g 인스턴스 출시", "M8g instances");
const C = item("c", "2026-11-16", ["compute"], "Lambda 실행 시간 연장", "Longer Lambda runs", ["aws-lambda"]);
const CATEGORIES = [
  { id: "analytics", label: { ko: "분석", en: "Analytics" }, count: 2 },
  { id: "compute", label: { ko: "컴퓨팅", en: "Compute" }, count: 2 },
];

describe("news", () => {
  it("filters by words in either title, the summary and the products, and by category", () => {
    expect(filterNews([A, B, C], { q: "lambda", category: "", lang: "ko" })).toEqual([C]);
    expect(filterNews([A, B, C], { q: "spark", category: "", lang: "ko" })).toEqual([A]);
    expect(filterNews([A, B, C], { q: "출시", category: "", lang: "en" })).toEqual([B]);
    expect(filterNews([A, B, C], { q: "amazon emr", category: "", lang: "ko" })).toEqual([A]);
    expect(filterNews([A, B, C], { q: "", category: "compute", lang: "ko" })).toEqual([B, C]);
    expect(filterNews([A, B, C], { q: "m8g", category: "analytics", lang: "ko" })).toEqual([B]);
  });

  it("groups by date, newest first", () => {
    expect(groupNews([A, B, C], "date", CATEGORIES)).toEqual([
      { id: "2026-11-17", items: [A, B] }, { id: "2026-11-16", items: [C] },
    ]);
  });

  it("groups by category in the file's order and repeats an item under each of its categories", () => {
    expect(groupNews([A, B, C], "category", CATEGORIES)).toEqual([
      { id: "analytics", items: [A, B] }, { id: "compute", items: [B, C] },
    ]);
  });
});
```

Run: `cd web && npm test`
Expected: FAIL (모듈 없음)

- [ ] **Step 2: 거르기와 묶기를 쓴다**

`web/lib/news.ts`:

```ts
import type { Lang } from "./site";
import type { NewsItem, WhatsNewFile } from "./types";

export type NewsGroup = { id: string; items: NewsItem[] };

function haystack(item: NewsItem, lang: Lang): string {
  return [item.title.ko, item.title.en, item.summary[lang], item.products.join(" ").replaceAll("-", " ")].join(" ").toLowerCase();
}

export function filterNews(items: NewsItem[], options: { q: string; category: string; lang: Lang }): NewsItem[] {
  const words = options.q.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8);
  return items.filter((item) => {
    if (options.category && !item.categories.includes(options.category)) return false;
    if (!words.length) return true;
    const target = haystack(item, options.lang);
    return words.every((word) => target.includes(word));
  });
}

/** Groups in display order: dates newest first, or categories in the order of the file. Empty groups are left out. */
export function groupNews(items: NewsItem[], by: "date" | "category", categories: WhatsNewFile["categories"]): NewsGroup[] {
  if (by === "date") {
    const dates = [...new Set(items.map((item) => item.date))].sort().reverse();
    return dates.map((date) => ({ id: date, items: items.filter((item) => item.date === date) }));
  }
  return categories
    .map((category) => ({ id: category.id, items: items.filter((item) => item.categories.includes(category.id)) }))
    .filter((group) => group.items.length > 0);
}
```

Run: `cd web && npm test`
Expected: 통과

- [ ] **Step 3: 문구를 더한다**

`ko.ts`에 더하고 `en.ts`에 같은 키를 영어로 더한다.

```ts
  newsLead: (from: string, count: number) => `${from}부터 ${count}건`,
  newsShown: (shown: number) => `${shown}건 표시`,
  groupLabel: "묶는 기준", groupDate: "날짜별", groupCategory: "분류별",
  newsSearch: "공지 검색", newsSearchPh: "공지 제목, 서비스 이름",
  allCategories: "전체", categoryLabel: "분류",
  linkedSessions: "연결된 세션",
  newsEmptyTitle: "조건에 맞는 공지가 없습니다", newsEmptyBody: "검색어나 분류를 바꿔 보세요.",
  openOriginal: "AWS 원문 보기",
```

- [ ] **Step 4: 화면을 쓴다**

`web/app/[lang]/[year]/whats-new/page.tsx`: 서버 구성 요소. `lang`과 `toYear(year)`를 확인하고 `<WhatsNewView lang={lang} year={year} />`. `generateMetadata`는 `{ title: "What's New" }`.

`web/components/whatsnew/whats-new.tsx` (`"use client"`): `useLoad<WhatsNewFile>(whatsNewUrl(year))`.

```html
<main><div class="wrap">
  <div class="phead">
    <div><h1>What's New</h1><p>{t.newsLead(longDate(range.from, lang), items.length)} · {t.newsShown(n)}</p></div>
    <div class="phead-actions"><div class="seg-page" role="group" aria-label={t.groupLabel}>[날짜별|분류별]</div></div>
  </div>
  <input class="input" type="search" aria-label={t.newsSearch} placeholder={t.newsSearchPh}>
  <div class="chips" role="group" aria-label={t.categoryLabel} style 없이, 위 여백은 .active와 같은 12px>
    <button class="chip" aria-pressed>{t.allCategories}</button>
    {분류마다 <button class="chip" aria-pressed>{label[lang]} <span class="mono">{count}</span></button>}
  </div>
  {묶음마다}
  <section class="wgroup">
    <h2>{날짜별이면 <span class="mono">{shortDate(id, lang)}</span>, 분류별이면 분류 이름} <span class="mono">{묶음의 건수}</span></h2>
    <ul class="panel wlist">
      <li class="witem">
        <h3><a href={url} target="_blank" rel="noopener noreferrer">{title[lang]}</a></h3>
        {한국어 화면이고 title.ko와 title.en이 다르면 <p class="orig">{title.en}</p>}
        <p class="sum">{summary[lang]}</p>
        <ul class="tags">{분류 이름들}{분류별 묶음이면 날짜도}</ul>
        {sessions가 있으면 <p class="meta">{t.linkedSessions}: 세션 링크들</p>}
      </li>
    </ul>
  </section>
</div></main>
```

- 상태는 검색어, 고른 분류(하나 또는 없음), 묶는 기준 세 가지다. 주소의 `?q=`, `?category=`, `?group=category`와 맞춘다(Task 8과 같이 마운트 때 읽고 `history.replaceState`로 쓴다).
- 한 번에 묶음을 넘나들며 공지 80건까지 그리고 `t.showMore(…)` 버튼으로 80건씩 더 그린다.
- 연결된 세션의 제목은 `useLoad<IndexFile>(indexUrl(year, lang))`에서 키로 찾는다. 연결된 세션이 있는 공지가 하나도 없으면 목록을 받지 않는다(`useLoad(null)`).
- 칩 묶음의 위 여백은 `globals.css`에 `.phead + .input + .chips { margin-top: 12px; }` 한 줄을 더해 준다.
- 결과가 없으면 `<div class="empty"><b>{t.newsEmptyTitle}</b>{t.newsEmptyBody}</div>`.

- [ ] **Step 5: 검사하고 커밋한다**

Run: `cd web && npm test && npm run typecheck && npm run build`
Expected: 모두 통과. 빌드 출력에 `/[lang]/[year]/whats-new`가 있다.

```bash
git add web
git commit -m "feat: build the What's New screen with search, categories and grouping

Claude-Session: <session-url>"
```

---
### Task 12: 보안 응답 헤더, 요청 로그, 로컬 미리보기, 배포 확인

CloudFront가 모든 응답에 보안 헤더를 붙이고 요청 로그를 버킷에 남기게 한다. 배포 전에 같은 경로 나눔과 헤더로 화면을 확인할 로컬 미리보기를 만든다.

**Files:**
- Create: `scripts/preview-site.mjs`, `scripts/preview-web.sh`
- Modify: `infra/terraform/edge/main.tf`, `infra/terraform/edge/variables.tf`, `infra/terraform/edge/outputs.tf`, `scripts/verify-site.sh`, `docs/runbooks/deploy.md`

**Interfaces:**
- Produces: Terraform 자원 `aws_cloudfront_response_headers_policy.site`, `aws_s3_bucket.logs`와 딸린 자원, 출력 `log_bucket`
- Produces: `scripts/preview-web.sh` (빌드한 뒤 `http://127.0.0.1:3210`에서 사이트를 연다. `PORT`로 바꾼다)

- [ ] **Step 1: 응답 헤더 정책과 로그 버킷을 더한다**

`infra/terraform/edge/variables.tf`에 더한다.

```hcl
variable "log_retention_days" {
  description = "Days the CloudFront request logs are kept"
  type        = number
  default     = 90
}
```

`infra/terraform/edge/main.tf`의 `locals`에 더한다.

```hcl
  # Next.js needs inline scripts and styles. The only outside frame is the cookie-less YouTube player.
  content_security_policy = join("; ", [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self'",
    "connect-src 'self'",
    "frame-src https://www.youtube-nocookie.com",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
  ])
```

`aws_wafv2_web_acl.site` 앞에 더한다.

```hcl
resource "aws_cloudfront_response_headers_policy" "site" {
  name    = "${var.project}-security"
  comment = "Security headers for every response of the site"

  security_headers_config {
    strict_transport_security {
      access_control_max_age_sec = 31536000
      include_subdomains         = false
      preload                    = false
      override                   = true
    }

    content_type_options {
      override = true
    }

    frame_options {
      frame_option = "DENY"
      override     = true
    }

    # The YouTube player refuses to play without a referrer.
    referrer_policy {
      referrer_policy = "strict-origin-when-cross-origin"
      override        = true
    }

    content_security_policy {
      content_security_policy = local.content_security_policy
      override                = true
    }
  }
}

# Request logs of the distribution. CloudFront's standard logging writes with a bucket ACL,
# so this bucket keeps ACLs on and grants the log delivery account.
data "aws_canonical_user_id" "current" {}

data "aws_cloudfront_log_delivery_canonical_user_id" "cloudfront" {}

resource "aws_s3_bucket" "logs" {
  bucket_prefix = "${var.project}-logs-"
  force_destroy = true
}

resource "aws_s3_bucket_public_access_block" "logs" {
  bucket                  = aws_s3_bucket.logs.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_ownership_controls" "logs" {
  bucket = aws_s3_bucket.logs.id

  rule {
    object_ownership = "BucketOwnerPreferred"
  }
}

resource "aws_s3_bucket_acl" "logs" {
  bucket     = aws_s3_bucket.logs.id
  depends_on = [aws_s3_bucket_ownership_controls.logs]

  access_control_policy {
    owner {
      id = data.aws_canonical_user_id.current.id
    }

    grant {
      permission = "FULL_CONTROL"

      grantee {
        id   = data.aws_canonical_user_id.current.id
        type = "CanonicalUser"
      }
    }

    grant {
      permission = "FULL_CONTROL"

      grantee {
        id   = data.aws_cloudfront_log_delivery_canonical_user_id.cloudfront.id
        type = "CanonicalUser"
      }
    }
  }
}

resource "aws_s3_bucket_lifecycle_configuration" "logs" {
  bucket = aws_s3_bucket.logs.id

  rule {
    id     = "expire"
    status = "Enabled"

    filter {}

    expiration {
      days = var.log_retention_days
    }
  }
}
```

`aws_cloudfront_distribution.site`를 고친다.

- `web_acl_id` 줄 아래에 더한다.

```hcl
  logging_config {
    bucket          = aws_s3_bucket.logs.bucket_domain_name
    prefix          = "cloudfront/"
    include_cookies = false
  }
```

- `default_cache_behavior`, `ordered_cache_behavior` 두 개, `dynamic "ordered_cache_behavior"`의 `content` 블록, 모두 네 곳에 `response_headers_policy_id = aws_cloudfront_response_headers_policy.site.id`를 더한다.
- 자원에 `depends_on = [aws_s3_bucket_acl.logs]`를 더한다.

`infra/terraform/edge/outputs.tf`에 더한다.

```hcl
output "log_bucket" {
  description = "Bucket that holds the CloudFront request logs"
  value       = aws_s3_bucket.logs.id
}
```

Run: `terraform -chdir=infra/terraform/edge fmt -check && terraform -chdir=infra/terraform/edge validate`
Expected: `Success! The configuration is valid.` 적용(`apply`)과 `plan -out`은 하지 않는다. `plan`을 돌렸다면 그 출력을 보고서에 옮기지 않는다.

- [ ] **Step 2: 로컬 미리보기를 쓴다**

`scripts/preview-site.mjs`: CloudFront가 하는 일을 흉내 낸다. `/data/*`와 `/img/*`는 `data/public/`의 파일로 답하고(없으면 버킷처럼 403), 나머지는 Next.js 서버로 넘기며, 모든 응답에 배포와 같은 보안 헤더를 붙인다.

```js
#!/usr/bin/env node
// Local stand-in for the CloudFront distribution: content paths come from data/public, everything
// else from the Next.js server, and every response carries the security headers of the real site.
import { createReadStream, statSync } from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CONTENT = path.join(ROOT, "data", "public");
const PORT = Number(process.env.PORT ?? 3210);
const UPSTREAM = Number(process.env.UPSTREAM_PORT ?? PORT + 1);
const TYPES = { ".json": "application/json", ".jpg": "image/jpeg", ".png": "image/png", ".svg": "image/svg+xml", ".html": "text/html; charset=utf-8" };

// Keep in step with local.content_security_policy in infra/terraform/edge/main.tf.
const SECURITY = {
  "content-security-policy": [
    "default-src 'self'", "script-src 'self' 'unsafe-inline'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data:",
    "font-src 'self'", "connect-src 'self'", "frame-src https://www.youtube-nocookie.com", "frame-ancestors 'none'",
    "base-uri 'self'", "form-action 'self'", "object-src 'none'",
  ].join("; "),
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "referrer-policy": "strict-origin-when-cross-origin",
};

function serveContent(request, response, pathname) {
  const file = path.join(CONTENT, decodeURIComponent(pathname));
  let size = -1;
  if (file.startsWith(CONTENT + path.sep)) {
    try {
      const stat = statSync(file);
      if (stat.isFile()) size = stat.size;
    } catch {
      // missing file
    }
  }
  if (size < 0) {
    response.writeHead(403, { ...SECURITY, "content-type": "application/xml" });
    response.end("<Error><Code>AccessDenied</Code></Error>");
    return;
  }
  response.writeHead(200, { ...SECURITY, "content-type": TYPES[path.extname(file)] ?? "application/octet-stream", "content-length": size, "cache-control": "public, max-age=300" });
  if (request.method === "HEAD") response.end();
  else createReadStream(file).pipe(response);
}

function proxy(request, response) {
  const upstream = http.request(
    { host: "127.0.0.1", port: UPSTREAM, path: request.url, method: request.method, headers: request.headers },
    (answer) => {
      response.writeHead(answer.statusCode ?? 502, { ...answer.headers, ...SECURITY });
      answer.pipe(response);
    },
  );
  upstream.on("error", () => {
    response.writeHead(502, { "content-type": "text/plain" });
    response.end("the web server is not answering");
  });
  request.pipe(upstream);
}

http.createServer((request, response) => {
  const pathname = new URL(request.url ?? "/", "http://localhost").pathname;
  if (/^\/(data|img|downloads)\//.test(pathname)) serveContent(request, response, pathname);
  else proxy(request, response);
}).listen(PORT, "127.0.0.1", () => console.log(`preview: http://127.0.0.1:${PORT} (web server on ${UPSTREAM})`));
```

`scripts/preview-web.sh`:

```bash
#!/usr/bin/env bash
# Builds the web app and serves the production build on this machine, with the local data mirror
# behind the same paths and response headers as the deployed site.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PORT="${PORT:-3210}"
STANDALONE="$ROOT/web/.next/standalone"

if [ ! -s "$ROOT/data/public/data/2026/index.ko.json" ]; then
  echo "data/public is missing: run the build commands first" >&2
  exit 1
fi

if [ "${SKIP_BUILD:-0}" != "1" ]; then
  (cd "$ROOT/web" && npm run build)
fi
rm -rf "$STANDALONE/.next/static" "$STANDALONE/public"
cp -r "$ROOT/web/.next/static" "$STANDALONE/.next/static"
cp -r "$ROOT/web/public" "$STANDALONE/public"

PORT="$((PORT + 1))" HOSTNAME=127.0.0.1 node "$STANDALONE/server.js" &
WEB_PID=$!
trap 'kill "$WEB_PID" 2>/dev/null || true' EXIT
PORT="$PORT" node "$ROOT/scripts/preview-site.mjs"
```

Run: `chmod +x scripts/preview-web.sh scripts/preview-site.mjs && bash -n scripts/preview-web.sh && node --check scripts/preview-site.mjs`
Expected: 출력 없음

그다음 실제로 띄워 확인한다(끝나면 내린다).

```bash
PORT=3210 scripts/preview-web.sh > /tmp/preview.log 2>&1 &
sleep 25
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:3210/ko                                 # 200
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:3210/ko/2026/sessions                   # 200
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:3210/ko/2027/sessions                   # 404
curl -s -o /dev/null -w '%{http_code} %{content_type}\n' http://127.0.0.1:3210/data/2026/index.ko.json  # 200 application/json
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:3210/data/2026/sessions/none.json       # 403
curl -s -o /dev/null -D - http://127.0.0.1:3210/ko | grep -i -c 'content-security-policy'          # 1
kill %1
```

`/tmp/preview.log`는 확인 뒤 지운다.

- [ ] **Step 3: `scripts/verify-site.sh`를 넓힌다**

`check "http redirects to https" …` 줄 아래에 더한다.

```bash
for page in /ko/2025 /ko/2026/sessions /en/2025/sessions /ko/2026/sessions/2026-KEY002 /ko/2026/agenda /ko/2025/agenda /ko/2026/whats-new; do
  check "page $page" "$(curl -s -o /dev/null -w '%{http_code}' "$BASE$page")" "200"
done
check "unknown year" "$(curl -s -o /dev/null -w '%{http_code}' "$BASE/ko/2027/sessions")" "404"
check "session key of another year" "$(curl -s -o /dev/null -w '%{http_code}' "$BASE/ko/2026/sessions/2025-CMP307")" "404"

headers="$(curl -s -o /dev/null -D - "$BASE/ko" | tr -d '\r' | tr 'A-Z' 'a-z')"
for header in "content-security-policy: default-src 'self'" "strict-transport-security: max-age=31536000" \
  "x-content-type-options: nosniff" "x-frame-options: deny" "referrer-policy: strict-origin-when-cross-origin"; do
  if printf '%s\n' "$headers" | grep -q -F "$header"; then
    echo "ok    header $header"
  else
    echo "FAIL  header missing: $header"
    exit 1
  fi
done
check "data carries the headers too" \
  "$(curl -s -o /dev/null -D - "$BASE/data/2026/index.ko.json" | tr -d '\r' | tr 'A-Z' 'a-z' | grep -c '^x-content-type-options: nosniff')" "1"
```

파일 끝의 `echo "all checks passed"` 앞에 더한다.

```bash
korean="$(curl -s --compressed "$BASE/data/2026/index.ko.json" | python3 -c '
import json, re, sys
sessions = json.load(sys.stdin)["sessions"]
print(sum(1 for s in sessions if re.search("[가-힣]", s["oneLine"])))')"
if [ "$korean" -gt 1500 ]; then
  echo "ok    $korean sessions of 2026 have a Korean one-liner"
else
  echo "FAIL  only $korean sessions of 2026 have a Korean one-liner"
  exit 1
fi
thumb="$(curl -s --compressed "$BASE/data/2025/index.ko.json" | python3 -c 'import json,sys; print(json.load(sys.stdin)["sessions"][0]["key"])')"
check "thumbnail type" "$(curl -s -o /dev/null -w '%{content_type}' "$BASE/img/2025/$thumb.jpg")" "image/jpeg"
```

Run: `bash -n scripts/verify-site.sh`
Expected: 출력 없음

- [ ] **Step 4: 운영 문서를 고친다**

`docs/runbooks/deploy.md`:

- "구성" 표의 `infra/terraform/edge` 줄을 "CloudFront 배포, VPC origin, WAF, 버킷 정책, 보안 응답 헤더, 요청 로그 버킷"으로 바꾸고, `scripts/` 줄을 "이미지 빌드, 데이터 올리기, 배포 확인, 로컬 미리보기"로 바꾼다.
- "다시 배포" 절 앞에 절을 더한다.

```markdown
## 배포 전 확인

`scripts/preview-web.sh`는 웹을 빌드해 `http://127.0.0.1:3210`에서 연다. `/data/*`와 `/img/*`는 로컬의 `data/public/`에서 답하고 응답 헤더는 배포와 같다. 화면을 고친 뒤에는 여기서 먼저 확인한다.
```

- "주의" 절에 두 줄을 더한다.

```markdown
- 요청 로그는 `terraform -chdir=infra/terraform/edge output -raw log_bucket`의 버킷 `cloudfront/` 아래에 쌓이고 90일 뒤 지워진다. 로그에는 접속 IP가 들어 있다.
- 콘텐츠 보안 정책은 `infra/terraform/edge/main.tf`와 `scripts/preview-site.mjs` 두 곳에 있다. 바깥 주소를 새로 쓰게 되면 두 곳을 함께 고친다.
```

- [ ] **Step 5: 커밋한다**

```bash
git add infra/terraform/edge scripts docs/runbooks/deploy.md
git commit -m "feat: add security response headers, request logs and a local preview of the site

Claude-Session: <session-url>"
```

---

### Task 13: 실제 데이터 만들기, 화면 확인, 배포 (조정자가 직접 한다)

하위 에이전트에 맡기지 않는다. 실제 Bedrock 호출과 배포가 들어 있다.

- [ ] **Step 1: 초록 요약 시범 40개**

```bash
uv run reinvent generate-abstracts --year 2026 --limit 40
```

만든 40개를 읽어 원칙(초록에 있는 내용만, 제목과 이름은 원문, 과장 없음)을 지키는지 본다. 출력의 토큰 수로 전체 비용을 계산한다. 문제가 있으면 `INSTRUCTIONS`를 고치고 `PROMPT_VERSION`을 올린 뒤 다시 돌린다.

- [ ] **Step 2: 전체 생성과 썸네일**

```bash
uv run reinvent generate-abstracts --year 2026
uv run reinvent generate-whatsnew --year 2026
uv run reinvent generate-whatsnew --year 2025
uv run reinvent collect-thumbnails --year 2025
for year in 2026 2025; do uv run reinvent build --year "$year"; uv run reinvent build-whatsnew --year "$year"; done
```

실패한 항목 수와 토큰 수, 받지 못한 썸네일 수를 기록한다. 실패가 남으면 같은 명령을 한 번 더 돌린다(만든 항목은 건너뛴다).

- [ ] **Step 3: 로컬 미리보기에서 헤드리스 브라우저로 확인**

`scripts/preview-web.sh`를 띄우고 다음을 본다.

- 홈(2026, 2025), 세션 목록, 세션 상세(2026 한 개, 2025 한 개), 내 일정, What's New를 한국어와 영어, 라이트와 다크, 넓은 화면(1440px)과 휴대폰(390px)으로 찍는다.
- 콘솔 오류, 실패한 요청, 콘텐츠 보안 정책 위반, 가로 넘침이 없어야 한다.
- 동작: 검색과 필터가 주소에 남고 새로 고쳐도 유지된다. 언어를 바꾸면 같은 화면과 필터가 남는다. 테마 선택이 새로 고친 뒤에도 남는다. 세션을 담으면 내 일정에 나온다. 달력 파일이 내려받아지고 `BEGIN:VEVENT`가 담은 수만큼 있다. 2025 세션에서 재생을 누르기 전에는 YouTube로 가는 요청이 없고, 누르면 `youtube-nocookie.com` iframe이 뜬다.
- 화면을 시안과 견주어 어긋난 곳을 고친다.

- [ ] **Step 4: 브랜치 전체 검토**

`superpowers:requesting-code-review`의 절차로 브랜치 전체를 검토받고 고친다.

- [ ] **Step 5: 사용자 승인 뒤 배포**

사용자에게 화면 스크린샷과 생성 비용을 알리고 배포 승인을 받는다. 승인 뒤:

```bash
scripts/build-web.sh
k8s/web/install.sh diff
k8s/web/install.sh apply
terraform -chdir=infra/terraform/edge plan     # 헤더 정책, 로그 버킷과 딸린 자원이 생기고 배포가 바뀌는지 확인
terraform -chdir=infra/terraform/edge apply
scripts/publish-data.sh
scripts/verify-site.sh
```

배포 주소에서 Step 3의 확인을 다시 한다. 두 Terraform 상태 파일의 사본을 `~/.config/my-reinvent/tfstate-backup/`에 새로 둔다.

- [ ] **Step 6: 기록**

이 계획 끝에 "실행 중 바뀐 것", "뒤로 넘긴 것", "배포 결과"를 적고 커밋한다.

## 뒤 단계로 넘기는 것

- 4단계: 2025 세션의 한국어 한 줄 소개와 요약, 상세 정리, 장 구분, 주제 태그, What's New와 세션의 연결, 다운로드 HTML. 이 단계의 화면은 그 필드가 채워지면 그대로 보여 준다.
- 5단계: 챗봇 화면과 머리의 메뉴 항목.
- 세션 상세를 서버에서 그리는 일(검색 엔진과 링크 미리보기용 제목)은 서버가 S3를 읽게 되는 5단계에서 함께 정한다.
- What's New의 날짜 범위 선택은 넣지 않았다. 날짜별 묶음과 검색, 분류로 찾는다. 쓰임을 보고 더한다.

## 실행 중 바뀐 것

과업 1~12를 실행하며 과업별 검토, 화면 확인, 브랜치 전체 검토가 고친 내용이다. 위 과업 본문의 코드보다 저장소의 파일이 최신이다.

생성과 데이터:

- Sonnet 5.5는 사고가 기본으로 켜져 있고 기본 노력 수준이 `high`다. 사고 분량이 `max_tokens`에 들어가 20개 묶음이 모두 한도에 걸렸다. 생성은 `output_config.effort`를 `low`로 두고 한도에 사고 분량을 더했다.
- 모델 호출의 모든 실패를 `GenerateError`로 감싸고, 쓰지 못한 답의 토큰도 사용량에 더한다. `BedrockJson`은 테스트용 클라이언트를 받는다.
- What's New 작업 파일은 답을 받을 때마다 저장한다. 제목 길이 한도는 140자다(버전 번호를 여러 개 적는 공지가 있다).
- 묶음 크기의 상한(초록 25, What's New 30)을 두고, `generate-abstracts`는 카탈로그에서 온 연도만 받는다.
- `publish_sessions`가 `labels.<언어>.json`(태그 표시 이름)을 함께 쓴다. 세션 상세 화면은 이 파일을 쓰고 목록 전체를 받지 않는다.
- `scripts/publish-data.sh`는 생성한 한국어 글이 없는 로컬 데이터를 올리지 않는다(필수 파일과 한국어 비율 75%를 먼저 확인한다). 그림을 JSON보다 먼저 올린다. 새 기기에서는 `scripts/pull-data.sh`로 `raw/`, `work/`, 그림을 먼저 받는다.

화면:

- 과업 8~11은 과업마다 git 작업 폴더를 따로 만들어 동시에 진행했다. 네 화면의 문구는 미리 커밋해 두었다.
- `useLoad`의 상태는 주소에 묶여 있고, 이미 받은 값은 첫 렌더부터 쓴다. 목록으로 가는 링크는 `listHref`가 만든다.
- 목록과 What's New의 주소 동기화는 `useQueryState` 훅 하나가 맡는다. 주소 쓰기는 마지막 변경 0.25초 뒤에 하고, Next.js가 화면을 옮기기 시작하면 `web/instrumentation-client.ts`가 대기 중인 쓰기를 먼저 내보낸다.
- 펼친 줄 수는 주소별로 `sessionStorage`에 둔다(`ri.rows:`, `ri.news:`). Global Constraints의 저장소 키 네 가지에 이 두 가지가 더해졌다.
- 목록의 세션 링크는 미리 불러오지 않는다(`prefetch={false}`).
- 홈의 "오늘"과 D-day는 방문자 기기가 아니라 행사 현지 날짜로 계산한다.
- 데이터에서 온 주소는 `web/lib/safe-url.ts`로 확인한 뒤 링크와 그림에 쓴다.
- 본문 바로가기 링크, 화면마다 하나의 `<main id="main">`, 건너뛰지 않는 제목 단계, 잘리지 않는 초점 표시를 더했다.
- vitest 설정 파일 이름은 `web/vitest.config.mts`다.

인프라와 스크립트:

- 콘텐츠 보안 정책은 `infra/terraform/edge/content-security-policy.txt` 한 파일에 있고 Terraform, 로컬 미리보기, 배포 확인 스크립트가 함께 읽는다.
- `scripts/verify-site.sh`는 데이터 파일과 표시 이름 파일, 원본이 노출되지 않는지, 네 가지 응답의 보안 헤더 전체를 확인한다.

## 검토에서 뒤로 넘긴 것

- 4단계: 2025 세션의 한국어 한 줄 소개와 요약. 상세 정리의 링크를 허용한 주소로 제한하는 일. 장별 바로가기가 생기면 좁은 화면의 초점 순서와 오른쪽 패널의 고정 위치를 다시 본다. 관련 세션의 제목과 코드를 상세 파일에 함께 넣어 목록 없이 그리게 한다. 실패한 묶음을 반으로 나눠 다시 부르기(지금은 `--batch-size 1`로 피한다).
- 5단계: 세션 상세를 서버에서 그려 링크 미리보기에 제목과 설명을 싣는 일.
- 6단계: 오래 열어 둔 탭이 새 데이터를 받게 하는 일. What's New 생성이 동시에 두 번 돌 때의 잠금. `work/`를 쓰는 곳을 한 곳으로 정하는 일.
- 그 밖: Navigation API가 없는 브라우저에서 필터를 건 채 머리의 "세션"을 누르면 필터가 남는다. 훅(`useQueryState`, `use-stored`)의 테스트는 DOM 환경이 없어 쓰지 못했다. 내 일정에서 담기를 풀면 초점이 본문으로 간다. 필터 체크 상자의 초점 표시가 좁다. 변경 직후 0.25초 안에 브라우저의 뒤로 가기를 누르면 그 변경이 주소에 남지 않는다.

## 배포 결과 (2026-11-18)

사용자의 승인을 받아 Task 13의 5단계를 실행했다. 요청 로그는 90일 보관으로 정했다. 주소와 계정 값은 이 저장소에 적지 않는다(`terraform -chdir=infra/terraform/edge output`으로 본다).

- 순서를 웹, 데이터, 공개 경로로 바꿨다. 새 화면이 읽는 `labels.<lang>.json`이 버킷에 아직 없었기 때문에, 10분 걸리는 공개 경로 변경보다 데이터를 먼저 올렸다.
- 웹: 이미지를 새로 빌드해 올렸고 매니페스트의 차이는 이미지 태그 하나였다. Pod 2개가 순서대로 교체됐고 2개 모두 준비 상태다.
- 데이터: 두 해를 현재 코드로 다시 빌드한 뒤 공개 파일 4,039개(데이터 17MB, 썸네일 80MB)를 올렸다. 색인 파일은 Brotli로 압축되어 내려간다(2026 한국어 색인 1.6MB가 298KB).
- 공개 경로: 자원 6개가 생기고 CloudFront 배포 1개가 제자리에서 바뀌었다. 적용 뒤 `plan`에 변경이 없다. 요청 로그는 켜져 있고 쿠키는 남기지 않는다. 로그 버킷은 공개 차단 네 항목이 모두 켜져 있고 90일 뒤 지우는 규칙이 있다. 적용 몇 분 뒤 첫 로그 파일이 쌓였다.
- `scripts/verify-site.sh`의 검사 69개가 통과했다. 응답 네 종류(화면, 데이터, 썸네일, 빌드 파일)에 보안 헤더가 모두 붙고, `/raw`와 `/work` 경로는 사이트로 나오지 않는다.
- 배포 주소에서 헤드리스 브라우저로 조작 시험 25개와 화면 20개 점검을 다시 돌려 모두 통과했다. 콘솔 오류, 가로 넘침, 콘텐츠 보안 정책 위반이 없고, 재생을 누르기 전에는 사이트 밖으로 나가는 요청이 없다.
- 공개 경로 상태 파일의 사본을 저장소 밖 `~/.config/my-reinvent/tfstate-backup/`에 갱신했다. 저장한 plan 파일은 없다.
- 과업 8에서 11까지 쓴 작업 트리와 브랜치(`s3-task8`부터 `s3-task11`)는 본 브랜치에 같은 변경이 있는 것을 `git cherry`로 확인하고 지웠다.
