# UI / UI 구현 상세

<a href="#english"><img src="https://img.shields.io/badge/lang-English-blue.svg" alt="English"></a>
<a href="#korean"><img src="https://img.shields.io/badge/lang-한국어-red.svg" alt="한국어"></a>

<a id="english"></a>

## English

### 1. Overview
The look follows the colors and the layout of the AWS site: a dark navy header, an orange accent and white cards on a light gray page, with no gradients, glass effects or decorative emojis. All of it is one stylesheet of plain CSS with tokens as custom properties; there is no CSS framework and no component kit. Every screen has a light and a dark theme and a Korean and an English version, works at phone width and can be used with the keyboard.

### 2. Components
| Component | Path | Purpose |
|---|---|---|
| Stylesheet | `web/app/globals.css` | Tokens, the base rules, and one block per screen (header, hero, session row, session detail, list, agenda, What's New, map, chat window, footer) |
| Theme | `web/lib/theme.ts`, `web/components/theme-toggle.tsx` | The script that applies a stored theme before the first paint, and the switch that stores a choice |
| Header and footer | `web/components/site-header.tsx`, `web/components/site-footer.tsx` | The navy bands of every page: navigation, year and language links, the note that the site is unofficial, and the time of the last refresh |
| Home | `web/components/home/` | The week of the event, keynotes, personal picks, topics and the latest announcements |
| Session list | `web/components/sessions/` | The filter panel and the list in card and table form |
| Session detail | `web/components/detail/` | The video box, the tabs of the short summary and the write-up, the Markdown renderer and the side rail |
| Agenda and map | `web/components/agenda/`, `web/components/map/` | The days of a personal agenda, the drawn map of the venues and the route of a day |
| What's New | `web/components/whatsnew/` | The list with its period and category filters, and the page of one announcement in the wide layout of the session page |
| Chat window | `web/components/chat/` | The launcher labeled AI Chatbot and the window of the assistant |
| Mono font | `web/app/fonts/README.md`, `tools/fonts/subset_d2coding.py` | The two subset files of D2Coding served under the family name RI Mono, how they were built and the notices they carry |
| Prototype | `docs/design/prototype/README.md` | The source of the home and session detail mock-up the owner confirmed before the screens were built |

### 3. Key Decisions
- Colors, radii and the two font stacks are tokens on `:root`. Without a stored choice the page follows the system setting through a media query, and a stored choice sits in `data-theme` on the root element, so both paths use the same set of values.
- The body face is Pretendard from its npm package, loaded as the dynamic subset. The mono face for session codes, times and numbers is a subset of D2Coding that keeps Basic Latin and a few marks; D2Coding is a reserved font name, so the modified files carry the family name RI Mono.
- The page body is at most 1,200 pixels wide. Layouts with a side column (session detail, What's New detail) fall back to one column at 980 pixels, and the chat window fills the screen below 600 pixels.
- The focus ring is always visible for keyboard users, in the link color on light surfaces and in the accent color on the navy bands, and a skip link is the first stop of the keyboard on every page.
- State is never shown by color alone: a tight leg of a day's route is thicker and dashed, and an open group differs from a closed one by the direction of its chevron.
- The texts of the interface come from two files, one per language, with the same keys. Session titles stay in their original wording in both languages.
- Every page says in its footer that the site is an unofficial guide.

### 4. Code Pointers
- `web/app/globals.css`: the token block at the top and the two dark theme blocks after it
- `web/lib/theme.ts`: `THEME_SCRIPT`
- `web/lib/pwa.ts`: `THEME_COLOR` and `THEME_COLOR_DARK`, the colors of the browser bar
- `web/components/whatsnew/news-detail.tsx`: the wide layout of an announcement with its side column
- `web/lib/text/ko.ts`: the shape every text file follows

### 5. Cross-references
- Related modules: `web/CLAUDE.md`, `tools/CLAUDE.md`
- Related documents: `docs/superpowers/specs/2026-11-18-my-reinvent-design.md` (section 7), `docs/superpowers/plans/2026-11-18-stage3-screens.md`, `docs/superpowers/plans/2026-11-19-venue-map.md`, [frontend.md](frontend.md)
- Related ADRs: none yet
- Related runbooks: none

<a id="korean"></a>

## 한국어

### 1. 개요
화면의 모양은 AWS 사이트의 색과 구성을 따릅니다. 짙은 남색 머리, 주황 강조, 옅은 회색 바탕 위의 흰 카드를 쓰고 그라데이션, 유리 효과, 장식용 이모지는 쓰지 않습니다. 전부 순수 CSS 스타일시트 하나이고 토큰은 사용자 정의 속성입니다. CSS 프레임워크나 컴포넌트 키트는 없습니다. 모든 화면에 라이트와 다크 테마, 한국어와 영어 판이 있고 휴대폰 너비와 키보드 조작을 지원합니다.

### 2. 구성요소
| 구성요소 | 경로 | 목적 |
|---|---|---|
| 스타일시트 | `web/app/globals.css` | 토큰, 기본 규칙, 화면별 블록(머리, 히어로, 세션 행, 세션 상세, 목록, 일정, What's New, 지도, 대화 창, 바닥)이 있습니다 |
| 테마 | `web/lib/theme.ts`, `web/components/theme-toggle.tsx` | 저장한 테마를 첫 그리기 전에 적용하는 스크립트와, 선택을 저장하는 전환 버튼입니다 |
| 머리와 바닥 | `web/components/site-header.tsx`, `web/components/site-footer.tsx` | 모든 페이지의 남색 띠입니다. 내비게이션, 연도와 언어 링크, 비공식 사이트라는 안내, 마지막 갱신 시각을 둡니다 |
| 홈 | `web/components/home/` | 행사 주간, 키노트, 맞춤 추천, 주제, 최신 공지입니다 |
| 세션 목록 | `web/components/sessions/` | 필터 패널과 카드형, 표형 목록입니다 |
| 세션 상세 | `web/components/detail/` | 영상 상자, 간단한 요약과 상세 정리의 탭, Markdown 렌더러, 옆 칸입니다 |
| 일정과 지도 | `web/components/agenda/`, `web/components/map/` | 내 일정의 날짜별 구성, 행사장을 그린 지도, 하루 동선입니다 |
| What's New | `web/components/whatsnew/` | 기간과 분류 필터가 있는 목록과, 세션 화면과 같은 넓은 배치의 공지 화면입니다 |
| 대화 창 | `web/components/chat/` | AI Chatbot이라고 적힌 버튼과 AI 도우미의 창입니다 |
| 고정폭 글꼴 | `web/app/fonts/README.md`, `tools/fonts/subset_d2coding.py` | RI Mono라는 이름으로 내보내는 D2Coding 부분 글꼴 둘과, 만든 방법과, 파일에 담긴 고지입니다 |
| 시안 | `docs/design/prototype/README.md` | 화면을 만들기 전에 소유자가 확정한 홈과 세션 상세 시안의 원본입니다 |

### 3. 주요 결정
- 색, 모서리 반경, 글꼴 묶음 둘은 `:root`의 토큰입니다. 저장한 선택이 없으면 미디어 쿼리로 시스템 설정을 따르고 저장한 선택은 루트 요소의 `data-theme`에 둡니다. 두 경로가 같은 값 묶음을 씁니다.
- 본문 글꼴은 npm 패키지의 Pretendard이고 dynamic subset으로 받습니다. 세션 코드, 시간, 숫자에 쓰는 고정폭 글꼴은 Basic Latin과 기호 몇 개만 남긴 D2Coding 부분 글꼴입니다. D2Coding은 예약된 글꼴 이름이므로 수정한 파일은 RI Mono라는 이름을 씁니다.
- 페이지 본문의 폭은 최대 1,200픽셀입니다. 옆 칸이 있는 배치(세션 상세, What's New 상세)는 980픽셀에서 한 칸으로 바뀌고 대화 창은 600픽셀 아래에서 화면을 채웁니다.
- 초점 테두리는 키보드 사용자에게 항상 보입니다. 밝은 면에서는 링크 색, 남색 띠에서는 강조 색을 쓰고 건너뛰기 링크가 모든 페이지에서 키보드의 첫 정지점입니다.
- 상태를 색만으로 나타내지 않습니다. 하루 동선의 빠듯한 구간은 더 굵고 점선이며 열린 묶음과 닫힌 묶음은 화살표 방향으로 구별합니다.
- 화면 문구는 언어마다 하나씩 있는 파일 둘에서 오고 키가 같습니다. 세션 제목은 두 언어 모두 원문 그대로입니다.
- 모든 페이지는 바닥에서 비공식 안내 사이트임을 밝힙니다.

### 4. 코드 포인터
- `web/app/globals.css`: 맨 위의 토큰 블록과 그 뒤의 다크 테마 블록 둘
- `web/lib/theme.ts`: `THEME_SCRIPT`
- `web/lib/pwa.ts`: 브라우저 표시줄의 색인 `THEME_COLOR`와 `THEME_COLOR_DARK`
- `web/components/whatsnew/news-detail.tsx`: 옆 칸이 있는 공지 화면의 넓은 배치
- `web/lib/text/ko.ts`: 모든 문구 파일이 따르는 모양

### 5. 상호 참조
- 관련 모듈: `web/CLAUDE.md`, `tools/CLAUDE.md`
- 관련 문서: `docs/superpowers/specs/2026-11-18-my-reinvent-design.md`(7장), `docs/superpowers/plans/2026-11-18-stage3-screens.md`, `docs/superpowers/plans/2026-11-19-venue-map.md`, [frontend.md](frontend.md)
- 관련 ADR: 아직 없음
- 관련 런북: 없음
