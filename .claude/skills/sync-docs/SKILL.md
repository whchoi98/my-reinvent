---
name: sync-docs
description: 이 저장소의 문서(루트와 모듈의 CLAUDE.md, docs/architecture.md, docs/reference/, docs/api-reference.md, docs/onboarding.md, README)를 지금 코드와 맞추고 CLAUDE.md의 품질을 점수로 낸다. 코드를 크게 바꾼 뒤나 문서를 맞춰 달라는 요청에 쓴다.
---

# 문서 동기화

문서를 지금 코드와 맞춘다. 설계의 원본은 `docs/superpowers/specs/`의 문서, 실행 결과의 원본은 `docs/superpowers/plans/`의 문서, 작업 규칙의 원본은 루트 `CLAUDE.md`다. 같은 내용을 다른 문서에 옮겨 적지 않고 가리키기만 한다.

## 할 일

### 1. CLAUDE.md 품질 평가
루트와 모듈의 CLAUDE.md를 각각 0에서 100으로 평가한다.
- 명령과 작업 흐름 (20점)
- 구조 설명의 정확성 (20점)
- 모호하지 않은 규칙 (20점)
- 관례와 주의할 점 (20점)
- 지금 코드와 맞는지 (20점)

### 2. 루트 CLAUDE.md
- Tech Stack이 `pyproject.toml`, `web/package.json`과 맞는지 본다
- Key Commands의 명령이 실제로 있는지 본다(`uv run reinvent --help`, 스크립트의 첫 주석)
- `<!-- AUTO-MANAGED:references -->` 구역이 `docs/reference/`의 파일 목록과 같은지 본다

### 3. 모듈 CLAUDE.md
- `src`, `web`, `infra`, `k8s`, `scripts`, `tools`, `tests`에 CLAUDE.md가 있는지, Key Files가 실제 파일과 맞는지 본다
- 모듈마다 `git ls-files <모듈>`의 파일 이름 가운데 그 모듈의 CLAUDE.md가 적지 않은 것을 찾는다. 하니스는 적힌 경로가 있는지만 보고, 새 파일이 적혔는지는 보지 않는다
- 새 최상위 소스 디렉터리가 생겼으면 CLAUDE.md를 만들고 `.claude/hooks/check-doc-sync.sh`의 `SOURCE_ROOTS`에 넣는다

### 4. docs/architecture.md
- 구성 요소, Mermaid 그림, Infrastructure 표가 `infra/terraform/`의 스택 넷과 코드에 맞는지 본다
- English와 한국어 구역의 구조, 표, 그림이 같은지 본다. 그림은 두 구역에 같은 것을 넣고 영어로만 쓴다

### 5. docs/reference/와 docs/api-reference.md
- 층마다 적은 경로가 실제로 있는지 본다(`bash tests/run-all.sh structure`가 검사한다)
- `docs/api-reference.md`의 경로, 상태 코드, 필드가 `web/app/api/chat/route.ts`와 그 테스트, 공개 파일을 쓰는 `src/reinvent/normalize/publish.py`에 맞는지 본다
- 새 층이 생겼으면 `/project-init:add-reference-doc <layer>`로 더하고 `docs/reference/INDEX.md`를 수정한다

### 6. README와 CHANGELOG
- README의 두 언어 구역이 같은 구조인지, 명령과 환경 변수 표가 실제와 맞는지 본다
- 사용자가 알아챌 변경이 `CHANGELOG.md`의 `[Unreleased]`에 있는지 본다

### 7. 보고
```
## 문서 동기화 보고

### 품질 점수
| 파일 | 점수 | 메모 |
|---|---|---|

### 수정한 것
- <파일>: <무엇을>

### 사용자 확인이 필요한 것
- <코드와 문서가 다른데 어느 쪽이 맞는지 알 수 없는 항목>
```

## 주의
- 한국어 문서에 엠대시, 가운데점, 화살표로 관계를 나타내지 않는다. 세션 제목은 번역하지 않는다
- 계정 ID, ARN, 버킷 이름, 배포 주소, 키를 문서에 적지 않는다. 배포된 곳은 "공개 주소"라고만 쓴다
- 설계 문서(`docs/superpowers/specs/`)의 결정을 바꾸는 수정은 하지 않는다. 코드와 다르면 어느 쪽이 맞는지 사용자에게 묻는다
- 클라우드와 클러스터를 부르지 않는다. 파일만 읽는다
