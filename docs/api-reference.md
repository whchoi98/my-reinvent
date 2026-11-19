# API 참조

이 사이트가 밖으로 내놓는 인터페이스 셋을 적습니다. 웹 애플리케이션(`web/`)의 HTTP 경로, 화면과 AI 도우미가 읽는 공개 JSON 파일, 그 파일을 만드는 `reinvent` 명령입니다. 기준은 코드입니다. 경로는 `web/app/`에, 대화의 요청과 이벤트는 `web/lib/chat/`에, 파일의 모양은 `src/reinvent/normalize/`와 `web/lib/types.ts`에 있습니다.

## 기본 주소

기본 주소는 배포된 주소(스택 `edge`의 출력 `site_domain`)입니다. 저장소에는 적지 않으며 `terraform -chdir=infra/terraform/edge output -raw site_domain`으로 읽습니다. 아래 예시는 `<site-domain>`으로 적습니다. 로컬에서는 `scripts/preview-web.sh`가 여는 `http://127.0.0.1:3210`을 씁니다. 이 미리보기는 `/data/*`와 `/img/*`를 로컬 미러에서 답하고 배포와 같은 응답 헤더를 붙입니다.

## 경로 한눈에

| 경로 | 메서드 | 답하는 곳 | 내용 |
|---|---|---|---|
| `/` | GET | 웹 Pod | `/ko`로 가는 307 리디렉션 |
| `/<lang>` | GET | 웹 Pod | 홈. `<lang>`은 `ko`나 `en`이고 다른 값은 404 |
| `/<lang>/<year>` | GET | 웹 Pod | 연도별 홈. `<year>`는 2026이나 2025이고 다른 값은 404 |
| `/<lang>/<year>/sessions` | GET | 웹 Pod | 세션 목록 |
| `/<lang>/<year>/sessions/<key>` | GET | 웹 Pod | 세션 하나. 다른 연도의 키는 404 |
| `/<lang>/<year>/agenda` | GET | 웹 Pod | 내 일정 |
| `/<lang>/<year>/map` | GET | 웹 Pod | 행사장 지도와 하루 동선. 지도는 2026년에만 있고 2025년 주소는 2026년 지도를 가리키는 안내를 보여 줍니다 |
| `/<lang>/<year>/whats-new` | GET | 웹 Pod | What's New 목록 |
| `/<lang>/<year>/whats-new/<id>` | GET | 웹 Pod | 공지 하나의 정리 |
| `/api/chat` | POST | 웹 Pod | AI 도우미. 아래에 적습니다 |
| `/healthz` | GET | 웹 Pod | 상태 확인 |
| `/manifest.webmanifest`, `/sw.js`, `/offline.html`, `/icons/*` | GET | 웹 Pod | 설치와 오프라인에 쓰는 파일 |
| `/_next/static/*` | GET | 웹 Pod | 빌드 자산. CloudFront가 캐시합니다 |
| `/data/*` | GET | 버킷 | 공개 JSON 파일. 아래에 적습니다 |
| `/img/*` | GET | 버킷 | 세션 영상의 썸네일 |

모든 응답에는 CloudFront가 보안 헤더(전송 보안, 형식 추측 금지, 프레임 금지, referrer 정책, 콘텐츠 보안 정책)를 붙입니다. HTTP 요청은 HTTPS로 넘깁니다.

## POST /api/chat

AI 도우미에게 질문을 보내고 답을 이벤트 스트림으로 받습니다. 모델을 부르는 유일한 경로입니다. 로그인이나 키는 없고 한도로 지킵니다.

### 요청

본문은 JSON입니다.

| 필드 | 형식 | 필수 | 내용 |
|---|---|---|---|
| `lang` | `"ko"` 또는 `"en"` | 예 | 답할 언어 |
| `messages` | 배열 | 예 | 대화. 항목은 `role`(`"user"` 또는 `"assistant"`)과 `content`(문자열)를 갖습니다. 마지막 항목은 `user`여야 합니다 |
| `prefs` | 객체 | 아니요 | 방문자가 저장한 선호. `position`, `role`, `industry`, `topics`, `interests`를 갖습니다. 비어 있거나 모양이 틀리면 없는 것으로 다룹니다 |

- 본문은 7,000바이트까지입니다. 넘으면 400으로 답합니다.
- `messages`는 마지막 8개만 쓰고 그 앞머리에 남은 `assistant` 항목은 버립니다.
- `content`는 `user`가 1,000자, `assistant`가 1,500자에서 잘립니다. 공백과 보이지 않는 문자뿐인 `content`는 400입니다.
- 화면의 클라이언트(`web/lib/chat/client.ts`)는 보내기 전에 같은 한도로 대화를 줄입니다.

```bash
curl -N -X POST "https://<site-domain>/api/chat" \
  -H "content-type: application/json" \
  -d '{"lang":"ko","messages":[{"role":"user","content":"생성형 AI 300 레벨 세션을 추천해 주세요"}]}'
```

### 응답

답이 시작되기 전에 막히면 JSON 본문 `{"code": "<코드>"}`와 `Cache-Control: no-store`로 답합니다.

| 상태 | 코드 | 뜻 |
|---|---|---|
| 400 | `invalid` | 본문이 JSON이 아니거나, 모양이 틀리거나, 한도를 넘었습니다 |
| 429 | `rate` | 이 방문자가 시간 창 안에 보낼 수 있는 질문 수를 넘었습니다 |
| 503 | `budget` | 하루 예산을 다 썼습니다. 캐시에 있는 답은 예산과 상관없이 나갑니다 |
| 405 | 없음 | POST가 아닌 메서드입니다 |

질문을 받으면 200과 `text/event-stream`으로 답하고 `Cache-Control: no-store`와 `X-Accel-Buffering: no`를 붙입니다. 방화벽이 요청을 막은 경우에는 CloudFront가 403으로 답합니다.

### 이벤트

스트림은 `data: <JSON>` 한 줄과 빈 줄로 이루어진 이벤트의 연속입니다.

| `type` | 다른 필드 | 뜻 |
|---|---|---|
| `status` | `tool` | 도구를 실행하고 있습니다. `tool`은 도구 이름입니다 |
| `text` | `text` | 답의 다음 부분입니다. 받은 순서대로 이어 붙입니다 |
| `reset` | 없음 | 지금까지 받은 글은 도구를 부르기 전의 말이었으므로 지웁니다 |
| `done` | `cached` | 답이 끝났습니다. `cached`가 `true`면 캐시에서 나온 답입니다 |
| `error` | `code` | 답하는 중에 실패했습니다. `code`는 `failed`입니다 |

### 한도

| 한도 | 기본값 | 바꾸는 곳 |
|---|---|---|
| 방문자 한 명이 시간 창 안에 보내는 질문 수 | 20 | 환경 변수 `CHAT_IP_LIMIT`. 배포 매니페스트는 60으로 둡니다 |
| 시간 창의 길이 | 600초 | 환경 변수 `CHAT_IP_WINDOW_SEC` |
| 하루 예산 | 10달러 | 환경 변수 `CHAT_DAILY_BUDGET_USD` |
| 캐시한 답의 수명 | 86,400초 | 환경 변수 `CHAT_CACHE_TTL_SEC` |
| 방화벽의 `/api/chat` 속도 제한 | 5분에 주소당 100회 | `edge` 스택의 변수 `waf_chat_rate_limit` |
| 답 하나의 도구 호출 | 6회 | `web/lib/chat/agent.ts`의 `MAX_TOOL_CALLS` |

- 방문자는 주소, 날짜, 비밀 값의 해시로 셉니다. 주소는 저장하지 않습니다.
- 캐시는 선호 없이 보낸 첫 질문에만 씁니다.
- 한도와 사용액은 DynamoDB 테이블에 있습니다. 테이블을 읽지 못해도 답은 나가고 프로세스가 기억하는 하루 사용액으로 예산을 지킵니다.

### 도구

모델이 답을 쓰기 전에 부를 수 있는 도구입니다. 화면이 읽는 공개 파일을 그대로 읽습니다.

| 도구 | 입력 | 하는 일 |
|---|---|---|
| `search_sessions` | `year`, `query`, `topic`, `level`, `type`, `day`, `limit` | 세션 목록을 단어, 주제, 수준, 유형, 날짜로 찾습니다 |
| `get_session` | `key` | 세션 하나의 발표자, 시간, 요약, 장, 정리를 읽습니다 |
| `search_whats_new` | `year`, `query`, `category`, `limit` | What's New 공지를 찾습니다. 결과의 `page`는 이 사이트의 정리 화면, `url`은 AWS 원문입니다 |
| `aws_knowledge` | `query` | AWS Knowledge MCP Server에서 공식 문서를 찾습니다 |

`year`는 2026이나 2025이고 기본값은 2026입니다. `limit`은 1에서 10 사이이고 기본값은 6입니다.

## GET /healthz

본문 `ok`와 `Cache-Control: no-store`로 답합니다. 로드 밸런서의 대상 확인과 kubelet 프로브가 씁니다.

## 공개 데이터 파일

화면은 서버 API가 아닌 정적 파일을 읽습니다. 파일은 버킷의 `public/` 아래에 있고 CloudFront가 `/data/`와 `/img/`로 내보냅니다. 없는 파일에 버킷은 403으로 답하며 화면은 이를 없음으로 다룹니다. 데이터 파일은 `Cache-Control: public, max-age=300`으로, 이미지는 `max-age=86400`으로 올립니다.

| 주소 | 만드는 곳 | 읽는 곳 |
|---|---|---|
| `/data/<year>/index.<lang>.json` | `reinvent build`, 갱신 작업 | 홈, 세션 목록, 일정, 지도, AI 도우미 |
| `/data/<year>/labels.<lang>.json` | `reinvent build`, 갱신 작업 | 세션 상세(태그 이름) |
| `/data/<year>/sessions/<key>.json` | `reinvent build`, 갱신 작업 | 세션 상세, AI 도우미 |
| `/data/<year>/captions-needed.txt` | `reinvent pending-captions`, 갱신 작업 | PC용 자막 수집 도구 |
| `/data/whatsnew/<year>.json` | `reinvent build-whatsnew`, 갱신 작업 | AI 도우미 |
| `/data/whatsnew/<year>/index.json` | `reinvent build-whatsnew`, 갱신 작업 | 홈, What's New 목록과 상세 |
| `/data/whatsnew/<year>/months/<YYYY-MM>.json` | `reinvent build-whatsnew`, 갱신 작업 | What's New 목록 |
| `/data/whatsnew/<year>/items/<id>.json` | `reinvent build-whatsnew`, 갱신 작업 | What's New 상세 |
| `/data/status.json` | 갱신 작업 | 바닥글의 갱신 시각 |
| `/img/<year>/<key>.jpg` | `reinvent collect-thumbnails` | 세션 상세의 영상 상자 |

세션 키는 `<year>-<code>`이고(예: `2026-ANT319`), 제목에 코드가 없는 2025년 영상은 `<year>-yt-<videoId>`입니다. 공지 id는 소문자, 숫자, 하이픈으로 이루어집니다.

### 목록 파일

`index.<lang>.json`은 한 해의 세션 전부를 한 언어로 담습니다.

| 필드 | 내용 |
|---|---|
| `year`, `lang`, `generatedAt` | 연도, 언어, 만든 시각 |
| `facets` | 필터가 내놓는 값. `topic`, `service`, `role`, `industry`, `interest`, `type`, `venue`, `level`, `day`마다 `id`와 `label`의 목록 |
| `sessions` | 세션 목록. 아래 표를 따릅니다 |

| `sessions` 항목의 필드 | 내용 |
|---|---|
| `key`, `code` | 세션 키와 세션 코드. 코드가 없으면 `null` |
| `title`, `titleOriginal` | 원제목. 세션 제목은 번역하지 않으므로 둘이 같습니다 |
| `oneLine` | 그 언어의 한 줄 소개 |
| `type`, `level` | 세션 유형의 식별자와 수준(100에서 500) |
| `topics`, `services`, `roles`, `industries`, `interests` | 태그 식별자 목록 |
| `times` | 시간대 목록. 항목은 `date`, `start`, `end`, `venue`, `room`이고 시각은 행사장 현지 시각입니다 |
| `speakers` | 발표자 이름 목록 |
| `video` | `id`와 `durationSec`. 영상이 없으면 `null` |
| `hasDetail` | 자막으로 만든 상세 정리가 있는지 |
| `newLaunch` | 카탈로그가 신규 출시로 표시한 세션인지 |

`labels.<lang>.json`은 목록 파일에서 `sessions`를 뺀 것입니다.

### 세션 파일

`sessions/<key>.json`은 세션 하나를 두 언어로 담습니다.

| 필드 | 내용 |
|---|---|
| `key`, `year`, `code` | 세션 키, 연도, 세션 코드 |
| `title` | `ko`와 `en`. 둘 다 원제목입니다 |
| `oneLine`, `abstract` | `ko`와 `en`의 한 줄 소개와 초록. 한국어가 아직 없으면 영어가 들어갑니다 |
| `type`, `level` | 세션 유형과 수준 |
| `tags` | `topics`, `services`, `roles`, `industries`, `interests` |
| `speakers` | 항목은 `name`, `company`, `title` |
| `times` | 목록 파일과 같은 시간대 목록 |
| `video` | `id`, `url`, `durationSec`, `publishedAt`, `thumb`. 영상이 없으면 `null` |
| `summary` | `ko`와 `en`의 간단한 요약. 각각 `text`와 `points`를 갖습니다. 초록으로 만든 요약은 한국어만 있어 `en`이 `null`이고 만든 글이 없으면 전체가 `null`입니다 |
| `detail` | `ko`와 `en`의 상세 정리(Markdown). 자막으로 만든 정리가 없으면 `null` |
| `chapters` | 장 목록. 항목은 `startSec`와 두 언어의 `title` |
| `source` | `abstract`(초록의 출처)와 `transcript`(자막이 있는지) |
| `generated` | 글을 쓴 `model`, `at`, `promptVersion`. 만든 글이 없으면 `null` |
| `whatsNew`, `related`, `download` | 지금의 게시 코드는 빈 목록과 `null`을 씁니다 |

### What's New 파일

| 파일 | 필드 |
|---|---|
| `whatsnew/<year>.json` | `year`, `range`(`from`, `to`), `categories`(`id`, 두 언어의 `label`, `count`), `items` |
| `whatsnew/<year>/index.json` | `year`, `range`, `updatedAt`, `total`, `categories`, `months`(`id`, `count`), `latest`(최신 8건) |
| `whatsnew/<year>/months/<YYYY-MM>.json` | `year`, `month`, `items`(최신순) |
| `whatsnew/<year>/items/<id>.json` | `id`, `year`, `date`, `url`, `title`, `summary`, `categories`, `products`, `insight`, `sessions` |

`items`의 항목은 `id`, `date`, `url`, 두 언어의 `title`과 `summary`, `categories`, `products`, `sessions`, `insight`를 갖습니다. 목록에서 `insight`는 정리가 있는지를 뜻하는 참과 거짓이고 공지별 파일에서는 정리 본문입니다. `sessions`는 지금 빈 목록입니다.

공지별 파일의 `insight`는 `ko`와 `en`을 갖고 각각 다음 필드로 이루어집니다. 정리가 없으면 `null`입니다.

| 필드 | 내용 |
|---|---|
| `headline` | 무엇이 나왔거나 바뀌었는지 |
| `benefit` | 그래서 좋아지는 점 한 구절 |
| `lead` | 문단 목록 |
| `features` | 특징 묶음. 항목은 `title`과 `points` |
| `regions`, `pricing` | 지원 리전과 가격 정보 한 줄씩 |
| `oneLine` | 한 문장 요약 |
| `takeaway` | 문단 목록 |

### 상태 파일

`status.json`은 갱신 작업이 마지막에 씁니다. 작업이 한 번도 돌지 않았으면 없습니다.

| 필드 | 내용 |
|---|---|
| `updatedAt` | 작업이 끝난 시각 |
| `steps.whatsnew` | `ok`, `at`, `total`, `added`, `insights` |
| `steps.catalog` | `ok`, `at`, `sessions`, `added`, `removed`, `changed` |
| `steps.videos` | `ok`, `at`, `videos`, `captions`, `pending`. 영상이 아직 없으면 `note`가 붙습니다 |

실패한 단계의 항목은 `ok`가 `false`이고 `error`(가린 오류 메시지)와 `previous`(마지막 정상 실행의 건수)를 갖습니다. 생성에 실패한 항목이 있으면 `failed`가, 연속 실패로 생성을 멈췄으면 `stopped`가 붙습니다.

## reinvent 명령

`uv run reinvent <명령> --year <연도>` 형태로 실행합니다. 모든 명령에 `--year`가 필요합니다. `--data-dir`은 명령 앞에 적으며 로컬 미러 폴더를 바꿉니다(기본값 `data`). 오류가 나면 `error:`로 시작하는 한 줄을 표준 오류에 쓰고 1로 끝납니다.

| 명령 | 하는 일 | 옵션 |
|---|---|---|
| `collect-youtube` | AWS Events 채널에서 그 해 re:Invent 재생목록의 영상 목록과 설명문을 받습니다 | 없음 |
| `collect-catalog` | 공개 세션 카탈로그를 받아 날짜가 붙은 스냅샷으로 저장합니다. 같은 날 다시 실행하면 건너뜁니다 | `--refresh` |
| `collect-whatsnew` | 그 해 기간의 What's New 공지를 받습니다 | 없음 |
| `collect-thumbnails` | 세션 영상의 썸네일을 받습니다 | `--limit` |
| `import-captions` | 폴더, zip, tar.gz에 든 자막 파일을 가져옵니다. 대상을 인자로 줍니다 | 없음 |
| `pending-captions` | 자막이 없는 영상의 주소 목록을 씁니다 | 없음 |
| `generate-abstracts` | 카탈로그 초록으로 한국어 한 줄 소개와 요약을 만듭니다 | `--limit`, `--batch-size`, `--concurrency` |
| `generate-whatsnew` | 공지의 한국어 제목, 요약, 분류를 만듭니다 | `--limit`, `--batch-size`, `--concurrency` |
| `generate-sessions` | 자막으로 세션의 요약과 상세 정리를 만듭니다 | `--limit`, `--concurrency`, `--keys`, `--stop-after-failures` |
| `generate-insights` | 공지마다 두 언어 정리를 만듭니다 | `--limit`, `--concurrency`, `--keys`, `--stop-after-failures` |
| `build` | 한 해의 목록 파일, 이름표 파일, 세션 파일을 씁니다 | 없음 |
| `build-whatsnew` | 한 해의 What's New 파일을 씁니다 | 없음 |
| `refresh` | 갱신 작업이 하는 일 전체를 돌립니다. 받기, 수집, 생성, 빌드, 올리기 순서입니다 | `--steps`, `--no-push` |

- `generate-*` 명령은 Bedrock의 Sonnet 5.5를 부르므로 비용이 듭니다. 이미 만든 기록은 건너뛰고 원문이 바뀐 항목만 다시 만듭니다.
- `refresh`의 `--steps`는 `whatsnew`, `catalog`, `videos`를 쉼표로 이어 적습니다. `--no-push`는 받고 빌드만 하고 올리지 않습니다. 단계가 실패했거나 생성이 멈췄으면 1로 끝납니다.
- `refresh`에는 환경 변수 `CONTENT_BUCKET`이 필요하고 한 번에 만드는 수는 `REFRESH_MAX_TITLES`, `REFRESH_MAX_INSIGHTS`, `REFRESH_MAX_ABSTRACTS`로 바꿉니다.
- YouTube 키는 환경 변수 `YOUTUBE_API_KEY`나 `~/.config/my-reinvent/youtube_api_key`에서, 카탈로그 접근 값은 `CATALOG_API_PROFILE_ID`와 `CATALOG_WIDGET_ID`나 `~/.config/my-reinvent/catalog.json`에서 읽습니다. 설정 폴더는 `REINVENT_CONFIG_DIR`로 바꿉니다. 이 값들은 저장소에 넣지 않습니다.

## 관련 문서

- 구조와 흐름: [architecture.md](architecture.md)
- 계층별 코드 안내: [reference/INDEX.md](reference/INDEX.md)
- 배포와 운영: [runbooks/deploy.md](runbooks/deploy.md)
- 카탈로그 접근 값: [runbooks/catalog-access-values.md](runbooks/catalog-access-values.md)
