# src 모듈

## Role

콘텐츠 파이프라인이다. 패키지는 `reinvent` 하나이고 명령은 `reinvent` CLI(`reinvent/cli.py`)로만 실행한다. 세션 카탈로그, YouTube 영상 정보, What's New를 모아 로컬 미러(`data/`)의 `raw/`에 두고, 세션 모델로 바꾼 뒤 한국어와 영어 글을 만들어 `work/`에 기록하고, 사이트가 읽는 JSON을 `public/`에 쓴다. 클러스터의 갱신 작업도 같은 코드의 `refresh` 명령을 돌린다.

## Key Files

| 파일 | 내용 |
|---|---|
| `reinvent/cli.py` | 명령 목록(`COMMANDS`)과 인자. 명령 하나가 함수 하나다 |
| `reinvent/config.py` | 설정 폴더, YouTube 키와 카탈로그 접근 값 읽기, 행사 일정, 리전, 생성에 쓰는 모델(`SONNET_MODEL`) |
| `reinvent/collectors/catalog.py`, `reinvent/collectors/youtube.py`, `reinvent/collectors/whatsnew.py`, `reinvent/collectors/thumbnails.py` | 세션 카탈로그, 영상 목록과 설명문, What's New, 영상 썸네일 수집기 |
| `reinvent/captions.py`, `reinvent/transcript.py` | PC에서 받은 자막 묶음 가져오기와 자막을 문단으로 바꾸기 |
| `reinvent/normalize/model.py` | 세션 모델(`Session`, `Video`, `Speaker`) |
| `reinvent/normalize/catalog.py`, `reinvent/normalize/youtube.py`, `reinvent/normalize/whatsnew.py` | 원본을 모델로 바꾸는 규칙. What's New의 공개 id는 소문자다 |
| `reinvent/normalize/publish.py`, `reinvent/normalize/labels.py` | 목록 파일, 세션 상세 파일, 분류 이름을 `public/`에 쓴다 |
| `reinvent/generate/bedrock.py`, `reinvent/generate/batch.py` | Bedrock 호출(JSON 답)과 묶음 실행. 연속 실패가 한도를 넘으면 멈춘다 |
| `reinvent/generate/abstracts.py`, `reinvent/generate/whatsnew.py`, `reinvent/generate/insights.py` | 세션 요약, What's New의 한국어 제목과 요약, 공지별 정리. 저마다 버전 상수와 검증이 있다 |
| `reinvent/generate/facts.py`, `reinvent/generate/writeup.py`, `reinvent/generate/sessions.py`, `reinvent/generate/session_prompt.py` | 세션 글: 사실 뽑기, 글 쓰기와 검증, 세션별 실행 |
| `reinvent/generate/style.py`, `reinvent/generate/store.py` | 글의 형식 검사와 생성 기록의 키와 입력 해시 |
| `reinvent/store.py`, `reinvent/mirror.py` | 로컬 미러 읽고 쓰기, 버킷과 맞추기(`aws s3 sync`) |
| `reinvent/refresh.py` | 자동 갱신: What's New, 카탈로그, 영상 단계와 한도, 상태 파일, 올리기 |
| `reinvent/text.py`, `reinvent/slug.py`, `reinvent/errors.py` | 글 다듬기, 주소용 이름, 의도한 오류의 기반 클래스 |

## Rules

- 모든 글 생성은 `config.py`의 `SONNET_MODEL`(Sonnet 5.5)을 쓴다. 다른 모델을 넣지 않는다
- 세션 제목은 번역하지 않는다. 생성한 글이 원문에 없는 숫자, 날짜, 주소를 쓰면 검증이 떨어뜨리고, 떨어진 답은 `work/rejected/`에만 남긴다
- 프롬프트를 바꾸면 그 생성기의 버전 상수를 올려야 기존 기록이 다시 만들어진다. 다시 만드는 일은 돈이 들므로 사용자의 승인을 받는다
- What's New 수집은 태그로 거르지 않고 날짜로 자르며, 쪽 크기를 바꿔 두 번 훑는다. 한 번만 훑으면 같은 분에 올라온 공지가 빠질 수 있다
- YouTube의 봇 확인을 우회하지 않는다. 자막은 `import-captions`로만 들어온다
- 키와 접근 값은 `config.py`가 환경 변수나 `~/.config/my-reinvent/`에서 읽는다. 값을 출력하거나 오류 문구에 넣지 않는다
- 공개 파일의 경로나 필드를 바꾸면 `web/lib/`의 읽는 쪽과 `docs/api-reference.md`를 함께 수정한다
- 테스트는 `tests/`에 있고 네트워크와 AWS를 부르지 않는다. `uv run pytest -q`
