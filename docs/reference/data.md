# Data / 데이터 구성 상세

<a href="#english"><img src="https://img.shields.io/badge/lang-English-blue.svg" alt="English"></a>
<a href="#korean"><img src="https://img.shields.io/badge/lang-한국어-red.svg" alt="한국어"></a>

<a id="english"></a>

## English

### 1. Overview
There is no database behind the screens. One private S3 bucket holds everything as files under three prefixes: what was received (`raw/`), what was generated (`work/`) and what the site reads (`public/`). A local folder mirrors the bucket key for key, so the pipeline works on files and a sync publishes them. The one table, in DynamoDB, belongs to the assistant and holds nothing about sessions.

### 2. Components
| Component | Path | Purpose |
|---|---|---|
| Session model | `src/reinvent/normalize/model.py` | `Session` with its times, speakers and video, and `LabelBook`, which turns display names into slugs and keeps the English name of each slug |
| Catalog normalizer | `src/reinvent/normalize/catalog.py` | Groups the repeats of a session under its base code, so one session has several time slots |
| Video normalizer | `src/reinvent/normalize/youtube.py` | One session per video: the code and the title from the video title, the abstract from the description |
| Session publisher | `src/reinvent/normalize/publish.py` | Writes `index.<lang>.json`, `labels.<lang>.json` and one file per session under `public/data/<year>/`, and removes the session files that are no longer in the list |
| What's New publisher | `src/reinvent/normalize/whatsnew.py` | Writes the full list, the small index, one file per month and one file per announcement under `public/data/whatsnew/` |
| Labels | `src/reinvent/normalize/labels.py` | Korean and English display names of tag values, levels and days |
| Local store | `src/reinvent/store.py` | Reads and writes files by bucket key under one folder. A write goes to a temporary file first and is then renamed |
| Mirror | `src/reinvent/mirror.py` | Pulls and pushes with the AWS CLI. Public files go up with a cache lifetime of 300 seconds |
| Work records | `src/reinvent/generate/store.py` | Keys of the generated records and the checks that tell whether a record was written from the current input |
| Chat table | `infra/terraform/chat/main.tf` | Partition key `pk` with three kinds of item: `rate#`, `spend#` and `answer#`, all expiring through `expiresAt` |
| Browser types | `web/lib/types.ts` | The TypeScript shapes of every public file |

### 3. Key Decisions
- A session key is `<year>-<code>`, as in `2025-CMP307`. A 2025 video without a code in its title gets `<year>-yt-<videoId>`. Repeats in the 2026 catalog (`ANT319-R`, `ANT319-R1`) are grouped under the base code and become time slots of one session.
- Tag values are slugs made from their English display names, and the display names of each language travel in the index and label files. A page that needs only names reads the small label file and not the whole index.
- The list of a year exists once per language (`index.ko.json`, `index.en.json`), while a session file carries both languages. No search index is stored: the browser builds its search from the list.
- What's New is split by month and by announcement, with a small index that names the months and carries the latest items. The full list of a year stays for the assistant, which searches it on the server.
- A generated record keeps the hash of the input it was written from and the version of its prompt. A changed abstract, announcement or caption makes the record stale, and only stale items are generated again.
- A publisher removes the files its list no longer names and refuses an empty list, so a folder can be synced with deletion without wiping a published year by accident.
- The table of the assistant stores no question and no address: a count per hashed visitor and window, the spend of a day in micro-dollars, and answers to first questions keyed by a hash.
- `data/` in the repository is the local mirror and is not tracked by git.

### 4. Code Pointers
- `src/reinvent/normalize/publish.py`: `index_entry`, `session_detail` and `publish_sessions`
- `src/reinvent/normalize/whatsnew.py`: `build_whatsnew_files`
- `src/reinvent/generate/store.py`: `fresh` and `written_from`
- `src/reinvent/refresh.py`: `pushes`, the list of what each step uploads, and `STATUS_KEY`
- `web/lib/site.ts`: the addresses of the public files as the browser asks for them
- `web/lib/chat/store.ts`: `DynamoStore` and the three key prefixes

### 5. Cross-references
- Related modules: `src/CLAUDE.md`, `web/CLAUDE.md`
- Related documents: `docs/superpowers/specs/2026-11-18-my-reinvent-design.md` (section 4), `docs/superpowers/plans/2026-11-18-stage1-collect-normalize.md`, `docs/api-reference.md` (the fields of each public file)
- Related ADRs: none yet
- Related runbooks: `docs/runbooks/deploy.md`

<a id="korean"></a>

## 한국어

### 1. 개요
화면 뒤에 데이터베이스가 없습니다. 비공개 S3 버킷 하나가 모든 것을 세 경로 아래의 파일로 담습니다. 받은 원본(`raw/`), 생성한 것(`work/`), 사이트가 읽는 것(`public/`)입니다. 로컬 폴더가 버킷을 키 그대로 본뜨기 때문에 파이프라인은 파일을 다루고 동기화가 그 파일을 게시합니다. 테이블은 DynamoDB에 하나 있으며 AI 도우미의 것이고 세션 정보는 담지 않습니다.

### 2. 구성요소
| 구성요소 | 경로 | 목적 |
|---|---|---|
| 세션 모델 | `src/reinvent/normalize/model.py` | 시간, 발표자, 영상을 가진 `Session`과, 표시 이름을 슬러그로 바꾸고 슬러그마다 영어 이름을 기억하는 `LabelBook`입니다 |
| 카탈로그 정규화 | `src/reinvent/normalize/catalog.py` | 반복 세션을 기본 코드 아래로 묶어 세션 하나가 시간대를 여러 개 갖게 합니다 |
| 영상 정규화 | `src/reinvent/normalize/youtube.py` | 영상 하나가 세션 하나입니다. 코드와 제목은 영상 제목에서, 초록은 설명문에서 얻습니다 |
| 세션 게시 | `src/reinvent/normalize/publish.py` | `public/data/<year>/` 아래에 `index.<lang>.json`, `labels.<lang>.json`, 세션별 파일을 쓰고 목록에 없는 세션 파일을 지웁니다 |
| What's New 게시 | `src/reinvent/normalize/whatsnew.py` | `public/data/whatsnew/` 아래에 전체 목록, 작은 색인, 달별 파일, 공지별 파일을 씁니다 |
| 이름표 | `src/reinvent/normalize/labels.py` | 태그 값, 수준, 날짜의 한국어와 영어 표시 이름입니다 |
| 로컬 저장소 | `src/reinvent/store.py` | 한 폴더 아래의 파일을 버킷 키로 읽고 씁니다. 임시 파일에 먼저 쓴 뒤 이름을 바꿉니다 |
| 미러 | `src/reinvent/mirror.py` | AWS CLI로 받고 올립니다. 공개 파일은 캐시 수명 300초로 올립니다 |
| 작업 기록 | `src/reinvent/generate/store.py` | 생성한 기록의 키와, 기록이 지금의 입력으로 쓰였는지 가리는 검사입니다 |
| 대화 테이블 | `infra/terraform/chat/main.tf` | 파티션 키 `pk`에 항목이 세 종류 있습니다. `rate#`, `spend#`, `answer#`이며 모두 `expiresAt`으로 만료됩니다 |
| 브라우저 타입 | `web/lib/types.ts` | 공개 파일 전부의 TypeScript 모양입니다 |

### 3. 주요 결정
- 세션 키는 `<year>-<code>`이며 `2025-CMP307`과 같습니다. 제목에 코드가 없는 2025년 영상은 `<year>-yt-<videoId>`를 씁니다. 2026년 카탈로그의 반복 세션(`ANT319-R`, `ANT319-R1`)은 기본 코드로 묶여 세션 하나의 시간대가 됩니다.
- 태그 값은 영어 표시 이름으로 만든 슬러그이고 언어별 표시 이름은 목록 파일과 이름표 파일에 담겨 갑니다. 이름만 필요한 페이지는 전체 목록이 아닌 작은 이름표 파일을 읽습니다.
- 한 해의 목록은 언어마다 하나씩(`index.ko.json`, `index.en.json`) 있고 세션 파일은 두 언어를 함께 담습니다. 검색 색인은 따로 저장하지 않고 브라우저가 이 목록으로 만듭니다.
- What's New는 달별, 공지별로 나누고 달 이름과 최신 항목을 담은 작은 색인을 둡니다. 한 해의 전체 목록은 서버에서 검색하는 AI 도우미를 위해 남깁니다.
- 생성한 기록은 그 글을 쓴 입력의 해시와 프롬프트 버전을 남깁니다. 초록, 공지, 자막이 바뀌면 기록이 낡은 것이 되고 낡은 항목만 다시 만듭니다.
- 게시 단계는 목록에 없는 파일을 지우고 빈 목록은 거부합니다. 폴더를 삭제 포함으로 동기화해도 게시된 연도가 실수로 비워지지 않습니다.
- AI 도우미의 테이블에는 질문도 주소도 저장하지 않습니다. 해시한 방문자와 시간 창별 요청 수, 마이크로달러 단위의 하루 사용액, 해시를 키로 한 첫 질문의 답만 있습니다.
- 저장소의 `data/`는 로컬 미러이고 git이 추적하지 않습니다.

### 4. 코드 포인터
- `src/reinvent/normalize/publish.py`: `index_entry`, `session_detail`, `publish_sessions`
- `src/reinvent/normalize/whatsnew.py`: `build_whatsnew_files`
- `src/reinvent/generate/store.py`: `fresh`와 `written_from`
- `src/reinvent/refresh.py`: 단계마다 올리는 것의 목록인 `pushes`와 `STATUS_KEY`
- `web/lib/site.ts`: 브라우저가 요청하는 공개 파일의 주소
- `web/lib/chat/store.ts`: `DynamoStore`와 키 접두어 셋

### 5. 상호 참조
- 관련 모듈: `src/CLAUDE.md`, `web/CLAUDE.md`
- 관련 문서: `docs/superpowers/specs/2026-11-18-my-reinvent-design.md`(4장), `docs/superpowers/plans/2026-11-18-stage1-collect-normalize.md`, `docs/api-reference.md`(공개 파일의 필드)
- 관련 ADR: 아직 없음
- 관련 런북: `docs/runbooks/deploy.md`
