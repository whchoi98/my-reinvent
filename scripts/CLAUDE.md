# scripts 모듈

## Role

이미지 빌드, 자료 올리기와 받기, 배포 확인, 로컬 미리보기, 그리고 작업 환경과 git 훅을 다루는 스크립트다. 버킷이나 이미지 저장소를 바꾸는 스크립트는 사용자의 승인을 받은 뒤에만 실행한다.

## Key Files

| 파일 | 내용 |
|---|---|
| `build-web.sh`, `build-pipeline.sh` | 웹 이미지와 갱신 작업 이미지를 만들어 ECR에 올리고 이미지 주소를 `.image` 파일에 쓴다 |
| `publish-data.sh` | 로컬 미러를 콘텐츠 버킷에 올린다. `public/`만 CloudFront가 내보낸다 |
| `pull-data.sh` | 버킷에서 받는다. `--cluster`는 갱신 작업이 쓰는 2026년 파일과 상태 파일만 받는다 |
| `push-captions.sh` | PC에서 받은 자막 묶음을 버킷의 받는 곳에 올린다 |
| `refresh-entrypoint.sh` | 갱신 작업 이미지의 진입점. 비밀을 읽어 환경 변수로 넘기고 `reinvent refresh`를 실행한다 |
| `verify-site.sh` | 배포된 사이트를 밖에서 확인한다 |
| `preview-web.sh`, `preview-site.mjs` | 빌드한 사이트와 로컬 자료를 배포된 사이트와 같은 경로와 응답 헤더로 띄운다 |
| `secret-scan.sh` | 커밋이 더하는 줄에서 키, 계정 식별자, 배포 주소를 찾는다. `pre-commit` 훅과 Claude Code 훅이 부른다 |
| `install-hooks.sh` | git 훅 둘(`commit-msg`, `pre-commit`)을 설치하고 이 환경의 값을 로컬 git 설정에 적어 둔다 |
| `setup.sh` | 도구 확인, 의존성 설치, 훅 설치. AWS와 클러스터를 건드리지 않는다 |

## Rules

- `build-web.sh`, `build-pipeline.sh`, `publish-data.sh`, `push-captions.sh`는 승인 없이 실행하지 않는다
- 올리기 전에 `pull-data.sh --cluster`로 갱신 작업이 쓴 파일을 받고, `aws s3 sync --dryrun`으로 올라갈 파일과 지워질 파일을 본다. 갱신 작업이 도는 동안에는 올리지 않는다
- 인자 없는 `pull-data.sh`는 새 장비용이다. 로컬에 올리지 않은 `raw/`나 `work/` 파일이 있으면 덮는다
- 스크립트는 값을 출력하지 않는다. 버킷 이름, 주소, 비밀은 Terraform 출력이나 환경 변수에서 읽고 화면에 찍지 않는다
- `secret-scan.sh`의 검사를 바꾸면 `tests/fixtures/`의 표본과 `bash tests/run-all.sh`를 함께 본다. 검사가 찾은 값은 출력하지 않고 검사의 이름만 말한다
- `setup.sh`와 `install-hooks.sh`는 AWS를 바꾸지 않는다. `install-hooks.sh`는 계정 ID와 Terraform 출력을 읽기만 한다
- 스크립트의 테스트는 `tests/`의 pytest에 있다(`test_publish_script.py`, `test_pipeline_scripts.py`, `test_push_captions.py`, `test_verify_site.py`)
