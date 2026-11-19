# web 모듈

## Role

Next.js(App Router) 사이트다. 파이프라인이 올린 JSON을 읽어 세션 목록과 상세, What's New, 일정, 행사장 지도를 한국어와 영어로 보여 준다. 화면을 열 때는 모델을 부르지 않고, AI Chatbot(`app/api/chat/route.ts`)만 요청을 받을 때 Bedrock의 Haiku 5.5를 부른다. PWA로 설치할 수 있고 본 화면은 오프라인에서도 열린다.

## Key Files

| 파일 | 내용 |
|---|---|
| `app/[lang]/layout.tsx`, `app/[lang]/[year]/layout.tsx` | 언어와 연도별 틀. 머리와 바닥글, 서비스 워커 등록 |
| `app/[lang]/[year]/page.tsx`, `app/[lang]/[year]/sessions/page.tsx`, `app/[lang]/[year]/sessions/[key]/page.tsx` | 홈, 세션 목록, 세션 상세 |
| `app/[lang]/[year]/whats-new/page.tsx`, `app/[lang]/[year]/whats-new/[id]/page.tsx` | What's New 목록(기간 필터)과 공지 하나의 화면 |
| `app/[lang]/[year]/agenda/page.tsx`, `app/[lang]/[year]/map/page.tsx` | 내 일정과 행사장 지도 |
| `app/api/chat/route.ts`, `app/healthz/route.ts` | AI Chatbot의 경로와 상태 확인 경로 |
| `app/globals.css` | 색과 크기의 토큰, 모든 화면의 스타일 |
| `app/manifest.ts`, `public/sw.js`, `public/offline.html` | PWA 매니페스트, 서비스 워커, 오프라인 화면 |
| `components/home/`, `components/sessions/`, `components/detail/`, `components/whatsnew/`, `components/agenda/`, `components/map/`, `components/chat/` | 화면별 컴포넌트 |
| `lib/data.ts`, `lib/types.ts`, `lib/news.ts`, `lib/site.ts` | 공개 JSON 읽기와 그 모양, What's New 색인, 주소 규칙 |
| `lib/filters.ts`, `lib/search.ts`, `lib/session-list.ts`, `lib/links.ts`, `lib/nav.ts` | 필터와 검색, 목록 쪽 넘기기, 화면 사이의 주소 |
| `lib/agenda.ts`, `lib/recommend.ts`, `lib/ics.ts`, `lib/use-agenda.ts` | 일정 채우기와 추천, 캘린더 파일 |
| `lib/venues.ts`, `lib/travel.ts`, `lib/route.ts` | 행사장 위치, 이동 시간 추정, 하루 동선 |
| `lib/chat/service.ts`, `lib/chat/agent.ts`, `lib/chat/tools.ts`, `lib/chat/bedrock.ts` | 대화 한 번의 흐름, 모델 호출, 사이트 자료를 읽는 도구, 모델 선택 |
| `lib/chat/store.ts`, `lib/chat/validate.ts`, `lib/chat/content.ts` | 방문자별 한도와 답 기억(DynamoDB), 입력 검사, 자료 파일 읽기 |
| `lib/text/ko.ts`, `lib/text/en.ts`, `lib/text/index.ts` | 화면의 모든 문구 |
| `lib/safe-url.ts`, `lib/encode.ts` | 자료 파일에서 온 주소를 링크로 쓰기 전에 하는 검사 |
| `lib/stored.ts`, `lib/use-stored.ts`, `lib/theme.ts`, `lib/pwa.ts` | 브라우저에 두는 값(핀, 설정, 테마) |
| `app/fonts/` | 숫자와 코드용 글꼴 `RI Mono` 둘(`ri-mono-400.woff2`, `ri-mono-700.woff2`), 설명(`README.md`), 라이선스(`OFL-D2Coding.txt`) |
| `app/icon.svg`, `app/apple-icon.png`, `public/icons/` | 사이트 아이콘과 PWA 아이콘 |
| `instrumentation-client.ts` | 화면을 떠나기 직전에, 주소에 아직 쓰지 않은 필터 상태를 먼저 쓴다(`lib/use-query-state.ts`) |
| `next.config.ts`, `Dockerfile`, `vitest.config.mts`, `tsconfig.json`, `package.json` | 빌드 설정, 이미지, 테스트 설정, 의존성 |

## Rules

- AI Chatbot의 모델은 Haiku 5.5뿐이다. `lib/chat/bedrock.ts`는 다른 모델 id를 받지 않는다
- 방문자별 한도와 전체 한도를 없애거나 건너뛰지 않는다. WAF의 `/api/chat` 속도 제한은 `infra/terraform/edge`에 따로 있다
- 화면의 문구는 `lib/text/ko.ts`와 `lib/text/en.ts`에만 두고 두 파일의 키를 맞춘다. 세션 제목은 번역하지 않는다
- 색과 크기는 `app/globals.css`의 토큰에서 가져온다. 그라데이션, 유리 효과, 장식용 이모지를 쓰지 않는다
- 자료 파일에서 온 주소는 `lib/safe-url.ts`를 거친 뒤에만 링크나 이미지로 쓴다
- 응답 헤더와 콘텐츠 보안 정책은 CloudFront가 붙인다(`infra/terraform/edge`). 미리보기(`scripts/preview-web.sh`)가 같은 정책 파일을 읽으니 로컬에서도 같은 조건으로 확인한다
- 테스트는 소스 옆의 `*.test.ts`, `*.test.tsx`다. `npm test --prefix web`와 `npm run typecheck --prefix web`
- 화면을 바꿨으면 미리보기를 브라우저로 열어 넓은 화면과 좁은 화면, 라이트와 다크를 본 뒤에 끝났다고 말한다
- 서비스 워커의 캐시 규칙을 바꾸면 `public/sw.js`의 버전을 올린다
