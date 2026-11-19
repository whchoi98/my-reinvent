# tests 모듈

## Role

파이프라인과 스크립트의 pytest, 그리고 하니스 테스트다. 사이트의 테스트는 여기가 아니라 `web/`의 소스 옆에 있다. 하니스 테스트(`run-all.sh`)는 Claude Code 훅, 비밀 검사, 프로젝트와 문서의 구조를 확인한다.

## Key Files

| 파일 | 내용 |
|---|---|
| `test_collect_catalog.py`, `test_collect_youtube.py`, `test_collect_whatsnew.py`, `test_collect_thumbnails.py` | 수집기 |
| `test_normalize_catalog.py`, `test_normalize_youtube.py`, `test_normalize_whatsnew.py`, `test_publish.py`, `test_labels.py` | 정규화와 공개 파일 |
| `test_generate_abstracts.py`, `test_generate_whatsnew.py`, `test_generate_insights.py`, `test_generate_facts.py`, `test_generate_writeup.py`, `test_generate_sessions.py` | 글 생성과 검증. 모델은 가짜로 바꾼다 |
| `test_refresh.py`, `test_mirror.py`, `test_cli.py` | 자동 갱신, 버킷과 맞추기, CLI |
| `test_publish_script.py`, `test_publish_shrink.py`, `test_pipeline_scripts.py`, `test_push_captions.py`, `test_pc_collect_script.py`, `test_verify_site.py` | 셸 스크립트. 가짜 `aws`와 임시 폴더로 돌린다 |
| `session_samples.py` | 테스트가 함께 쓰는 세션 표본 |
| `run-all.sh` | 하니스 테스트의 실행기. `hooks/`와 `structure/`의 파일을 읽어 돌린다 |
| `hooks/test-hooks.sh`, `hooks/test-secret-patterns.sh` | 훅의 등록과 동작, 비밀 검사의 표본 |
| `structure/test-project-structure.sh` | 파일과 문서의 구조, 문서가 적은 경로, 식별자가 없는지 |
| `fixtures/secret-samples.txt`, `fixtures/false-positives.txt` | 검사가 막아야 하는 표본과 통과시켜야 하는 표본 |

## Rules

- 테스트는 네트워크, AWS, 클러스터를 부르지 않는다. 모델과 `aws` 명령은 가짜로 바꾼다
- 표본에 실제 계정 ID, 주소, 키를 쓰지 않는다. 계정 ID가 필요하면 `123456789012`를 쓴다
- 비밀 표본은 파일 안에서 값을 나눠 적고 테스트가 이어 붙인다. 그래야 표본 파일 자체가 검사에 걸리지 않는다
- 하니스 테스트 파일의 변수와 함수 이름에는 접두어를 붙인다(`HK_`, `SP_`, `ST_`). 실행기의 `TOTAL`, `PASSED`, `FAILED`를 덮으면 결과가 조용히 틀린다
- 하니스에 검사를 더하면 그 검사가 지키는 것을 한 번 망가뜨려 실패하는지 본다
- 실행: `uv run pytest -q`, `bash tests/run-all.sh`. 사이트는 `npm test --prefix web`
