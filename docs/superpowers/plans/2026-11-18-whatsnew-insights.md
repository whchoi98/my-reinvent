# What's New 인사이트와 기간 필터 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** What's New 공지를 누르면 AWS 사이트로 바로 가지 않고, 미리 만들어 둔 한국어와 영어 정리(무엇이 나왔는지, 주요 특징, 지원 리전, 가격, 핵심)를 보여 주고 맨 아래에 원문 주소를 둔다. 목록에는 기간 필터를 더한다. 2025년은 전 기간, 2026년은 10월부터 12월까지를 다룬다.

**Architecture:** 수집기가 이미 받아 둔 공지 본문으로 Sonnet 5.5가 공지 하나에 호출 한 번으로 두 언어의 정리를 만든다(`work/insights/<연도>/<id>.json`). `build-whatsnew`가 목록을 월별 파일로 나누고 공지마다 상세 파일을 쓴다. 화면은 작은 색인 파일을 먼저 받고, 고른 기간의 월 파일만 받는다. 상세 화면은 공지의 상세 파일 하나를 받는다.

**Tech Stack:** Python 3.12(uv, pytest), Anthropic SDK(`AnthropicBedrock`, 구조화된 출력), Next.js 16, TypeScript, vitest.

**Spec:** `docs/superpowers/specs/2026-11-18-my-reinvent-design.md` 4절(저장 구조), 5절(수집), 6.3절, 7절. 사용자가 2026-11-18에 준 지시: 공지를 고르면 정리를 보여 주고 아래에 원문 주소를 둔다(예시 글을 함께 줌), 2025와 2026의 내용을 한글과 영어로 미리 적재한다, 기간별 필터를 둔다, 2026은 10월부터 12월까지, 2025는 전 기간을 수집한다.

## Global Constraints

- 정리를 만드는 모델은 Sonnet 5.5(`config.SONNET_MODEL`)뿐이다. 공지 하나에 호출 한 번으로 한국어와 영어를 함께 받는다.
- 정리에는 공지의 제목과 본문에 있는 내용만 쓴다. 본문에 없는 수치, 기능, 리전, 요금을 더하지 않는다. 두 자리 이상의 수는 원문에 있어야 한다(검사한다).
- 만든 글에는 이모지, 느낌표, 엠대시(—), 화살표(→), 가운데점(·), 주소를 넣지 않는다. 날짜와 원문 링크는 화면이 데이터에서 그린다.
- AWS 서비스와 기능 이름은 원문 표기 그대로 둔다. 세션 제목은 번역하지 않는다(What's New 제목은 한국어 제목을 따로 둔다).
- 목록과 홈에서 공지 제목은 사이트 안의 상세 화면으로 간다. AWS 원문 링크는 상세 화면 맨 아래에 둔다.
- 화면이 쓰는 모든 것은 `public/data/whatsnew/` 아래에 미리 저장한다. 화면과 챗봇은 요청 시점에 AWS 사이트를 부르지 않는다.
- 화면 문구는 한국어와 영어 둘 다 둔다. 장식용 이모지를 쓰지 않는다. 기존 화면의 클래스와 색을 따른다.
- 계정 ID, ARN, 버킷 이름, 배포 주소를 저장소에 적지 않는다.
- 테스트는 모델과 네트워크를 가짜로 바꾼다. 구현자는 실제 모델을 부르지 않고, `data/`를 건드리지 않고, `uv run reinvent ...`를 돌리지 않는다. 배포하지 않는다.
- 코드, 주석, 커밋 메시지는 영어, 문서는 한국어다. 커밋 메시지 끝에 `Claude-Session: <session-url>` 줄을 둔다.
- Python 과업은 `uv run pytest -q`, 웹 과업은 `web/`에서 `npx vitest run`, `npx tsc --noEmit`, `npm run build`가 통과해야 한다.

## 시험으로 확인한 값 (2026-11-18)

- What's New 목록 API로 2025년 전 기간은 2,306건이다(1월 140, 2월 143, 3월 231, 4월 213, 5월 206, 6월 204, 7월 48, 8월 106, 9월 212, 10월 213, 11월 399, 12월 191). 2026년 10월 1일부터는 450건이다(10월 231, 11월 219).
- 본문은 평균 1,300자, 가장 긴 것이 556단어다. 본문이 빈 공지는 없고 분류가 없는 공지가 28건이다.
- 공지의 공개 id는 `launch-…`, UUID, 그리고 100자가 넘는 긴 것이 있다. 모두 `[a-z0-9-]`만 쓴다.
- 사용자의 예시와 같은 공지(Transit Gateway와 Gateway Load Balancer)로 아래 프롬프트를 시험했다. 16초, 입력 2,590토큰, 출력 1,642토큰, 공개 단가로 약 0.022달러다. 주요 특징 묶음 2개, 리전과 가격 줄, 핵심 두 문단이 예시와 같은 구성으로 나왔다.
- 전체 비용 추정: 정리 2,756건에 약 61달러, 새로 늘어난 공지의 한국어 제목과 요약 약 2,100건에 약 8달러.

## 데이터의 약속

정리 한 벌(`Insight`):

```json
{
  "headline": "AWS Transit Gateway, Gateway Load Balancer Native Integration 지원",
  "benefit": "네트워크 보안 배포와 관리 간소화",
  "lead": ["문단", "문단"],
  "features": [{ "title": "Gateway Load Balancer 연결", "points": ["…", "…"] }],
  "regions": "…", "pricing": "…", "oneLine": "…",
  "takeaway": ["문단", "문단"]
}
```

작업 기록 `work/insights/<연도>/<id>.json`:

```json
{ "inputHash": "16자", "promptVersion": "insight-1", "model": "…", "at": "2026-11-18T23:50:00+00:00", "ko": Insight, "en": Insight }
```

공개 파일(`public/data/whatsnew/` 아래):

| 파일 | 내용 |
|---|---|
| `<연도>.json` | 지금과 같은 전체 목록. 항목마다 `insight`(참, 거짓)가 더해진다. 챗봇 서버가 읽는다. |
| `<연도>/index.json` | `{ year, range: {from, to}, updatedAt, total, categories: [{id, label, count}], months: [{id: "2025-12", count}], latest: [항목 8개] }`. `months`와 `latest`는 최신순이다. |
| `<연도>/months/<YYYY-MM>.json` | `{ year, month, items: [항목] }`. 최신순이다. |
| `<연도>/items/<id>.json` | `{ id, year, date, url, title: {ko, en}, summary: {ko, en}, categories, products, insight: {ko, en} 또는 null, sessions: [] }` |

목록 항목은 지금의 `NewsItem`에 `insight: boolean`을 더한 것이다. 공개 id는 `^[a-z0-9-]{1,160}$`이다.

## 파일 구성

| 파일 | 하는 일 | 과업 |
|---|---|---|
| `src/reinvent/config.py` | 연도별 What's New 기간(`whatsnew_from`, `whatsnew_to`) | 1 |
| `src/reinvent/generate/insights.py` (새 파일) | 프롬프트, 스키마, 검사, 생성, 기록 읽기 | 1 |
| `src/reinvent/cli.py` | `generate-insights` 명령, `collect-whatsnew`의 기간, `build-whatsnew`의 출력 | 1, 2 |
| `src/reinvent/normalize/whatsnew.py` | 전체 목록, 색인, 월 파일, 상세 파일 쓰기 | 2 |
| `scripts/publish-data.sh` | 꼭 있어야 하는 파일 목록에 색인 추가 | 2 |
| `web/lib/site.ts`, `web/lib/nav.ts`, `web/lib/types.ts` | 주소와 형식 | 3 |
| `web/lib/news.ts`, `web/lib/data.ts` | 기간 계산, 거르기, 여러 파일 받기 | 3 |
| `web/components/whatsnew/whats-new.tsx` | 색인과 월 파일로 그리는 목록, 기간 필터, 신규 표시 | 3 |
| `web/components/home/*`, `web/components/detail/rail.tsx`, `web/lib/pwa.ts` | 전체 목록 대신 색인과 상세 파일 사용 | 3 |
| `web/app/[lang]/[year]/whats-new/[id]/page.tsx`, `web/components/whatsnew/news-detail.tsx` (새 파일) | 상세 화면 | 4 |
| `web/lib/chat/tools.ts`, `web/lib/chat/agent.ts` | 답의 공지 링크를 사이트의 상세 화면으로 | 5 |
| `scripts/verify-site.sh`, `docs/runbooks/deploy.md` | 배포 확인과 절차 | 5 |

---

### Task 1: 수집 기간과 정리 생성 (Python)

**Files:**
- Modify: `src/reinvent/config.py`, `src/reinvent/cli.py`
- Create: `src/reinvent/generate/insights.py`
- Test: `tests/test_config.py`, `tests/test_generate_insights.py` (새 파일), `tests/test_cli.py`

**Interfaces:**
- Consumes: `reinvent.generate.bedrock.JsonModel`, `Usage`; `reinvent.generate.batch.GenerateResult`; `reinvent.generate.whatsnew.public_id(entry)`; `reinvent.generate.style.has_hangul`, `style_problems`; `reinvent.text.clean_text`; `reinvent.errors.GenerateError(message, usage=None, answer=None)`; `LocalStore`.
- Produces (과업 2가 쓴다):
  - `config.Event`에 `whatsnew_to: date` 필드. `EVENTS[2025]`는 `whatsnew_from=date(2025, 1, 1)`, `whatsnew_to=date(2025, 12, 31)`. `EVENTS[2026]`은 `date(2026, 10, 1)`, `date(2026, 12, 31)`.
  - `insights.INSIGHT_VERSION = "insight-1"`
  - `insights.insight_key(year: int, public: str) -> str` → `work/insights/<year>/<public>.json`
  - `insights.insight_hash(entry: dict) -> str` (제목과 `source_text(entry)`의 sha256 앞 16자)
  - `insights.source_text(entry: dict) -> str` (`clean_text(bodyHtml)`의 앞 6,000자)
  - `insights.load_insights(store: LocalStore, year: int) -> dict[str, dict]` (공개 id → 기록. 읽지 못하는 파일은 건너뛴다)
  - `insights.current(record: dict | None, entry: dict) -> dict | None` (기록의 `inputHash`와 `promptVersion`이 지금 것과 같으면 `{"ko": …, "en": …}`, 아니면 `None`)
  - `insights.insight_problems(answer: dict, source: str) -> list[str]`
  - `insights.generate_insights(store, raw, model, *, keys=None, limit=None, concurrency=6, stop_after_failures=10, now=None, log=print) -> GenerateResult`
  - CLI `generate-insights --year N [--keys a,b] [--limit N] [--concurrency N] [--stop-after-failures N]`

- [ ] **Step 1: 기간 설정.** `Event`에 `whatsnew_to`를 더하고 위 값으로 바꾼다. `cli.collect_whats_new`는 `collect_whatsnew(client, args.year, event.whatsnew_from, event.whatsnew_to)`를 부른다. `tests/test_config.py`에 두 연도의 기간을 검사하는 테스트를 더하고, 기존 테스트 가운데 옛 기간에 기대던 것을 고친다. 수집기(`collectors/whatsnew.py`)는 고치지 않는다(끝 날짜가 미래여도 동작한다. 이 점을 가짜 응답으로 테스트 하나에 담는다: 끝 날짜가 응답의 가장 새 글보다 뒤여도 기간 안의 글을 모두 돌려준다).

- [ ] **Step 2: 검사 함수의 실패하는 테스트.** `tests/test_generate_insights.py`에 아래 경우를 쓴다. 좋은 답 하나(`GOOD`)를 모듈 상수로 두고 경우마다 한 곳만 바꾼다.
  - 좋은 답은 문제가 없다.
  - `lead`가 0개이거나 3개, `takeaway`가 0개이거나 3개, `features`가 0개이거나 4개, 한 묶음의 `points`가 1개이거나 5개면 문제다.
  - 한국어와 영어의 묶음 수가 다르면 문제다.
  - 한국어 `lead`에 한글이 없으면 문제다. 영어 어느 칸에든 한글이 있으면 문제다.
  - 어느 칸에든 `!`, 이모지(예: `🎉`, `1️⃣`), `—`, `→`, `·`, `http`가 있으면 문제다.
  - 원문에 없는 두 자리 이상의 수(예: 원문에 `80`이 없는데 답에 `80%`)는 문제다. 원문에 `1,000`이 있고 답이 `1000`이면 문제가 아니다. 한 자리 수는 검사하지 않는다. `m7g.large`처럼 원문에 있는 이름 속의 수는 문제가 아니다.
  - 길이: `headline`은 한국어 4~90자, 영어 4~140자. `benefit`은 한국어 2~50자, 영어 2~90자. `points`는 2~140자. `regions`, `pricing`은 2~400자. `oneLine`은 10~300자. `lead`와 `takeaway`의 문단은 10~600자. 범위를 벗어나면 문제다.
  Run: `uv run pytest tests/test_generate_insights.py -q` → FAIL(모듈 없음).

- [ ] **Step 3: `insights.py`의 스키마, 프롬프트, 검사.** 스키마는 `{"ko": Insight, "en": Insight}`이고 `additionalProperties: false`, 모든 칸이 `required`다. 배열에 `minItems`, `maxItems`를 쓰지 않는다(구조화된 출력이 받지 않는다. 개수는 `insight_problems`가 본다). 프롬프트는 아래 글자 그대로 쓴다(`{title}`, `{body}`만 채운다).

```text
AWS What's New 공지 하나를 읽고, 바쁜 엔지니어가 1분 안에 핵심을 파악할 수 있는 정리를 한국어(ko)와 영어(en)로 만든다. 두 언어는 같은 내용, 같은 구성이다.

항목:
- headline: 무엇이 나왔거나 바뀌었는지. 명사구로 끝낸다. 예: "AWS Transit Gateway, Gateway Load Balancer Native Integration 출시". 70자 이내(영어는 110자 이내).
- benefit: 그래서 무엇이 좋아지는지를 한 구절로. 예: "보안 Inspection Architecture 간소화". 30자 이내(영어는 60자 이내).
- lead: 문단 1~2개. 첫 문단은 무엇이 나왔는지 한 문장, 둘째 문단은 그것으로 달라지는 점을 1~2문장으로 쓴다.
- features: 주요 특징 묶음. 묶음마다 title(짧은 명사구)과 points(2~4개)를 둔다. 묶음 수는 공지의 분량에 맞춘다. 리전 확장이나 버전 추가 같은 짧은 공지는 1개, 일반 공지는 2개, 큰 출시는 3개까지. points는 한 줄 명사구로 쓴다("~ 지원", "~ 자동 생성", "~ 불필요").
- regions: 지원 리전. 본문에 적힌 대로 한 줄로 쓴다. 본문에 없으면 한국어는 "발표에 명시되지 않음", 영어는 "Not stated in the announcement".
- pricing: 가격 정보 한 줄. 본문에 요금 설명이 없으면 그렇게 쓰고("별도 요금은 발표에 명시되지 않음"), 확인할 곳이 본문에 있으면 덧붙인다.
- oneLine: 이 공지를 한 문장으로 줄인 말. 누가 한 말처럼 꾸미지 않는다.
- takeaway: 문단 1~2개. 이번 변경의 핵심이 무엇인지와 어떤 환경이나 팀에 의미가 있는지를 쓴다. lead를 되풀이하지 않는다.

지킬 것:
- 본문과 제목에 있는 내용만 쓴다. 본문에 없는 수치, 기능, 리전, 요금, 효과를 더하지 않는다.
- AWS 서비스와 기능 이름, 인스턴스 유형, 회사 이름은 원문 표기 그대로 둔다. 업계에서 영어로 쓰는 기술 용어는 한국어 정리에서도 영어로 둔다(Endpoint, Route Table, Workload 등).
- 한국어 문장은 "~합니다"체로 쓴다. points와 headline, benefit은 명사구다.
- 과장 표현("혁신적", "강력한", "획기적", "완벽한")과 느낌표, 이모지를 쓰지 않는다.
- 엠대시(—), 화살표(→), 가운데점(·)을 쓰지 않는다.
- 문장을 "오늘"이나 "이제"로 시작하지 않는다.
- 한국어 정리에서 AWS Region을 가리키는 말은 "리전"으로 쓴다. 리전의 이름은 원문 표기 그대로 둔다(예: "Asia Pacific (Thailand) 리전").
- 날짜와 링크는 넣지 않는다(화면이 따로 보여 준다).

공지 제목: {title}

공지 본문:
{body}
```

  다시 시도할 때는 프롬프트 끝에 아래를 붙인다(`{problems}`는 문제 목록을 `; `로 이은 것, 400자까지).

```text

앞선 답은 다음 이유로 쓸 수 없었다: {problems}
같은 문제가 없도록 처음부터 다시 쓴다.
```

  수 검사는 답의 모든 글에서 `\d[\d,.]*\d`에 맞는 것을 찾아 쉼표와 끝의 마침표를 떼고, 같은 방식으로 다듬은 원문(제목과 `source_text`)에 들어 있는지 본다. 문제 문자열은 `"<언어>.<칸>: <이유>"` 꼴로 쓴다(예: `ko.features[1].points: 5 items`, `en.oneLine: number 80 is not in the source`).
  Run: `uv run pytest tests/test_generate_insights.py -q` → 검사 테스트 PASS.

- [ ] **Step 4: 생성 함수의 실패하는 테스트.** 가짜 모델(`complete(prompt, schema, max_tokens, system=None)`이 정해 둔 답을 차례로 돌려주고 받은 프롬프트를 기록)과 임시 폴더의 `LocalStore`로 쓴다.
  - 공지 두 개에 좋은 답이면 `work/insights/<연도>/<id>.json` 두 개가 생기고 `written == 2`다. 기록에 `inputHash`, `promptVersion`, `model`, `at`, `ko`, `en`이 있다.
  - 다시 돌리면 호출이 없고 `skipped == 2`다.
  - 본문이 바뀐 공지와 `promptVersion`이 다른 기록은 다시 만든다.
  - 첫 답에 문제가 있고 둘째 답이 좋으면 기록이 쓰이고, 둘째 호출의 프롬프트에 첫 답의 문제가 들어 있다. 두 번의 토큰이 `usage`에 더해진다.
  - 두 번 다 문제면 `failed`에 공개 id가 들어가고 기록은 쓰이지 않으며, 마지막 답이 `work/rejected/insights/<연도>/<id>.json`에 남는다.
  - 모델이 `GenerateError`를 던지면(예: 거절) 그 공지는 실패로 세고 다음 공지로 넘어간다.
  - `keys`를 주면 그 공개 id만, `limit`를 주면 앞에서 그 수만 한다.
  - 실패가 `stop_after_failures`번 이어지면 아직 시작하지 않은 공지를 시작하지 않는다.
  Run → FAIL.

- [ ] **Step 5: `generate_insights` 구현.** 공지 하나에 `model.complete(prompt, SCHEMA, 6000)` 한 번. 문제가 있으면 한 번 더. `ThreadPoolExecutor(max_workers=concurrency)`와 `as_completed`로 돌리고 공지마다 `log(f"{done}/{total} {public}: written ({in} in, {out} out)")` 또는 `failed: <이유>`를 남긴다. 예외나 Ctrl-C에서는 `shutdown(wait=True, cancel_futures=True)`로 대기 중인 것을 취소한다(`generate/sessions.py`와 같은 방식. 그 파일의 `_attempt`를 가져다 써도 되고, 가져다 쓰려면 공용 위치로 옮기지 말고 `from reinvent.generate.sessions import _attempt`로 쓴다). 기록의 `at`은 `now`(없으면 지금)의 UTC ISO 초 단위다.
  Run: `uv run pytest tests/test_generate_insights.py -q` → PASS.

- [ ] **Step 6: CLI.** `COMMANDS`에 `"generate-insights"`를 더한다. 인자는 `--limit`, `--concurrency`(기본 6), `--keys`, `--stop-after-failures`(기본 10). `raw/whatsnew/<연도>.json`이 없으면 `collect-whatsnew`를 먼저 돌리라는 오류로 끝난다. 결과는 기존 `report(result)`로 찍는다. `tests/test_cli.py`에 인자 전달과 원본이 없을 때의 오류를 검사하는 테스트를 더한다.

- [ ] **Step 7: 전체 확인과 커밋.** `uv run pytest -q` 통과.

```bash
git add src/reinvent/config.py src/reinvent/generate/insights.py src/reinvent/cli.py tests/test_config.py tests/test_generate_insights.py tests/test_cli.py tests/test_collect_whatsnew.py
git commit -m "feat: write a bilingual insight for every What's New announcement, widen the collection windows"
```

---

### Task 2: 공개 파일 구성 (Python)

**Files:**
- Modify: `src/reinvent/normalize/whatsnew.py`, `src/reinvent/cli.py`, `scripts/publish-data.sh`
- Test: `tests/test_normalize_whatsnew.py`, `tests/test_cli.py`

**Interfaces:**
- Consumes (과업 1): `insights.load_insights`, `insights.current`, `generate.whatsnew.load_generated`, `item_hash`, `public_id`.
- Produces (과업 3, 4, 5가 읽는 파일): 위 "데이터의 약속"의 공개 파일 네 종류. `publish_whatsnew(store, raw) -> dict`는 `{"items": n, "categories": n, "months": n, "insights": n}`을 돌려준다.

- [ ] **Step 1: 실패하는 테스트.** `tests/test_normalize_whatsnew.py`에 더한다. 원본 공지 네 개(두 달에 걸침, 하나는 분류 없음), 한국어 제목 기록 일부, 정리 기록 두 개(하나는 `inputHash`가 맞지 않음)로:
  - `whatsnew/<연도>.json`의 항목 순서와 칸이 지금과 같고 `insight`가 맞는 기록이 있는 항목에만 참이다.
  - `whatsnew/<연도>/index.json`: `total`, `range`, `updatedAt`(원본의 `fetchedAt`), `months`(최신순, 건수), `categories`(건수 내림차순), `latest`(최신순, 8개까지).
  - `whatsnew/<연도>/months/<YYYY-MM>.json`: 그 달의 항목만, 최신순(`postedAt` 내림차순).
  - `whatsnew/<연도>/items/<id>.json`: 칸이 약속과 같고, 맞는 기록이 있으면 `insight`에 `ko`와 `en`, 없으면 `null`.
  - 다시 쓸 때 원본에서 빠진 공지의 상세 파일과 빈 달의 월 파일이 지워진다.
  - 공개 id가 `^[a-z0-9-]{1,160}$`에 맞지 않는 공지가 있으면 `ReinventError`로 끝난다(파일 이름으로 쓰기 때문이다).
  Run: `uv run pytest tests/test_normalize_whatsnew.py -q` → FAIL.

- [ ] **Step 2: 구현.** `build_whatsnew(raw, generated=None, insights=None)`가 전체 목록(항목에 `insight`)을 만든다. 새 함수 `build_whatsnew_files(raw, generated, insights) -> dict[str, dict]`가 공개 키(`public/data/whatsnew/...`) → 내용의 사전을 돌려주고, `publish_whatsnew`가 그것을 쓰고 `store.list(f"public/data/whatsnew/{year}")`에서 사전에 없는 것을 지운다. 목록의 순서는 원본의 순서(이미 `postedAt` 내림차순)를 따른다. 상세 파일의 `summary`와 `title`은 목록 항목과 같은 값이다.

- [ ] **Step 3: CLI와 스크립트.** `build_whats_new`는 `what's new items: N in C categories, M months, I insights`를 찍는다. `scripts/publish-data.sh`의 꼭 있어야 하는 파일 목록에 `public/data/whatsnew/2026/index.json`, `public/data/whatsnew/2025/index.json`을 더한다. `bash -n scripts/publish-data.sh`.

- [ ] **Step 4: 전체 확인과 커밋.** `uv run pytest -q` 통과.

```bash
git add src/reinvent/normalize/whatsnew.py src/reinvent/cli.py scripts/publish-data.sh tests/test_normalize_whatsnew.py tests/test_cli.py
git commit -m "feat: publish What's New as an index, month files and one detail file per announcement"
```

---

### Task 3: 목록, 기간 필터, 홈 (웹)

**Files:**
- Modify: `web/lib/site.ts`, `web/lib/nav.ts`, `web/lib/types.ts`, `web/lib/news.ts`, `web/lib/data.ts`, `web/lib/pwa.ts`, `web/lib/format.ts`(필요하면), `web/lib/text/ko.ts`, `web/lib/text/en.ts`, `web/components/whatsnew/whats-new.tsx`, `web/components/home/home.tsx`, `web/components/home/topics-news.tsx`, `web/components/detail/rail.tsx`, `web/app/globals.css`
- Test: `web/lib/news.test.ts`, `web/components/whatsnew/whats-new.test.tsx`, 그 밖에 바뀐 것의 기존 테스트

**Interfaces:**
- Consumes: 과업 2의 공개 파일.
- Produces (과업 4, 5가 쓴다):
  - `site.ts`: `NEWS_ID = /^[a-z0-9-]{1,160}$/`, `newsIndexUrl(year)` → `/data/whatsnew/<year>/index.json`, `newsMonthUrl(year, month)` → `/data/whatsnew/<year>/months/<month>.json`, `newsItemUrl(year, id)` → `/data/whatsnew/<year>/items/<id>.json`. `whatsNewUrl`은 지운다(브라우저는 전체 목록을 받지 않는다).
  - `nav.ts`: `newsHref(lang, year, id)` → `/<lang>/<year>/whats-new/<id>`.
  - `types.ts`: `Insight`, `NewsItem`에 `insight?: boolean`, `NewsIndexFile`, `NewsMonthFile`, `NewsDetailFile`(위 약속과 같은 칸).
  - `news.ts`: `NewsQuery`에 `period: string`, `from: string`, `to: string`. `resolveSpan(query, months, today) -> { months: string[]; from: string; to: string }`. `filterNews`의 옵션에 `from`, `to`. `isFresh(date, today) -> boolean`.
  - `data.ts`: `useLoadAll<T>(urls: string[]) -> { state: Loaded<T[]>; retry: () => void }`.

기간의 규칙(`months`는 색인의 달 id, 최신순. `today`는 `YYYY-MM-DD`):

| 주소의 값 | 받는 달 | 날짜 범위 |
|---|---|---|
| `from`이나 `to`가 있음(형식 `YYYY-MM-DD`) | 그 범위와 겹치는 달 | 준 값 그대로(없는 쪽은 열림) |
| `period=all` | 모든 달 | 없음 |
| `period=7d` | `today`에서 6일 전의 달부터 | 6일 전부터 |
| `period=YYYY-MM`(색인에 있는 달) | 그 달 | 없음 |
| 그 밖(기본) | 가장 새 달부터 세 달 | 없음 |

`from`이나 `to`가 있으면 `period`는 무시하고 주소에도 쓰지 않는다. 형식이 틀린 값은 버린다. `from`이 `to`보다 뒤면 둘 다 버린다.

- [ ] **Step 1: `news.ts`의 실패하는 테스트.** `resolveSpan`의 위 다섯 줄과 경계(색인에 없는 달, 틀린 날짜, 뒤바뀐 범위, 달이 세 개보다 적은 색인), `parseNewsQuery`와 `toNewsSearch`의 왕복(기본값이면 빈 문자열), `filterNews`의 날짜 범위(끝 날짜 포함), `isFresh`(오늘과 어제는 참, 그 전은 거짓). Run: `npx vitest run lib/news.test.ts` → FAIL.

- [ ] **Step 2: `news.ts`, `site.ts`, `nav.ts`, `types.ts`, `data.ts` 구현.** `useLoadAll`은 기존 `load()`를 써서 모든 주소가 오면 `ready`(주소 순서의 배열), 하나라도 없으면 `missing`, 실패하면 `failed`다. 주소 목록이 바뀌면 곧바로 `loading`을 알린다(`useLoad`와 같은 규칙). 빈 목록은 `ready`와 빈 배열이다. Run → PASS.

- [ ] **Step 3: 목록 화면.** `WhatsNewView`는 색인을 받고, `resolveSpan`으로 정한 달의 파일을 `useLoadAll`로 받는다. 색인이 온 뒤 달 파일을 받는 동안에도 머리와 필터는 그린다.
  - 머리: `t.newsLead(longDate(index.range.from, lang), count(index.total))`와 표시 건수.
  - 기간 줄(`role="group"`, 이름 `t.periodLabel`): 칩 `최근 3개월`(기본), `최근 7일`(가장 새 달이 `today`의 달이거나 그 앞 달일 때만), 달마다 한 칩(`monthLabel(id, lang)`과 건수. 한국어 `12월`, 영어 `Dec`), `전체 기간`. 그 옆에 날짜 입력 두 개(`type="date"`, `min`과 `max`는 색인의 범위, 이름 `t.periodFrom`, `t.periodTo`). 날짜를 넣으면 `from`, `to`가 바뀌고 칩은 눌리지 않은 상태가 된다.
  - 분류 칩의 건수는 지금 받은 달의 항목으로 센다. 이름은 색인의 `categories`에서 읽는다.
  - 항목의 제목은 `<Link prefetch={false} href={newsHref(lang, year, item.id)}>`다. AWS로 가는 링크는 목록에 두지 않는다.
  - `isFresh(item.date, today)`인 항목에는 제목 앞에 `<span className="fresh">{t.fresh}</span>`을 둔다(한국어 `신규`, 영어 `New`).
  - 결과가 없고 기간이 `전체 기간`이 아니면 빈 상태 안에 `t.periodWiden` 버튼을 둔다(누르면 `period=all`, `from`과 `to`를 비움).
  - 더 보기의 키에 `period`, `from`, `to`를 넣는다.
  - `today`는 `new Date().toISOString().slice(0, 10)`이고 테스트에서 넣을 수 있게 `NewsBody`의 선택 인자로 둔다.
  기존 테스트를 새 구조에 맞게 고치고 위 항목마다 테스트를 둔다(서버 렌더링 문자열 검사는 기존 테스트의 방식을 따른다).

- [ ] **Step 4: 홈, 세션 상세, 미리 받기.** `home.tsx`는 `useLoad<NewsIndexFile>(newsIndexUrl(year))`를 쓰고 `TopicsNews`는 `index.latest`의 앞 6개를 `newsHref`로 잇는다. `t.newsSub`는 `(from: string, n: string)`으로 바꿔 `"<날짜>부터 N건"`으로 쓴다(영어 `N announcements since <date>`). `rail.tsx`의 `RelatedNews`는 `session.whatsNew`의 id마다 `newsItemUrl`을 `useLoadAll`로 받아 제목을 `newsHref`로 잇는다(목록이 비면 아무것도 받지 않는다). `pwa.ts`의 미리 받는 목록에서 `whatsNewUrl(year)`를 `newsIndexUrl(year)`로 바꾼다. `web/public/sw.js`가 `/data/whatsnew/<year>.json`을 이름으로 다루는 곳이 있으면 색인 주소로 바꾸고 `VERSION`을 올린다.

- [ ] **Step 5: 확인과 커밋.** `npx vitest run`, `npx tsc --noEmit`, `npm run build` 통과.

```bash
git add web/lib web/components web/app/globals.css web/public/sw.js
git commit -m "feat: filter What's New by period and load it month by month, link titles to the site's own page"
```

---

### Task 4: 상세 화면 (웹)

**Files:**
- Create: `web/app/[lang]/[year]/whats-new/[id]/page.tsx`, `web/components/whatsnew/news-detail.tsx`, `web/components/whatsnew/news-detail.test.tsx`
- Modify: `web/lib/text/ko.ts`, `web/lib/text/en.ts`, `web/app/globals.css`

**Interfaces:**
- Consumes (과업 3): `NEWS_ID`, `newsItemUrl`, `newsHref`, `NewsDetailFile`, `Insight`, `useLoad`, `DataState`, `sectionHref`, `outsideHref`, `AWS_HOSTS`, `longDate`.
- Produces: 주소 `/<lang>/<year>/whats-new/<id>`.

화면의 순서(위에서 아래로):

1. 목록으로 돌아가는 링크(`t.newsBack`, `sectionHref(lang, year, "whats-new")`).
2. 분류 칩과 발표일(`t.newsDate`: 한국어 `발표일`, 영어 `Announced`. `<time dateTime>`과 `longDate`).
3. `<h1>`: 정리의 `headline`. 그 아래 `benefit`을 한 줄로. 한국어 화면에서는 그 아래에 원문 제목을 `lang="en"`으로 작게 둔다.
4. `lead`의 문단.
5. `t.newsFeatures`(한국어 `주요 특징`, 영어 `Key features`) 아래에 묶음마다 `<h3>`와 `<ul>`.
6. 정의 목록: `t.newsRegions`(`지원 리전`, `Regions`), `t.newsPricing`(`가격`, `Pricing`).
7. `t.newsOneLine`(`한 줄 요약`, `In one line`): `oneLine`을 인용 부호 없이 강조 상자로.
8. `t.newsTakeaway`(`핵심`, `Why it matters`): `takeaway`의 문단.
9. 원문: `t.newsOriginal`(`AWS 원문 보기`, `Read the original on AWS`) 링크(`target="_blank"`, `rel="noopener noreferrer"`)와 그 아래 주소 글자. `outsideHref(url, AWS_HOSTS)`가 `null`이면 링크 없이 둔다.
10. `t.newsNote`(`AI가 공지 원문을 바탕으로 정리했습니다. 정확한 내용은 원문을 확인하세요.` / `Written by AI from the original announcement. Check the original for exact details.`).

`insight`가 `null`이면 3번의 제목은 `title[lang]`, 4~8번 대신 `summary[lang]`과 `t.newsNoInsight`(`정리가 아직 준비되지 않았습니다.` / `The write-up is not ready yet.`)를 보이고 9번은 그대로 둔다.

- [ ] **Step 1: 실패하는 테스트.** `news-detail.test.tsx`: 정리가 있는 파일로 두 언어의 순서(머리, 특징 묶음 수, 리전, 가격, 한 줄 요약, 핵심, 원문 링크의 `href`와 `rel`)를 검사한다. 정리가 `null`인 파일, AWS가 아닌 `url`(링크 없음), 글 속의 `<script>`가 글자로만 나오는지를 검사한다. Run → FAIL.

- [ ] **Step 2: 구현.** `page.tsx`는 `isLang`, `toYear`, `NEWS_ID.test(id)`가 아니면 `notFound()`. `NewsDetail({ lang, year, id })`는 `"use client"`, `useLoad<NewsDetailFile>(newsItemUrl(year, id))`와 `DataState`를 쓴다(없는 공지는 `DataState`의 "없음" 안내). 글은 모두 React 글자로 그린다(마크다운과 `dangerouslySetInnerHTML`을 쓰지 않는다). 세션 상세 화면이 문서 제목을 바꾸는 방식이 있으면 같은 방식으로 `headline`을 문서 제목에 넣는다. 스타일은 `globals.css`의 기존 변수와 `panel`, `chips`, `mono`를 쓰고 새 규칙은 `.ndetail` 아래에 둔다. 휴대폰 폭(390px)에서 넘치지 않게 한다.

- [ ] **Step 3: 확인과 커밋.** `npx vitest run`, `npx tsc --noEmit`, `npm run build` 통과.

```bash
git add "web/app/[lang]/[year]/whats-new/[id]/page.tsx" web/components/whatsnew/news-detail.tsx web/components/whatsnew/news-detail.test.tsx web/lib/text/ko.ts web/lib/text/en.ts web/app/globals.css
git commit -m "feat: show the stored write-up of an announcement with the original link at the end"
```

---

### Task 5: 챗봇의 링크, 배포 확인, 절차 문서

**Files:**
- Modify: `web/lib/chat/tools.ts`, `web/lib/chat/agent.ts`, 그 테스트, `scripts/verify-site.sh`, `docs/runbooks/deploy.md`

**Interfaces:**
- Consumes: `newsHref`(과업 3), 공개 파일(과업 2).

- [ ] **Step 1: 챗봇.** `search_whats_new`의 결과 항목에 `page`(`newsHref(lang, year, id)`)를 더하고 `url`은 그대로 둔다. 도구 설명과 시스템 프롬프트에 한 줄을 더한다: 공지를 말할 때는 제목을 `page`로 잇고, 방문자가 원문을 청할 때만 `url`을 쓴다. 테스트: 결과에 `page`가 있고 그 값이 `/<lang>/<year>/whats-new/<id>`이며, 프롬프트에 그 줄이 있다. 실패하는 테스트를 먼저 쓴다.

- [ ] **Step 2: `scripts/verify-site.sh`.** 두 연도의 `/data/whatsnew/<연도>/index.json`이 200이고 `months`가 비어 있지 않은지, 색인의 첫 달 파일이 200인지, `latest`의 첫 항목의 상세 파일이 200이고 `id`가 같은지, 그 공지의 화면 `/ko/<연도>/whats-new/<id>`가 200인지 검사한다. 기존 검사의 방식(함수, 출력 형식)을 따른다. `bash -n scripts/verify-site.sh`.

- [ ] **Step 3: `docs/runbooks/deploy.md`.** 명령 표에 `generate-insights`를 더하고, What's New를 갱신하는 순서를 적는다: `collect-whatsnew`, `generate-whatsnew`, `generate-insights`, `build-whatsnew`, `scripts/publish-data.sh`. 기간(2025는 전 기간, 2026은 10월 1일부터 12월 31일)과 공개 파일 구성, 정리 한 건의 비용(약 0.022달러)을 적는다.

- [ ] **Step 4: 확인과 커밋.** `npx vitest run`, `npx tsc --noEmit`, `npm run build`, `bash -n scripts/verify-site.sh` 통과.

```bash
git add web/lib/chat scripts/verify-site.sh docs/runbooks/deploy.md
git commit -m "feat: link announcements in answers to the site's page, check the new What's New files after a deploy"
```

---

## 구현 뒤에 controller가 하는 일

1. `collect-whatsnew`를 두 연도에 돌리고, 시범으로 공지 10건(짧은 리전 확장, 일반 공지, 큰 출시를 섞어)의 정리를 만든다. 결과를 읽고 프롬프트를 고칠지 정한다.
2. 로컬 미리보기에서 목록, 기간 필터, 상세 화면을 헤드리스 브라우저로 점검한다(데스크톱과 휴대폰, 두 언어, 두 테마).
3. 사용자에게 시범 결과를 보이고 전체 생성(약 70달러)과 배포의 승인을 받는다.

## 실행 중 바뀐 것

- 시범 10건에서 검사의 오탐이 나왔다. 원문의 "two billion"을 한국어로 "20억"이라고 쓰면 20은 원문에 없는 수다. 한국어의 억과 조 뒤의 수는 비교하지 않고, 만은 뒤에 단위 명사가 올 때만 단위로 본다("17만 지원합니다"의 만은 조사다). 영어 쪽 검사는 그대로다.
- 한 묶음의 항목은 5개까지 받는다(프롬프트는 2~4개를 청한다). 5개 때문에 다시 호출하는 비용이 아깝다.
- 한국어 제목과 한 구절은 제품 이름만으로 이루어질 수 있어 한글 검사를 문장 칸(설명, 한 줄 요약, 핵심)에만 둔다.
- 프롬프트에 "Region은 리전으로 쓴다"를 더하고 판 번호를 `insight-2`로 올렸다.
- 2025년을 전 기간으로 넓히자 분류 태그 여섯 개가 새로 나와 한국어 이름을 더했다. 고른 기간에 공지가 없는 분류 칩은 보이지 않게 했다.
- 쓸 수 없는 id의 공지는 빌드를 멈추지 않고 건너뛴다(생성도 하지 않는다). 지금 자료에는 그런 id가 없다.
- `scripts/publish-data.sh`는 버킷의 What's New보다 공지 수나 정리 수가 10% 넘게 줄면 멈춘다(`ALLOW_SHRINK=1`로 넘어간다). 올리기는 두 번으로 나눠 상세 파일을 먼저, 목록을 나중에 올린다. AWS CLI의 제외 패턴에서 `*`가 `/`도 넘으므로 연도 숫자를 적은 패턴을 쓴다.
- 서비스 워커를 `v2`로 올렸다. 미리 받으라고 받은 주소만 지키고 나머지 자료 파일은 400개를 넘으면 오래된 것부터 지운다. 색인이 온 뒤 최신 세 달의 월 파일도 미리 받는다. 워커가 새 판으로 바뀐 탭에서는 미리 받기를 한 번 더 청한다.
- `generate-whatsnew`는 작업 파일을 공지마다 다시 쓰지 않고 15건마다 쓴다.
- 연속 실패로 멈춘 생성은 종료 코드가 오류다.

## 확인 결과 (로컬 미리보기, 실제 Sonnet 5.5)

- 테스트: Python 446개, 웹 362개, 타입 검사, 빌드 통과.
- 시범 10건(짧은 리전 확장부터 556단어의 큰 출시까지): 새 판 번호로 10건 모두 쓰였다. 한 건에 약 0.022~0.025달러다(다시 호출한 것 포함).
- 화면 점검 20개 통과: 2025 목록이 색인과 세 달 파일만 받는다. 달 칩과 날짜 범위가 주소에 들어가고 걸러진다. 제목이 사이트 안 상세 화면으로 간다. 상세 화면이 두 언어에서 순서대로 그려지고 원문 링크가 맨 끝에 있다. 정리가 없는 공지와 없는 id도 깨지지 않는다. 홈이 색인만 받는다. 휴대폰 폭에서 넘치지 않는다.
- 오프라인 점검 14개 통과: 새 서비스 워커에서 What's New 목록이 오프라인으로 열린다.
- "전체 기간에서 찾기"를 누르면 초점이 눌린 "전체 기간" 칩으로 간다.

## 검토에서 뒤로 넘긴 것

- 서비스 워커와 `scripts/verify-site.sh`에는 저장소 안의 자동 테스트가 없다. 헤드리스 점검 스크립트로 확인했다.
- 만 뒤의 단위 명사는 앞머리로 맞춘다("17만 개발자만"도 단위로 본다). 영어 쪽 검사가 같은 내용을 한 번 더 본다.
- 목록 항목의 `insight` 칸은 아직 화면이 읽지 않는다.
- 색인의 달 칩은 화면 낭독기에 "11월 100"처럼 읽힌다(분류 칩과 같은 관례다).
- What's New와 세션의 매핑은 이 계획에 없다.
- 전체 생성(약 77달러)과 배포는 사용자의 승인을 받은 뒤에 한다. 배포 순서는 자료를 먼저 올리고 웹 이미지를 바로 이어서 올리는 것이다. `scripts/verify-site.sh`의 새 검사(첫 공지의 상세 파일에 정리가 있는지)는 전체 생성 뒤에 통과한다.


## 전체 생성 결과 (2026-11-19)

사용자의 승인을 받아 2026-11-19 02:11Z부터 03:41Z까지 돌렸다. 배포는 하지 않았다.

- 한국어 제목과 요약: 2026년 261건, 2025년 1,840건을 새로 썼고 실패는 없다. 두 해 모두 모든 공지에 한국어 제목과 요약이 있다(2,306건, 450건).
- 정리: 2,756건 모두 쓰였다(2025년 2,306건, 2026년 450건). 첫 실행에서는 2,717건이 쓰이고 39건이 검사에서 떨어졌다. 떨어진 답을 다시 검사해 보니 34건은 검사의 결함이었고, 검사를 고친 뒤 39건이 모두 쓰였다.
- 사용량은 입력 9,473,338토큰, 출력 4,792,539토큰이고 Anthropic 공개 단가(입력 2달러, 출력 10달러, 100만 토큰 기준)로 약 67달러다. 제목과 요약이 약 7달러, 정리가 약 60달러(한 건에 약 0.022달러)다.
- 공개 파일: 2025년은 색인, 달 파일 12개, 공지 파일 2,306개로 19MB이고 가장 큰 달 파일은 11월(440KB)이다. 2026년은 달 파일 2개, 공지 파일 450개로 4MB다. 챗봇이 읽는 목록 파일은 2025년 2.5MB, 2026년 0.5MB다.

고친 검사(`src/reinvent/generate/insights.py`, 프롬프트는 그대로라 판 번호를 올리지 않았다):

- 링크 검사가 `http`라는 글자를 찾아서 "HTTP 라우팅", "HTTPS", "HTTPRoute"를 거부했다. 주소 모양(`http://`, `https://`, `www.`)만 거부한다.
- 한국어 headline의 한도를 90자에서 영어와 같은 140자로 넓혔다. 제품 이름을 영어로 두기 때문에 한국어 headline도 영어만큼 길어진다.
- 리전 줄의 한도를 400자에서 900자로 넓혔다. 리전 29곳을 이름으로 적으면 700자 안팎이다. 한도가 좁으면 모델이 개수로 줄여 쓰는데, 그 개수는 본문에 없는 수치라 거부된다(실제로 틀린 개수가 나왔다).
- 본문이 말로 쓴 수("eleven", "thirty", "twenty-five"), 달 이름(October, November, December)과 "decade", 소수의 정수 부분("17.4"의 17)을 본문의 수로 인정한다.
- 본문에 없는 날짜나 모델이 센 리전 개수는 계속 거부한다.

전체 자료로 다시 한 확인(로컬 미리보기):

- What's New 화면 점검 20개, 오프라인 점검 14개, 지도 점검과 동선 점검이 모두 통과했다. 정리가 없는 공지가 더는 없어서, 그 화면은 점검 스크립트가 정리를 뺀 응답을 끼워 넣어 확인한다.
- 2025년의 기본 기간(최근 3개월)은 803건을 보여 준다.
- 챗봇은 2025년과 2026년의 공지 질문에 사이트 안 상세 화면 링크로 답했다. 한국어 "발표"는 세션으로 받아들이므로 공지를 찾을 때는 "What's New"나 "공지"라고 묻는 편이 정확하다.

## 배포 결과 (2026-11-19)

사용자가 "승인"이라고 답한 뒤 배포했다. `main`(74ab33e)의 웹과 전체 What's New 자료가 공개 사이트에 실렸다. 같은 이미지에 행사장 지도와 동선, 바닥글의 갱신 시각, 서비스 워커 `v2`가 함께 들어 있다.

- 순서: 웹 이미지를 먼저 빌드해 올려 두고(태그 `20261119-042818`), 자료를 공개한 뒤(04:28Z, 28초), 바로 이어서 매니페스트를 적용했다(04:29Z에 롤아웃 완료). 자료와 웹 사이의 간격은 1분 안쪽이다.
- 자료: 올리기 전에 `aws s3 sync --dryrun`으로 본 차이는 올림 2,774개, 지움 0개였고 모두 `public/data/whatsnew/` 아래다. 세션 자료는 바뀌지 않았다. 공개 파일은 6,811개다.
- 웹: 매니페스트 차이는 이미지 태그 하나다. 되돌릴 때는 이전 태그 `20261119-021225`를 쓴다.
- `scripts/verify-site.sh`: 98개 통과.
- 공개 주소에서 한 점검: What's New 화면 20개, 오프라인 14개, 지도 오프라인 3개, 지도 5개, 동선 6개, 대화 창 20개가 모두 통과했다. 실제 질문 두 개(2026년 11월의 Amazon Bedrock 공지, Venetian에서 MGM Grand까지의 이동)에 사이트 안 링크로 답했다. 새 Pod 두 개의 로그에 오류가 없다.
- 오프라인 점검 스크립트는 로컬 주소만 받게 되어 있어 공개 주소에서는 돌지 않았다. 주소는 그대로 두고 Chromium의 `--host-resolver-rules`로 그 호스트 이름만 중계기로 보내도록 고쳐서 HTTPS 주소에서도 연결을 끊어 볼 수 있게 했다.
- 자동 갱신 작업은 아직 켜지 않았다. 그래서 `/data/status.json`이 없고 바닥글에 갱신 시각이 나오지 않는다(화면마다 콘솔에 403 한 줄).

## 빠져 있던 공지 (2026-11-19)

사용자가 What's New를 오늘 기준으로 다시 가져와 달라고 했다. 갱신 작업을 다시 돌리니 새 공지는 0건이었지만, 원본 목록을 직접 조회해 사이트와 비교하니 사이트가 438건 적었다.

- 원인: 수집기가 `tags.id=whats-new-v2#year#<연도>`로 걸러 받았다. 새 게시 경로로 올라온 공지에는 `whats-new-v2` 태그가 없다(연도도 분류도 없고 `GLOBAL#…` 태그만 있다). 원본은 2025년 2,694건, 2026년 10월 이후 501건이고 사이트는 2,306건과 451건이었다. 2025년에서 빠진 388건 가운데 314건이 7월과 8월이다.
- 수집기(`src/reinvent/collectors/whatsnew.py`): 걸러 받지 않고 전체 목록을 새 것부터 받아 태평양 시각 날짜로 자른다. 원본은 결과 10,000건까지만 답하고 2025년 1월까지는 54쪽이다.
- 원본은 같은 분에 올라온 공지의 순서가 요청마다 달라서, 54쪽을 한 번 걷는 동안 공지 하나를 건너뛰고 다른 하나를 두 번 보았다. 쪽 크기 100과 73으로 두 번 걷고 합친다. 창의 시작 날짜에 닿기 전에 빈 쪽이 나오면 오류로 본다.
- 새 경로 공지의 제품은 `GLOBAL#aws-aws-products-and-services` 태그 id의 끝 낱말로 받는다. 분류는 비워 두고, 공개 파일은 제목 단계가 고른 분류를 쓴다.
- 대문자가 섞인 id가 2025년에 15건 있다(`launch-e4he9rY1WJhUQPJNQ2KCHj` 같은 것). 사이트의 id를 소문자로 만들어 싣는다. 소문자로 같아지는 둘째 공지는 뺀다.
- 2025년: 다시 수집해 2,694건, 늘어난 388건의 제목과 요약, 정리를 생성했다(13분, 입력 약 129만, 출력 약 64만 토큰, 약 9달러). 공개 파일은 12개월 2,694건이고 7월이 48건에서 261건, 8월이 106건에서 207건이 됐다. 이 문서를 쓰는 시점에는 공개하지 않았다.
- 2026년: 고친 수집기가 든 작업 이미지를 클러스터에 적용해야 반영된다. 사용자의 승인을 기다린다. 그 전에 이 환경에서 2026년 What's New를 올리면 안 된다. 옛 이미지의 작업이 다음 실행에서 451건짜리 목록을 다시 올리는데, 451은 501의 90%를 넘어 줄어듦 방지 장치를 통과한다.

## 상세 화면의 넓은 배치 (2026-11-19)

사용자가 What's New 공지를 눌렀을 때의 화면도 기존 화면처럼 넓게 해 달라고 했다. 760px 한 칸이던 화면을 세션 상세 화면과 같은 뼈대로 바꿨다.

- 머리 영역은 세션 화면의 `dhead`를 그대로 쓴다(분류와 발표일, 제목, 효과 한 줄, 한국어 화면의 영어 원제).
- 그 아래는 본문 800px과 오른쪽 칸 320px이다. 본문의 순서는 그대로이고 원문 링크는 본문 맨 끝에 있다.
- 오른쪽 칸에는 "공지 정보"(발표일, 분류)와 "최근 공지"(지금 보는 공지를 뺀 최신 6건)를 둔다. 분류 이름 때문에 이미 받는 색인 파일의 `latest`를 쓰므로 요청이 늘지 않는다.
- 격자와 오른쪽 칸은 `ngrid`, `nmain`, `nrail`이라는 이름을 따로 쓴다. 세션 화면의 `dgrid`와 `rail`에는 좁은 화면에서 영상과 장 목록을 먼저 올리는 순서 규칙이 있어서 글 화면에 맞지 않는다. 980px 아래에서는 오른쪽 칸이 글 아래로 내려간다.
- 확인(로컬 미리보기, 전체 자료): 웹 테스트 505개, 화면 점검 20개 통과. 폭 1440, 1280, 1024, 980, 900, 390, 360에서 넘침과 콘솔 오류가 없다. 리전이 29곳인 공지와 정리가 없는 공지도 그려진다.
- 1440px 폭에서 오른쪽 아래의 AI Chatbot 버튼이 오른쪽 칸의 끝 34px와 겹친다. 세션 화면의 오른쪽 칸도 같은 위치라 같은 상태다.
- 이 문서를 쓰는 시점에는 배포하지 않았다.

## 배포 결과: 빠져 있던 공지와 넓은 배치 (2026-11-19 07:00Z~07:08Z)

사용자가 "배포"라고 답한 뒤 작업 이미지, 자료, 웹 순서로 올렸다.

- 갱신 작업 이미지: `main`에서 다시 빌드한 태그 `20261119-065946`을 CronJob에 적용했다(차이는 이미지 태그 하나, 이전 태그 `20261119-045715`). 한 번 돌린 실행(`refresh-manual-20261119070015`, 4분 반)이 2026년 10월 이후 공지 501건을 수집해 새 50건의 제목과 정리를 썼다(실패 없음, 약 1.3달러). 상태 파일은 What's New 501건, 정리 501건이다.
- 2025년 자료: `scripts/pull-data.sh --cluster`로 작업이 쓴 2026 파일만 받은 뒤 `scripts/publish-data.sh`로 올렸다. 올리기 전 `--dryrun`의 차이는 올림 2,708개, 지움 0개였고 모두 `public/data/whatsnew/2025` 아래다. 공개된 2025년 What's New는 2,694건이다.
- 받기 스크립트: 옵션 없는 `pull-data.sh`는 `raw/`와 `work/` 전체를 받아서, 이 환경에서 새로 만들고 아직 올리지 않은 2025 파일을 버킷의 옛 파일로 덮어쓴다. 올리기 전에 받으라는 규칙과 부딪치므로 작업이 쓰는 2026 경로와 상태 파일만 받는 `--cluster`를 더했고, 받은 뒤 2025 파일의 해시가 그대로인 것을 확인했다.
- 웹 이미지: `main`(decbb98)에서 빌드한 태그 `20261119-070612`. 차이는 이미지 태그 하나이고 되돌릴 때는 `20261119-042818`을 쓴다.
- 공개 주소에서 한 확인: `scripts/verify-site.sh` 통과. What's New 화면 20개, 오프라인 14개, 지도 오프라인 3개, 지도 5개, 동선 6개, 대화 창 20개 통과. 상세 화면은 1440px에서 본문 800px과 오른쪽 칸 320px, 980px과 390px에서 한 칸이고 넘침과 콘솔 오류가 없다. 빠져 있던 "AWS announces ExtendDB 1.0"이 상세 화면으로 열리고 챗봇이 그 공지를 사이트 안 링크로 찾아 준다. 새 Pod 두 개의 로그에 오류가 없다.
