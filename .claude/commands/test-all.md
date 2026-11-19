---
description: 이 저장소의 테스트(pytest, 사이트의 vitest와 타입 검사, 하니스)를 모두 돌리고 결과를 보고한다
allowed-tools: Read, Glob, Bash(uv run pytest:*), Bash(npm test --prefix web:*), Bash(npm run typecheck --prefix web:*), Bash(bash tests/run-all.sh:*)
---

# 전체 테스트

이 저장소의 테스트를 모두 돌린다. 여기 있는 명령은 AWS, 클러스터, 모델을 부르지 않는다.

## 1단계: 환경 확인

`.venv`와 `web/node_modules`가 있는지 본다. 없으면 `bash scripts/setup.sh`를 먼저 실행해야 한다고 알린다.

## 2단계: 테스트 실행

하나가 실패해도 나머지를 계속 돌려 전체 결과를 보고한다.

```bash
# Python: 수집기, 정규화, 글 생성, 자동 갱신, 셸 스크립트
uv run pytest -q

# 사이트: 화면, 계산, AI Chatbot
npm test --prefix web
npm run typecheck --prefix web

# 하니스: 훅, 설정, 비밀 검사, 문서의 구조와 경로
bash tests/run-all.sh
```

$ARGUMENTS가 있으면 그 묶음만 돌린다(`python`, `web`, `harness`). 하니스는 `bash tests/run-all.sh hooks`처럼 이름으로 고른다.

## 3단계: 보고

- 묶음마다 실행, 통과, 실패, 건너뜀 수
- 실패한 테스트의 파일 경로와 오류
- 돌리지 못한 묶음과 그 이유. 돌리지 않은 것을 통과로 적지 않는다

## 막혔을 때

### 하니스 테스트가 카운터 오류로 끝날 때
테스트 파일이 실행기의 변수(`TOTAL`, `PASSED` 등)를 덮어쓴 것이다. 그 파일의 변수 이름에 접두어를 붙인다.

### 하니스가 문서의 경로를 못 찾는다고 할 때
문서가 없는 파일을 가리키거나 파일을 옮긴 뒤 문서를 수정하지 않은 것이다. 검사를 느슨하게 하지 않고 문서를 수정한다.

### 화면 테스트만 실패할 때
`web/lib/text/ko.ts`와 `web/lib/text/en.ts`의 키가 어긋났는지 먼저 본다.
