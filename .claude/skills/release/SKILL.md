---
name: release
description: 이 저장소의 변경을 CHANGELOG.md에 정리하고 버전을 매긴다. 릴리스, 버전 올리기, 변경 기록 정리를 요청받았을 때 쓴다. 지금은 태그가 없고 pyproject.toml과 web/package.json의 버전은 0.1.0이다.
---

# 릴리스

`CHANGELOG.md`의 `[Unreleased]`에 변경을 모아 두고 사용자가 릴리스를 요청할 때 버전을 매긴다. 사이트를 배포하는 일은 릴리스와 다른 일이고 `/deploy`가 다룬다.

## 순서

### 1. 사전 확인
- 작업 트리가 깨끗한지 본다: `git status`
- 테스트가 통과하는지 본다: `uv run pytest -q`, `npm test --prefix web`, `bash tests/run-all.sh`
- 문서가 코드와 맞는지 본다: `sync-docs` 스킬

### 2. 버전 정하기
- 태그가 없으면 첫 버전을 사용자에게 묻는다. 추측해서 정하지 않는다
- 태그가 있으면 Semantic Versioning으로 올린다. 호환되지 않는 변경은 major, 기능 추가는 minor, 수정은 patch다
- `pyproject.toml`과 `web/package.json`의 버전을 같은 값으로 맞춘다. `uv.lock`과 `web/package-lock.json`도 함께 바뀐다

### 3. CHANGELOG.md 갱신
- `[Unreleased]`의 항목을 `## [X.Y.Z] - YYYY-MM-DD` 아래로 옮기고 `[Unreleased]`는 비워 둔다
- English와 한국어 두 구역을 같은 구조로 수정한다. 분류 제목(`### Added` 등)은 두 구역 모두 영어다
- 영어 항목은 명령형 동사로 시작하고 한국어 항목은 명사형으로 끝낸다
- 아래쪽의 비교 링크를 새 버전에 맞춘다. 주소는 `git remote get-url origin`에서 읽고 지어내지 않는다

### 4. 태그
- 사용자가 요청할 때만 커밋하고 태그를 단다: `git tag -a vX.Y.Z -m "vX.Y.Z"`
- 원격은 공개 저장소다. 커밋과 태그의 push는 사용자가 요청할 때만 한다

## 주의
- 테스트 추가나 하니스 변경 같은 내부 변경은 CHANGELOG에 넣지 않는다
- 배포 상태나 건수를 추정으로 적지 않는다. 계획 문서에 적힌 사실만 쓴다
- CHANGELOG에도 계정 ID, 버킷 이름, 배포 주소를 적지 않는다
