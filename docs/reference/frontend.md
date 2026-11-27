# Frontend / Frontend 구현 상세

<a href="#english"><img src="https://img.shields.io/badge/lang-English-blue.svg" alt="English"></a>
<a href="#korean"><img src="https://img.shields.io/badge/lang-한국어-red.svg" alt="한국어"></a>

<a id="english"></a>

## English

### 1. Overview
The screens are a Next.js 16 application (App Router, React 19, TypeScript) in `web/`, built as a standalone server. The server renders the frame of a page in Korean or English; the data arrives in the browser as JSON files under `/data/`, and filtering, search, recommendations, the agenda and the route of a day are computed there. Nothing about a visitor is stored on a server: preferences, pinned sessions and the theme live in the browser. The site can be installed and keeps working offline for what a visitor has opened.

### 2. Components
| Component | Path | Purpose |
|---|---|---|
| Pages | `web/app/` | Routes under a language and a year: home, sessions, one session, agenda, map, What's New and one announcement, plus the manifest, the health route and the chat route |
| Language layout | `web/app/[lang]/layout.tsx` | The document shell: header, footer, the theme script, the service worker and the chat launcher. Only `ko` and `en` exist; any other language is a 404 |
| Data loader | `web/lib/data.ts` | `load`, `useLoad` and the hooks for several files: one request per address, a 25 second limit, and a retry that asks again. `refresh`, `recheck` and `keepFresh` put a newer file in the place of the one an open page holds |
| Site constants | `web/lib/site.ts` | Languages, years, the event weeks, the patterns of a session key and of an announcement id, and the addresses of the data files |
| Filters in the address | `web/lib/filters.ts`, `web/lib/use-query-state.ts` | The filter state as a query string that stays under the length the firewall allows, written to the address shortly after the last change |
| Stored values | `web/lib/stored.ts`, `web/lib/use-stored.ts` | Preferences and pinned sessions in the browser's local storage, parsed defensively |
| Recommendations and agenda | `web/lib/recommend.ts`, `web/lib/agenda.ts`, `web/lib/ics.ts` | Scores sessions against the saved preferences, places pinned and recommended sessions without overlaps, and exports a calendar file |
| Venues and travel | `web/lib/venues.ts`, `web/lib/travel.ts`, `web/lib/route.ts` | The venues of 2026, the estimated minutes between them and the route of a day with its tight legs |
| What's New logic | `web/lib/news.ts` | Periods, months and search over the announcement lists |
| Texts | `web/lib/text/ko.ts`, `web/lib/text/en.ts` | Every word of the interface in both languages. Session titles are data and are never in these files |
| Markdown | `web/components/detail/markdown.tsx` | Renders a write-up: no raw HTML, images only from `/img/`, and time links that move the video |
| Offline support | `web/public/sw.js`, `web/components/service-worker.tsx`, `web/lib/pwa.ts`, `web/app/manifest.ts` | The service worker, its registration, the addresses stored ahead of time, and the install manifest |
| Chat window | `web/components/chat/` | The launcher and a window that can be moved, resized and enlarged; its code is fetched when the window is first opened |

### 3. Key Decisions
- The server reads no data to render a page. A page is a frame, and the browser reads the same public files for every screen, so a data publish changes what the site shows without a new image, and a build does not depend on the data.
- A request for a data file is made once per address and is given up after 25 seconds, so the screen can offer a retry. The bucket answers 403 for a missing file, and the loader reads that as not found.
- An open page does not stay on the files it read first. The service worker answers a data file from its stored copy and, when the network then gave another file (by `etag`, else `last-modified`, else the text), names the address to the open windows, which read it again and draw the screens that show it. A page that comes back to the front after five minutes reads the files of its screens again, and so does a page whose worker was replaced by a deploy. Without this a visitor who returned after a week saw the lists and the update time of that week.
- Filters live in the address, so a filtered list can be shared and the back button works. The address is written 250 milliseconds after the last change, and facet values are dropped from the end when the query string would pass the length the firewall blocks.
- There is no sign-in and no server-side profile. Preferences and pins stay in local storage, and anything unexpected in a stored value falls back to not set.
- The language and the year are static parameters with `dynamicParams` off, so an unknown language or year is a 404 and not a page with wrong data.
- The service worker is hand-written, without a build step or a dependency. A change of its caching rules changes `VERSION`, old caches are dropped on activation, and `/sw.js` is served with `no-cache` so that the browser finds the new one.
- The stored theme is applied by a small script in the head before the first paint, so the other theme never flashes.
- The YouTube frame of a session is created only after the visitor presses play; until then the page shows a stored thumbnail.
- The chat window is a separate chunk imported by hand and not through the dynamic import helper of Next.js: when the chunk cannot be fetched, the page shows a small message with a retry instead of failing.

### 4. Code Pointers
- `web/lib/data.ts`: `load`, `useLoad`, `refresh`, `recheck`, `keepFresh`, `RECHECK_AFTER_MS`
- `web/lib/filters.ts`: the query string and its length limit
- `web/lib/use-query-state.ts`: `WRITE_DELAY_MS` and `flushQueryState`
- `web/public/sw.js`: `VERSION`, the cache names and their limits, `data` and `renew` (the stored copy first, then the notice of a changed file)
- `web/lib/pwa.ts`: `warmUrls`
- `web/next.config.ts`: the standalone output, the header of the worker script and the redirect of the root
- `web/vitest.config.mts`: tests run in a Node environment and sit next to the files they test

### 5. Cross-references
- Related modules: `web/CLAUDE.md`
- Related documents: `docs/superpowers/specs/2026-11-18-my-reinvent-design.md` (sections 7 and 8), `docs/superpowers/plans/2026-11-18-stage3-screens.md`, `docs/superpowers/plans/2026-11-18-pwa.md`, `docs/superpowers/plans/2026-11-19-venue-map.md`, [ui.md](ui.md)
- Related ADRs: none yet
- Related runbooks: `docs/runbooks/deploy.md` (the section on checking before a deployment)

<a id="korean"></a>

## 한국어

### 1. 개요
화면은 `web/`에 있는 Next.js 16 애플리케이션(App Router, React 19, TypeScript)이고 standalone 서버로 빌드합니다. 서버는 페이지의 틀을 한국어나 영어로 그립니다. 데이터는 `/data/` 아래의 JSON 파일로 브라우저에 도착하고 필터, 검색, 추천, 일정, 하루 동선을 브라우저에서 계산합니다. 방문자의 정보는 서버에 저장하지 않습니다. 선호, 찜한 세션, 테마는 브라우저에 있습니다. 사이트는 설치할 수 있고 방문자가 열어 본 내용은 오프라인에서도 열립니다.

### 2. 구성요소
| 구성요소 | 경로 | 목적 |
|---|---|---|
| 페이지 | `web/app/` | 언어와 연도 아래의 경로입니다. 홈, 세션 목록, 세션 하나, 일정, 지도, What's New, 공지 하나가 있고 매니페스트, 상태 확인 경로, 대화 경로가 함께 있습니다 |
| 언어 레이아웃 | `web/app/[lang]/layout.tsx` | 문서의 뼈대입니다. 머리, 바닥, 테마 스크립트, 서비스 워커, 대화 버튼을 둡니다. 언어는 `ko`와 `en`뿐이고 다른 언어는 404입니다 |
| 데이터 로더 | `web/lib/data.ts` | `load`, `useLoad`와 여러 파일용 훅입니다. 주소마다 요청 한 번, 25초 제한, 다시 묻는 재시도를 둡니다. `refresh`, `recheck`, `keepFresh`는 열려 있는 페이지가 가진 파일을 더 새 파일로 바꿉니다 |
| 사이트 상수 | `web/lib/site.ts` | 언어, 연도, 행사 주간, 세션 키와 공지 id의 형식, 데이터 파일의 주소입니다 |
| 주소에 담는 필터 | `web/lib/filters.ts`, `web/lib/use-query-state.ts` | 필터 상태를 방화벽이 허용하는 길이 안의 쿼리 문자열로 만들고 마지막 변경 직후에 주소에 씁니다 |
| 저장 값 | `web/lib/stored.ts`, `web/lib/use-stored.ts` | 선호와 찜한 세션을 브라우저의 로컬 저장소에 두고 조심해서 읽습니다 |
| 추천과 일정 | `web/lib/recommend.ts`, `web/lib/agenda.ts`, `web/lib/ics.ts` | 저장한 선호로 세션에 점수를 매기고 찜한 세션과 추천 세션을 겹치지 않게 놓고 캘린더 파일로 내보냅니다 |
| 행사장과 이동 | `web/lib/venues.ts`, `web/lib/travel.ts`, `web/lib/route.ts` | 2026년 행사장, 행사장 사이의 예상 이동 시간, 하루 동선과 빠듯한 구간입니다 |
| What's New 로직 | `web/lib/news.ts` | 공지 목록의 기간, 달, 검색입니다 |
| 문구 | `web/lib/text/ko.ts`, `web/lib/text/en.ts` | 화면의 모든 문구를 두 언어로 담습니다. 세션 제목은 데이터이므로 이 파일에 없습니다 |
| Markdown | `web/components/detail/markdown.tsx` | 정리 글을 그립니다. 원시 HTML은 그리지 않고 이미지는 `/img/`에서만 받고 시간 링크는 영상을 그 시각으로 옮깁니다 |
| 오프라인 지원 | `web/public/sw.js`, `web/components/service-worker.tsx`, `web/lib/pwa.ts`, `web/app/manifest.ts` | 서비스 워커, 등록, 미리 저장할 주소, 설치용 매니페스트입니다 |
| 대화 창 | `web/components/chat/` | 버튼과, 옮기고 크기를 바꾸고 키울 수 있는 창입니다. 창의 코드는 처음 열 때 받습니다 |

### 3. 주요 결정
- 서버는 페이지를 그릴 때 데이터를 읽지 않습니다. 페이지는 틀이고 브라우저가 모든 화면에서 같은 공개 파일을 읽습니다. 데이터를 게시하면 이미지를 새로 만들지 않아도 사이트 내용이 바뀌고 빌드는 데이터에 의존하지 않습니다.
- 데이터 파일 요청은 주소마다 한 번만 보내고 25초가 지나면 포기해 화면이 재시도를 권할 수 있게 합니다. 없는 파일에 버킷이 403으로 답하며 로더는 이를 없음으로 읽습니다.
- 열려 있는 페이지는 처음 읽은 파일에 머물지 않습니다. 서비스 워커는 데이터 파일에 저장본으로 먼저 답하고, 그 뒤 네트워크가 다른 파일을 주면(`etag`, 없으면 `last-modified`, 둘 다 없으면 본문으로 비교합니다) 열린 창에 그 주소를 알립니다. 창은 그 파일을 다시 읽고 그 파일을 보여 주는 화면을 다시 그립니다. 5분 넘게 뒤에 있다가 앞으로 돌아온 페이지와, 배포로 워커가 바뀐 페이지도 화면이 쓰는 파일을 다시 읽습니다. 이 동작이 없을 때는 일주일 만에 돌아온 방문자가 일주일 전의 목록과 갱신 시각을 봤습니다.
- 필터는 주소에 있습니다. 필터를 건 목록을 공유할 수 있고 뒤로 가기가 동작합니다. 주소는 마지막 변경 250밀리초 뒤에 쓰고 쿼리 문자열이 방화벽이 막는 길이를 넘으려 하면 뒤쪽 값부터 뺍니다.
- 로그인도 서버 쪽 프로필도 없습니다. 선호와 찜은 로컬 저장소에 남고 저장 값에 예상하지 못한 것이 있으면 설정 안 함으로 돌아갑니다.
- 언어와 연도는 정적 매개변수이고 `dynamicParams`를 껐습니다. 모르는 언어나 연도는 잘못된 데이터의 페이지가 아닌 404가 됩니다.
- 서비스 워커는 빌드 단계나 의존성 없이 직접 작성했습니다. 캐시 규칙을 바꾸면 `VERSION`을 바꿉니다. 워커는 활성화될 때 옛 캐시를 버립니다. 브라우저가 새 워커를 찾도록 `/sw.js`는 `no-cache`로 내보냅니다.
- 저장한 테마는 head의 작은 스크립트가 첫 그리기 전에 적용합니다. 다른 테마가 잠깐 보이는 일이 없습니다.
- 세션의 YouTube 프레임은 방문자가 재생을 누른 뒤에야 만듭니다. 그 전에는 저장해 둔 썸네일을 보여 줍니다.
- 대화 창은 별도 청크이고 Next.js의 dynamic import 도우미를 쓰지 않고 직접 import로 받습니다. 청크를 받지 못하면 페이지가 멈추지 않고 재시도가 있는 작은 안내를 보여 줍니다.

### 4. 코드 포인터
- `web/lib/data.ts`: `load`, `useLoad`, `refresh`, `recheck`, `keepFresh`, `RECHECK_AFTER_MS`
- `web/lib/filters.ts`: 쿼리 문자열과 길이 한도
- `web/lib/use-query-state.ts`: `WRITE_DELAY_MS`와 `flushQueryState`
- `web/public/sw.js`: `VERSION`, 캐시 이름과 한도, `data`와 `renew`(저장본으로 먼저 답하고 파일이 바뀌면 알립니다)
- `web/lib/pwa.ts`: `warmUrls`
- `web/next.config.ts`: standalone 출력, 워커 스크립트의 헤더, 루트의 리디렉션
- `web/vitest.config.mts`: 테스트는 Node 환경에서 돌고 대상 파일 옆에 있습니다

### 5. 상호 참조
- 관련 모듈: `web/CLAUDE.md`
- 관련 문서: `docs/superpowers/specs/2026-11-18-my-reinvent-design.md`(7장과 8장), `docs/superpowers/plans/2026-11-18-stage3-screens.md`, `docs/superpowers/plans/2026-11-18-pwa.md`, `docs/superpowers/plans/2026-11-19-venue-map.md`, [ui.md](ui.md)
- 관련 ADR: 아직 없음
- 관련 런북: `docs/runbooks/deploy.md`(배포 전 확인)
