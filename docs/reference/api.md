# API / API 구성 상세

<a href="#english"><img src="https://img.shields.io/badge/lang-English-blue.svg" alt="English"></a>
<a href="#korean"><img src="https://img.shields.io/badge/lang-한국어-red.svg" alt="한국어"></a>

<a id="english"></a>

## English

### 1. Overview
The web application has one API route that does work, `POST /api/chat`, and one health route, `/healthz`. Everything else a screen needs is a static JSON file under `/data/`, served from the bucket by CloudFront, so the read interface of the site is a set of files with a fixed shape and not a service. The requests, the responses and the fields of every file are listed in [docs/api-reference.md](../api-reference.md); this file points at the code.

### 2. Components
| Component | Path | Purpose |
|---|---|---|
| Chat route | `web/app/api/chat/route.ts` | Reads the body up to a byte limit whatever `Content-Length` says, calls the service and returns either a JSON error or a stream of server-sent events |
| Chat service | `web/lib/chat/service.ts` | The order of a question: validation, the count of the visitor's window, the cache, the budget of the day, then the agent loop. It records the spend and writes the events |
| Validation | `web/lib/chat/validate.ts` | The shape and the limits of a request, and the visitor's address taken from the second entry from the end of `X-Forwarded-For` |
| Event types | `web/lib/chat/types.ts` | `ChatRequest`, the five kinds of `ChatEvent` and the three error codes |
| Browser client | `web/lib/chat/client.ts` | Fits a request to the server's limits before it is sent, reads the event stream and names the failures the window shows |
| Health route | `web/app/healthz/route.ts` | Answers `ok` for the load balancer and the kubelet probes |
| Static data files | `web/lib/site.ts` | The functions that build the address of each public file, so the paths are written in one place |
| Site check | `scripts/verify-site.sh` | Calls the routes of the deployed site and checks status codes, content types and headers |

### 3. Key Decisions
- The body is limited twice: the route stops reading after 7,000 bytes even when the header claims less, and the service rejects a body over the limit. The browser client cuts a conversation to the same limits first, so a long conversation loses its oldest messages and is not refused.
- Errors that happen before the answer starts are HTTP statuses with a code (`invalid` 400, `rate` 429, `budget` 503). An error after the stream has started is an event, because the status has already been sent.
- The stream carries `status` (a tool is running), `text`, `reset` (the text so far was a step before a tool call and is cleared), `done` and `error`. The answer is sent as it is written, and CloudFront does not compress `/api/*` so that it is not buffered on the way.
- A store failure does not stop an answer. The count, the cache and the spend are written leniently, and the spend of the day is also kept in the process so that the budget still holds when the table cannot be read.
- The visitor's address is read from the entry CloudFront appended, because every entry before it can be forged by the caller. An IPv6 address counts as its /64 prefix.
- The static files are the contract between the pipeline and the screens. The publisher in Python and the types in `web/lib/types.ts` describe the same shapes, and a missing file is answered by the bucket with 403, which the loader treats as not found.

### 4. Code Pointers
- `web/lib/chat/service.ts`: `handleChat` and `limitsFromEnv`
- `web/lib/chat/validate.ts`: `parseChatRequest` and `clientIp`
- `web/lib/chat/client.ts`: `fitRequest`, `readEvents` and `streamChat`
- `web/lib/data.ts`: `load`, which turns a 403 or a 404 into `NotFoundError`
- `src/reinvent/normalize/publish.py`: the fields of the index and of a session file

### 5. Cross-references
- Related modules: `web/CLAUDE.md`
- Related documents: `docs/api-reference.md`, `docs/superpowers/specs/2026-11-18-my-reinvent-design.md` (sections 4 and 9), `docs/superpowers/plans/2026-11-18-chatbot.md`
- Related ADRs: none yet
- Related runbooks: `docs/runbooks/deploy.md` (the sections on the limits and the cost of the assistant)

<a id="korean"></a>

## 한국어

### 1. 개요
웹 애플리케이션에서 일을 하는 API 경로는 `POST /api/chat` 하나이고 상태 확인 경로 `/healthz`가 하나 있습니다. 화면에 필요한 나머지는 `/data/` 아래의 정적 JSON 파일이며 CloudFront가 버킷에서 내보냅니다. 사이트의 읽기 인터페이스는 서비스가 아닌, 모양이 정해진 파일 묶음입니다. 요청, 응답, 파일별 필드는 [docs/api-reference.md](../api-reference.md)에 적었고 이 파일은 코드를 가리킵니다.

### 2. 구성요소
| 구성요소 | 경로 | 목적 |
|---|---|---|
| 대화 경로 | `web/app/api/chat/route.ts` | `Content-Length` 값과 상관없이 바이트 한도까지만 본문을 읽고 서비스를 불러 JSON 오류나 server-sent events 스트림을 돌려줍니다 |
| 대화 서비스 | `web/lib/chat/service.ts` | 질문 하나의 순서입니다. 검사, 방문자 시간 창의 요청 수, 캐시, 하루 예산을 지나 agent 루프로 갑니다. 사용액을 기록하고 이벤트를 씁니다 |
| 검사 | `web/lib/chat/validate.ts` | 요청의 모양과 한도를 보고 `X-Forwarded-For`의 끝에서 두 번째 항목에서 방문자 주소를 읽습니다 |
| 이벤트 타입 | `web/lib/chat/types.ts` | `ChatRequest`, `ChatEvent` 다섯 종류, 오류 코드 셋입니다 |
| 브라우저 클라이언트 | `web/lib/chat/client.ts` | 요청을 보내기 전에 서버 한도에 맞추고 이벤트 스트림을 읽고 창에 보일 실패의 이름을 정합니다 |
| 상태 확인 경로 | `web/app/healthz/route.ts` | 로드 밸런서와 kubelet 프로브에 `ok`로 답합니다 |
| 정적 데이터 파일 | `web/lib/site.ts` | 공개 파일의 주소를 만드는 함수들입니다. 경로를 한곳에만 적습니다 |
| 사이트 점검 | `scripts/verify-site.sh` | 배포된 사이트의 경로를 불러 상태 코드, 콘텐츠 형식, 헤더를 확인합니다 |

### 3. 주요 결정
- 본문 크기는 두 번 제한합니다. 경로는 헤더가 더 작다고 해도 7,000바이트를 넘으면 읽기를 멈추고 서비스는 한도를 넘는 본문을 거절합니다. 브라우저 클라이언트가 먼저 같은 한도로 대화를 줄이므로 긴 대화는 거절당하지 않고 오래된 메시지부터 빠집니다.
- 답이 시작되기 전의 오류는 코드를 담은 HTTP 상태(`invalid` 400, `rate` 429, `budget` 503)입니다. 스트림이 시작된 뒤의 오류는 이벤트로 보냅니다. 상태 코드가 이미 나갔기 때문입니다.
- 스트림에는 `status`(도구 실행 중), `text`, `reset`(지금까지의 글이 도구 호출 전 단계였으므로 지움), `done`, `error`가 흐릅니다. 답은 쓰는 대로 보내고 중간에 쌓이지 않도록 CloudFront가 `/api/*`를 압축하지 않습니다.
- 저장소 실패가 답을 막지 않습니다. 요청 수, 캐시, 사용액은 실패를 허용하며 쓰고 하루 사용액은 프로세스 안에도 두어 테이블을 읽지 못할 때도 예산이 지켜집니다.
- 방문자 주소는 CloudFront가 덧붙인 항목에서 읽습니다. 그 앞의 항목은 호출자가 꾸밀 수 있기 때문입니다. IPv6 주소는 /64 접두어로 셉니다.
- 정적 파일이 파이프라인과 화면 사이의 계약입니다. Python의 게시 코드와 `web/lib/types.ts`의 타입이 같은 모양을 적고 없는 파일에 버킷이 답하는 403을 로더는 없음으로 다룹니다.

### 4. 코드 포인터
- `web/lib/chat/service.ts`: `handleChat`과 `limitsFromEnv`
- `web/lib/chat/validate.ts`: `parseChatRequest`와 `clientIp`
- `web/lib/chat/client.ts`: `fitRequest`, `readEvents`, `streamChat`
- `web/lib/data.ts`: 403과 404를 `NotFoundError`로 바꾸는 `load`
- `src/reinvent/normalize/publish.py`: 목록 파일과 세션 파일의 필드

### 5. 상호 참조
- 관련 모듈: `web/CLAUDE.md`
- 관련 문서: `docs/api-reference.md`, `docs/superpowers/specs/2026-11-18-my-reinvent-design.md`(4장과 9장), `docs/superpowers/plans/2026-11-18-chatbot.md`
- 관련 ADR: 아직 없음
- 관련 런북: `docs/runbooks/deploy.md`(AI 도우미의 한도와 비용)
