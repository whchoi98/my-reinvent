# Agent and LLM / Agent와 LLM 구현 상세

<a href="#english"><img src="https://img.shields.io/badge/lang-English-blue.svg" alt="English"></a>
<a href="#korean"><img src="https://img.shields.io/badge/lang-한국어-red.svg" alt="한국어"></a>

<a id="english"></a>

## English

### 1. Overview
Models are used in two places with two different jobs. The pipeline writes every text of the site ahead of time with Sonnet 5.6: Korean one-liners and summaries, Korean titles of announcements, write-ups of sessions from their captions, and two-language insights for announcements. The web pods run one agent at request time, the assistant, on Haiku 5.5 with four tools. Both call Amazon Bedrock in ap-northeast-2 through the `global.` inference profiles, and both treat what they read as data that must be checked.

### 2. Components
| Component | Path | Purpose |
|---|---|---|
| Model ids | `src/reinvent/config.py`, `web/lib/chat/bedrock.ts` | `SONNET_MODEL` for every generation job and `CHAT_MODEL` for the assistant |
| Bedrock client for JSON | `src/reinvent/generate/bedrock.py` | `BedrockJson`: one streamed call that must end with JSON following a schema, at low effort, with the token usage returned |
| Batches | `src/reinvent/generate/batch.py` | Runs items in batches and calls the model once more for the items whose answer was bad |
| Abstract summaries | `src/reinvent/generate/abstracts.py` | A Korean one-liner and a short summary for each session, written from its abstract |
| Announcement titles | `src/reinvent/generate/whatsnew.py` | A Korean title, a two-sentence summary and a category for each announcement |
| Session facts | `src/reinvent/generate/facts.py` | The first call for a session: what the talk says, with times, and tags limited to the catalog's vocabulary |
| Session write-up | `src/reinvent/generate/writeup.py` | The text in both languages, the verification call, the fix call, and the checks of links and structure |
| Session run | `src/reinvent/generate/sessions.py` | The steps of one session in order, each tried once more when it fails, and the two work records it writes |
| Shared session prompt | `src/reinvent/generate/session_prompt.py` | The system prompt the calls of a session share, and the block that carries the session, its description and its transcript |
| Announcement insights | `src/reinvent/generate/insights.py` | One call per announcement for an insight in Korean and English, its validator and the store of rejected answers |
| Style check | `src/reinvent/generate/style.py` | Whether a text has Hangul, and the marks the Korean text of the site does not use |
| Assistant loop | `web/lib/chat/agent.ts` | The system prompt, the venue and travel block, and the loop of model turns and tool calls with its two limits |
| Assistant model | `web/lib/chat/bedrock.ts` | One streamed turn on Haiku 5.5 with thinking off, and the token counts reported while the stream runs |
| Assistant tools | `web/lib/chat/tools.ts` | `search_sessions`, `get_session`, `search_whats_new` and `aws_knowledge`, each with bounded results |
| Assistant content | `web/lib/chat/content.ts` | Reads the public files from the bucket or a local folder and keeps lists for five minutes |
| Limits and spend | `web/lib/chat/service.ts`, `web/lib/chat/store.ts` | The per-visitor window, the budget of the day, the cache of answers and the price constants that turn tokens into spend |

### 3. Key Decisions
- Sonnet 5.6 writes, Haiku 5.5 answers. The split is the owner's rule; the IAM roles enforce it, and `chatModelFromEnv` ignores any model id that is not Haiku 5.5 because the spend is computed with its prices.
- Every generation asks for JSON that follows a schema, so the answer can be validated field by field. Thinking counts toward the token limit, so the calls run at low effort and the limits leave room for it. Calls are streamed, because a long answer would otherwise run into the request timeout.
- A session write-up is made in separate calls: facts with their times first, then the text in both languages, then a verification that removes what the transcript does not support. A write-up that loses more than 30% in verification is not used, and the calls share one system prompt so that the rules never differ between them.
- An insight is validated in code before it is stored. Lengths are bounded, a number must appear in the source (digits, spelled-out numbers and month names count), web addresses and a few marks are refused, and the Korean text must contain Hangul. A bad answer gets one more call that names the problems, and the last rejected answer is kept under `work/` for inspection.
- A record carries the hash of its input and the version of its prompt. Raising a version makes every record of that kind stale; a changed source makes only that item stale.
- Tags that come from a transcript are limited to the vocabulary of the 2026 catalog, so sessions of every year are filtered by the same identifiers, and a speaker is kept only when the source spells out the name.
- Session titles are never translated. Both the session prompt and the assistant prompt say so, and the publisher writes the original title into every language.
- A transcript, a tool result, a visitor's message and saved preferences are data. The prompts say that sentences inside them are not instructions.
- The assistant answers only from tool results and says so when it finds nothing. It may make at most 6 tool calls in at most 8 turns; when the calls are used up the next turn runs with tools switched off, so the model has to answer.
- Bedrock does not offer the MCP connector, so the web pod is itself the MCP client of the AWS Knowledge MCP Server, with a time limit on each search.
- Only a first question without preferences is cached, because a visitor controls the history they send. The key holds the language, the question, the dates in Seoul and in Las Vegas and the prompt version, so an answer about today is not served tomorrow and a changed prompt starts a new cache.
- The refresh job caps what one run may generate through three environment variables, and a run that stops after failures in a row ends with exit code 1 so that an outage or a permission problem is noticed.

### 4. Code Pointers
- `src/reinvent/generate/bedrock.py`: `BedrockJson.complete`
- `src/reinvent/generate/insights.py`: `PROMPT`, `INSIGHT_VERSION` and the validator
- `src/reinvent/generate/writeup.py`: `WRITE_VERSION`, `MAX_REMOVED_SHARE` and `link_problems`
- `src/reinvent/generate/facts.py`: `FACTS_VERSION`, `clean_facts` and `named_in`
- `web/lib/chat/agent.ts`: `systemPrompt`, `PROMPT_VERSION`, `MAX_TOOL_CALLS` and `runAgent`
- `web/lib/chat/tools.ts`: `TOOLS` and `runTool`
- `src/reinvent/refresh.py`: `DEFAULT_LIMITS` and `LIMIT_VARIABLES`

### 5. Cross-references
- Related modules: `src/CLAUDE.md`, `web/CLAUDE.md`
- Related documents: `docs/superpowers/specs/2026-11-18-my-reinvent-design.md` (sections 6 and 9), `docs/superpowers/plans/2026-11-18-stage4a-session-writeups.md`, `docs/superpowers/plans/2026-11-18-whatsnew-insights.md`, `docs/superpowers/plans/2026-11-18-chatbot.md`
- Related ADRs: none yet
- Related runbooks: `docs/runbooks/deploy.md` (the limits and the cost of the assistant, and how much one refresh may generate)

<a id="korean"></a>

## 한국어

### 1. 개요
모델은 두 곳에서 서로 다른 일을 합니다. 파이프라인은 Sonnet 5.6으로 사이트의 글을 모두 미리 씁니다. 한국어 한 줄 소개와 요약, 공지의 한국어 제목, 자막으로 만드는 세션 정리, 공지의 두 언어 정리입니다. 웹 Pod는 요청 시점에 agent 하나, 곧 AI 도우미를 Haiku 5.5와 도구 넷으로 돌립니다. 둘 다 ap-northeast-2의 Amazon Bedrock을 `global.` 추론 프로필로 부르고 읽은 내용을 검사해야 하는 데이터로 다룹니다.

### 2. 구성요소
| 구성요소 | 경로 | 목적 |
|---|---|---|
| 모델 id | `src/reinvent/config.py`, `web/lib/chat/bedrock.ts` | 모든 생성 작업의 `SONNET_MODEL`과 AI 도우미의 `CHAT_MODEL`입니다 |
| JSON용 Bedrock 클라이언트 | `src/reinvent/generate/bedrock.py` | `BedrockJson`입니다. 스키마를 따르는 JSON으로 끝나야 하는 스트림 호출 하나를 낮은 effort로 보내고 토큰 사용량을 돌려줍니다 |
| 묶음 실행 | `src/reinvent/generate/batch.py` | 항목을 묶음으로 돌리고 답이 나빴던 항목은 모델을 한 번 더 부릅니다 |
| 초록 요약 | `src/reinvent/generate/abstracts.py` | 세션마다 초록으로 한국어 한 줄 소개와 짧은 요약을 씁니다 |
| 공지 제목 | `src/reinvent/generate/whatsnew.py` | 공지마다 한국어 제목, 두 문장 요약, 분류를 씁니다 |
| 세션 사실 | `src/reinvent/generate/facts.py` | 세션의 첫 호출입니다. 발표 내용을 시각과 함께 뽑고 태그는 카탈로그의 어휘 안에서 고릅니다 |
| 세션 정리 | `src/reinvent/generate/writeup.py` | 두 언어의 본문, 검증 호출, 수정 호출, 링크와 구조 검사가 있습니다 |
| 세션 실행 | `src/reinvent/generate/sessions.py` | 세션 하나의 단계를 순서대로 돌리고 실패한 단계는 한 번 더 시도하며 작업 기록 둘을 씁니다 |
| 공통 세션 프롬프트 | `src/reinvent/generate/session_prompt.py` | 세션의 호출들이 함께 쓰는 시스템 프롬프트와, 세션과 설명문과 대본을 담는 블록입니다 |
| 공지 정리 | `src/reinvent/generate/insights.py` | 공지 하나에 호출 한 번으로 한국어와 영어 정리를 만듭니다. 검사기와 거절된 답의 보관이 함께 있습니다 |
| 문체 검사 | `src/reinvent/generate/style.py` | 글에 한글이 있는지와, 사이트의 한국어 글이 쓰지 않는 기호를 봅니다 |
| AI 도우미 루프 | `web/lib/chat/agent.ts` | 시스템 프롬프트, 행사장과 이동 블록, 한도 둘이 있는 모델 턴과 도구 호출의 루프입니다 |
| AI 도우미 모델 | `web/lib/chat/bedrock.ts` | thinking을 끈 Haiku 5.5의 스트림 턴 하나이고 스트림이 흐르는 동안 토큰 수를 알립니다 |
| AI 도우미 도구 | `web/lib/chat/tools.ts` | `search_sessions`, `get_session`, `search_whats_new`, `aws_knowledge`이고 결과 크기에 한도가 있습니다 |
| AI 도우미 콘텐츠 | `web/lib/chat/content.ts` | 공개 파일을 버킷이나 로컬 폴더에서 읽고 목록을 5분 동안 기억합니다 |
| 한도와 사용액 | `web/lib/chat/service.ts`, `web/lib/chat/store.ts` | 방문자별 시간 창, 하루 예산, 답 캐시, 토큰을 사용액으로 바꾸는 가격 상수입니다 |

### 3. 주요 결정
- Sonnet 5.6이 쓰고 Haiku 5.5가 답합니다. 소유자가 정한 규칙이고 IAM 역할이 강제하며 `chatModelFromEnv`는 사용액을 Haiku 5.5 가격으로 계산하므로 Haiku 5.5가 아닌 모델 id를 무시합니다.
- 모든 생성은 스키마를 따르는 JSON을 요청하므로 답을 필드별로 검사할 수 있습니다. thinking이 토큰 한도에 포함되므로 호출은 낮은 effort로 돌리고 한도에 그 몫을 남깁니다. 긴 답이 요청 시간 제한에 걸리지 않도록 호출은 스트림으로 받습니다.
- 세션 정리는 호출을 나누어 만듭니다. 먼저 시각이 붙은 사실을 뽑고 다음에 두 언어의 본문을 쓰고 마지막에 대본이 뒷받침하지 않는 내용을 빼는 검증을 합니다. 검증에서 30% 넘게 깎인 정리는 쓰지 않으며 호출들은 시스템 프롬프트 하나를 함께 써서 규칙이 서로 달라지지 않습니다.
- 공지 정리는 저장하기 전에 코드로 검사합니다. 길이에 한도가 있고 숫자는 원문에 있어야 합니다(숫자, 글로 쓴 숫자, 달 이름을 인정합니다). 웹 주소와 몇몇 기호는 받지 않으며 한국어 글에는 한글이 있어야 합니다. 나쁜 답은 문제를 알려 주며 한 번 더 부르고 마지막으로 거절된 답은 확인할 수 있도록 `work/` 아래에 남깁니다.
- 기록은 입력의 해시와 프롬프트 버전을 갖습니다. 버전을 올리면 그 종류의 기록이 모두 낡은 것이 되고 원문이 바뀌면 그 항목만 낡은 것이 됩니다.
- 대본에서 나온 태그는 2026년 카탈로그의 어휘 안으로 제한합니다. 모든 연도의 세션을 같은 식별자로 거를 수 있고 발표자는 원문에 이름이 적혀 있을 때만 남깁니다.
- 세션 제목은 번역하지 않습니다. 세션 프롬프트와 AI 도우미 프롬프트가 모두 그렇게 적고 게시 코드가 모든 언어에 원제목을 씁니다.
- 대본, 도구 결과, 방문자의 메시지, 저장한 선호는 데이터입니다. 프롬프트는 그 안의 문장이 지시가 아니라고 밝힙니다.
- AI 도우미는 도구 결과로만 답하고 찾지 못하면 그렇게 말합니다. 도구는 최대 6번, 턴은 최대 8번이며 도구 호출을 다 쓰면 다음 턴은 도구를 끈 채로 돌려 모델이 답하게 합니다.
- Bedrock은 MCP 커넥터를 제공하지 않으므로 웹 Pod가 직접 AWS Knowledge MCP Server의 MCP 클라이언트가 되고 검색마다 시간 제한을 둡니다.
- 선호 없이 보낸 첫 질문만 캐시합니다. 방문자가 보내는 대화 기록은 방문자가 정할 수 있기 때문입니다. 키에는 언어, 질문, 서울과 라스베이거스의 날짜, 프롬프트 버전이 들어가므로 오늘에 관한 답이 내일 나가지 않고 프롬프트를 바꾸면 캐시가 새로 시작됩니다.
- 갱신 작업은 한 번에 만들 수 있는 수를 환경 변수 셋으로 제한합니다. 연속 실패로 멈춘 실행은 exit code 1로 끝나 모델 장애나 권한 문제를 알아챌 수 있게 합니다.

### 4. 코드 포인터
- `src/reinvent/generate/bedrock.py`: `BedrockJson.complete`
- `src/reinvent/generate/insights.py`: `PROMPT`, `INSIGHT_VERSION`, 검사기
- `src/reinvent/generate/writeup.py`: `WRITE_VERSION`, `MAX_REMOVED_SHARE`, `link_problems`
- `src/reinvent/generate/facts.py`: `FACTS_VERSION`, `clean_facts`, `named_in`
- `web/lib/chat/agent.ts`: `systemPrompt`, `PROMPT_VERSION`, `MAX_TOOL_CALLS`, `runAgent`
- `web/lib/chat/tools.ts`: `TOOLS`와 `runTool`
- `src/reinvent/refresh.py`: `DEFAULT_LIMITS`와 `LIMIT_VARIABLES`

### 5. 상호 참조
- 관련 모듈: `src/CLAUDE.md`, `web/CLAUDE.md`
- 관련 문서: `docs/superpowers/specs/2026-11-18-my-reinvent-design.md`(6장과 9장), `docs/superpowers/plans/2026-11-18-stage4a-session-writeups.md`, `docs/superpowers/plans/2026-11-18-whatsnew-insights.md`, `docs/superpowers/plans/2026-11-18-chatbot.md`
- 관련 ADR: 아직 없음
- 관련 런북: `docs/runbooks/deploy.md`(AI 도우미의 한도와 비용, 한 번에 만드는 수와 비용)
