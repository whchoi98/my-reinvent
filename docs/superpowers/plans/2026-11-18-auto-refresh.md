# 하루 네 번 자동 갱신과 2026 자막 수집 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 2026년의 What's New, 세션 일정, re:Invent 영상을 하루 네 번 확인해 사이트에 반영한다. 새 영상의 자막은 사용자의 PC에서 받도록 스크립트를 제공하고, 받은 자막은 다음 갱신 때 서버가 가져간다.

**Architecture:** `reinvent refresh`가 한 번의 갱신을 맡는다. 버킷에서 필요한 파일만 내려받고, 세 단계(What's New, 일정, 영상)를 서로 독립으로 돌리고, 성공한 단계의 결과만 버킷에 올린 뒤 `public/data/status.json`에 결과를 적는다. 이 명령을 담은 이미지를 `reinvent` 네임스페이스의 CronJob이 하루 네 번 실행한다. PC 도구는 사이트가 공개하는 "자막이 필요한 영상" 목록을 받아 자막을 받고, AWS CLI가 있으면 버킷의 받는 곳으로 올린다.

**Tech Stack:** Python 3.12(uv, pytest), AWS CLI(`aws s3 sync`), Docker(arm64), Terraform, Kubernetes CronJob, EKS Pod Identity, Secrets Manager, bash와 PowerShell, Next.js(바닥글의 갱신 시각).

**Spec:** `docs/superpowers/specs/2026-11-18-my-reinvent-design.md` 5절(수집 주기), 10절(워크로드, 권한), 13절의 6단계. 사용자가 2026-11-18에 준 지시: What's New 2026과 2026 일정은 하루 4회 확인해 반영한다, 2026 영상은 하루 4회 업로드와 자막을 확인하고 자막을 받는 스크립트를 제공한다(PC에서 2025년처럼 수집).

## 이 계획에 넣지 않는 것

- 2026 영상을 2026 세션에 연결하고 영상의 상세 정리를 만드는 일. 영상이 올라오기 시작해야 실제 제목으로 연결 규칙을 확인할 수 있다. 이 계획은 영상 목록과 자막을 버킷에 모으는 데까지 한다. 다음 계획에서 다룬다.
- 2025년 자료의 갱신. 2025년은 바뀌지 않으므로 로컬에서 한 번 만든 것을 그대로 쓴다.

## Global Constraints

- 갱신은 2026년 자료만 쓴다. 버킷의 `public/data/2025/`, `public/data/whatsnew/2025*`, `public/img/`를 지우거나 덮어쓰지 않는다. 삭제를 동반한 올리기는 `public/data/2026/`과 `public/data/whatsnew/2026/` 안에서만 한다.
- 한 단계의 실패가 다른 단계를 막지 않는다. 실패한 단계의 결과는 올리지 않는다. 이전에 공개한 내용이 그대로 남는다.
- 원본의 건수가 직전 갱신의 90%보다 적으면 그 단계는 실패로 끝내고 올리지 않는다(원본이 깨졌을 때 사이트를 줄이지 않기 위해서다).
- 한 번의 갱신에서 만드는 글의 수에 상한을 둔다: 공지 정리 150건, 공지 제목과 요약 300건, 세션 초록 요약 400건. 넘는 것은 다음 갱신이 이어서 한다.
- 생성 모델은 Sonnet 5.5뿐이다.
- YouTube 키와 카탈로그 접근 값은 Secrets Manager의 비밀 하나에 두고, 저장소, 이미지, 매니페스트, 로그, Terraform 상태에 넣지 않는다. 값을 출력하는 명령을 쓰지 않는다.
- 이 EC2와 클러스터에서 YouTube의 영상별 요청(자막)을 하지 않는다. 자막은 PC가 받는다.
- 공유 클러스터에서는 `reinvent` 네임스페이스의 객체와 서비스 계정 `pipeline`의 Pod Identity 연결만 만든다.
- 계정 ID, ARN, 버킷과 비밀의 이름, 배포 주소를 저장소에 적지 않는다. 배포 값은 Terraform 출력에서 읽어 넣는다.
- 구현자는 배포하지 않고, `terraform apply`와 `plan -out`을 돌리지 않고, 실제 `aws`와 `kubectl` 호출을 하지 않는다. 테스트는 가짜 실행 파일과 가짜 객체를 쓴다. `data/`를 건드리지 않는다.
- 코드, 주석, 커밋 메시지는 영어, 문서와 PC 도구의 안내문은 한국어다. 커밋 메시지 끝에 `Claude-Session: <session-url>` 줄을 둔다.

## 시험으로 확인한 값 (2026-11-18)

- 채널에는 아직 2026 re:Invent 재생목록이 없다. `collect_videos`는 그때 `CollectError`를 낸다. 갱신에서는 이것을 실패가 아니라 "아직 없음"으로 다뤄야 한다.
- 카탈로그 스냅샷 하나는 28MB다. 하루 네 번 받아도 그날의 파일 하나를 덮어쓰게 한다.
- 2025 자막 1,027개가 127MB였다. 2026도 비슷하다고 보면 갱신 때마다 자막 폴더를 내려받아도 부담이 없다(같은 리전).
- What's New 2026은 10월부터 지금까지 450건이고 하루에 5~40건이 늘어난다. 정리 한 건은 약 0.022달러다.
- `reinvent` NodePool의 노드에는 테인트 `my-reinvent/web`이 있다. 클러스터의 Pod Identity 에이전트는 모든 노드에서 돈다.

## 약속

`reinvent refresh --year 2026 [--steps whatsnew,catalog,videos] [--no-push]`

| 단계 | 하는 일 | 작업 기록(건수 확인을 통과했으면 실패해도 올림) | 원본과 공개 파일(성공했을 때만 올림) |
|---|---|---|---|
| `whatsnew` | `collect-whatsnew`, 건수 확인, `generate-whatsnew`(300건까지), `generate-insights`(150건까지), `build-whatsnew`, 정리 수 확인 | `work/whatsnew/<연도>.json`, `work/insights/<연도>/`, `work/rejected/insights/<연도>/` | `raw/whatsnew/<연도>.json`, `public/data/whatsnew/<연도>.json`, `public/data/whatsnew/<연도>/`(삭제 포함) |
| `catalog` | `collect-catalog`(그날 파일을 덮어씀), 건수 확인, `generate-abstracts`(400건까지), `build` | `work/abstract/<연도>/` | `raw/catalog/<연도>/`의 새 파일, `public/data/<연도>/`(삭제 포함, `captions-needed.txt`는 삭제에서 제외) |
| `videos` | `collect-youtube`(재생목록이 없거나 재생목록에 영상이 없으면 "아직 없음"), 받는 곳의 자막 가져오기, 자막이 필요한 영상 목록 쓰기 | 없음 | `raw/youtube/<연도>/`, `public/data/<연도>/captions-needed.txt` |

작업 기록은 돈을 내고 만든 글이다. 단계가 건수 확인을 통과했으면 그 뒤에 한국어 확인, 정리 수 확인, 빌드에서 실패해도 작업 기록은 올려서 다음 갱신이 같은 글을 다시 만들지 않게 한다. 작업 기록을 먼저 올리고 원본과 공개 파일은 그다음에 올린다. 작업 기록 하나를 올리지 못하면 그 단계는 실패로 적고 나머지 작업 기록은 계속 올린다.

정리 수 확인: 빌드한 뒤 정리가 있는 공지의 수가 직전 갱신의 `insights`의 90%보다 적으면 그 단계는 실패로 끝나고 공개 파일을 올리지 않는다. 상태 파일에 `insights`가 없으면 버킷의 `public/data/whatsnew/<연도>.json`에서 정리가 있는 공지의 수를 센다(프롬프트 버전이 바뀌어 모든 정리가 낡은 것이 되었을 때 사이트의 정리를 한꺼번에 지우지 않기 위해서다).

공지 정리가 끝내 실패한 공지는 `work/rejected/insights/<연도>/<ID>.json`을 남긴다(거절된 답이 있으면 그 답, 없으면 `{"failed": "<이유 200자>"}`). 이 파일이 있는 공지는 다음 갱신의 대기열에서 다른 공지 뒤로 간다. 성공하면 파일을 지운다.

버킷의 받는 곳: `inbox/captions/<연도>/<영상 ID>.<언어>.json3`.

`public/data/<연도>/captions-needed.txt`: 자막이 아직 저장되지 않은 영상의 주소가 한 줄에 하나씩 있다(`https://www.youtube.com/watch?v=<ID>`). 영상이 없으면 빈 파일이다.

`public/data/status.json`:

```json
{
  "updatedAt": "2026-11-19T00:05:41+00:00",
  "steps": {
    "whatsnew": { "ok": true, "at": "…", "total": 452, "added": 2, "insights": 452 },
    "catalog": { "ok": true, "at": "…", "sessions": 1975, "added": 3, "removed": 1, "changed": 12 },
    "videos": { "ok": true, "at": "…", "videos": 0, "captions": 0, "pending": 0, "note": "no playlist yet" }
  }
}
```

`videos`의 `note`는 재생목록이 없으면 `"no playlist yet"`, 재생목록은 있지만 영상이 없으면 `"no video yet"`이다.

실패한 단계는 `{ "ok": false, "at": "…", "error": "<오류 종류>: <200자 이내>" }`이고, 직전 갱신의 건수는 `previous` 칸에 그대로 옮겨 다음 갱신의 건수 확인에 쓴다. 성공한 단계와 실패한 단계 모두 `failed`(이번 갱신에서 만들지 못한 글의 수, 0이면 없음)와 `"stopped": true`(연속 실패로 생성이 멈춤, 멈추지 않았으면 없음)를 가질 수 있다. 생성이 멈춰도 단계는 성공할 수 있고 그때는 공개 파일을 올린다. 명령은 실행한 단계가 모두 성공하고 멈춘 생성이 없으면 0, 단계 하나라도 실패했거나 생성이 멈췄으면 1로 끝난다.

비밀의 내용(JSON 문자열): `{ "youtube_api_key": "…", "catalog_api_profile_id": "…", "catalog_widget_id": "…" }`.

## 파일 구성

| 파일 | 하는 일 | 과업 |
|---|---|---|
| `src/reinvent/errors.py`, `src/reinvent/collectors/youtube.py`, `src/reinvent/cli.py` | "아직 없음" 오류, `collect-catalog --refresh`, `pending-captions` 명령 | 1 |
| `src/reinvent/refresh.py`, `src/reinvent/mirror.py` (새 파일) | 한 번의 갱신, 버킷과 주고받기 | 2 |
| `scripts/publish-data.sh` | 버킷이 더 새로우면 멈춤 | 2 |
| `Dockerfile.pipeline`, `scripts/build-pipeline.sh`, `scripts/refresh-entrypoint.sh` | 갱신 이미지 | 3 |
| `infra/terraform/pipeline/` | ECR 저장소, 역할과 Pod Identity 연결, 비밀(그릇만) | 3 |
| `k8s/pipeline/` | 서비스 계정, CronJob, `install.sh` | 3 |
| `tools/pc-captions/` | 2026용 수집, 올리기, 예약 실행, 안내문 | 4 |
| `scripts/push-captions.sh` | 로컬에 받은 자막 묶음을 버킷의 받는 곳으로 | 4 |
| `web/components/site-footer.tsx`, `web/lib/*`, `scripts/verify-site.sh`, `docs/runbooks/deploy.md` | 갱신 시각 표시, 확인, 절차 | 5 |

---

### Task 1: 갱신에 필요한 명령 손질 (Python)

**Files:**
- Modify: `src/reinvent/errors.py`, `src/reinvent/collectors/youtube.py`, `src/reinvent/cli.py`
- Test: `tests/test_collect_youtube.py`, `tests/test_cli.py`

**Interfaces:**
- Produces (과업 2가 쓴다):
  - `errors.NothingYet(CollectError)`: 원본에 아직 자료가 없을 때.
  - `collect_videos`는 그 연도의 재생목록이 없으면 `NothingYet`을 낸다(그 밖의 실패는 그대로 `CollectError`).
  - `cli.collect_catalog`는 `args.refresh`가 참이면 그날 파일이 있어도 다시 받아 덮어쓴다. 명령 인자 `--refresh`.
  - `cli.pending_captions(store, args)`와 명령 `pending-captions --year N`: `raw/youtube/<연도>/videos.json`의 영상 가운데 `raw/youtube/<연도>/captions/<ID>.json3`이 없는 것의 주소를 `public/data/<연도>/captions-needed.txt`에 쓴다(영상 목록의 순서, 줄 끝은 `\n`). `videos.json`이 없으면 빈 파일을 쓴다. `pending captions: N of M videos`를 찍는다.
  - `cli.pending_videos(store, year) -> tuple[list[str], int]`(필요한 영상 ID 목록, 전체 영상 수)를 따로 두어 과업 2가 부른다.

- [ ] **Step 1:** 위 동작마다 실패하는 테스트를 쓴다(재생목록이 없을 때 `NothingYet`, 재생목록은 있는데 영상이 없을 때는 `CollectError`, `--refresh`가 없으면 건너뛰고 있으면 덮어씀, 자막이 일부만 있는 목록, `videos.json`이 없을 때 빈 파일). Run: `uv run pytest tests/test_collect_youtube.py tests/test_cli.py -q` → FAIL.
- [ ] **Step 2:** 구현한다. `main()`은 `NothingYet`도 다른 `ReinventError`처럼 `error:` 줄과 종료 코드 1로 끝낸다(명령을 직접 돌릴 때의 동작은 바꾸지 않는다).
- [ ] **Step 3:** `uv run pytest -q` 통과. 커밋.

```bash
git add src/reinvent/errors.py src/reinvent/collectors/youtube.py src/reinvent/cli.py tests/test_collect_youtube.py tests/test_cli.py
git commit -m "feat: tell 'no playlist yet' from a failure, refresh the catalog within a day, list videos that still need captions"
```

---

### Task 2: 한 번의 갱신 (Python)

**Files:**
- Create: `src/reinvent/mirror.py`, `src/reinvent/refresh.py`, `tests/test_mirror.py`, `tests/test_refresh.py`
- Modify: `src/reinvent/cli.py`, `scripts/publish-data.sh`, `tests/test_cli.py`

**Interfaces:**
- Consumes: 과업 1의 것, What's New 계획의 `generate_insights`, 기존 `collect_*`, `generate_*`, `publish_*`, `import_captions`.
- Produces (과업 3이 쓴다):
  - `mirror.Mirror`(Protocol): `pull(prefix: str, *, only: list[str] | None = None) -> None`, `push(prefix: str, *, delete: bool = False, exclude: list[str] | None = None) -> None`, `list(prefix: str) -> list[str]`. `prefix`가 `/`로 끝나면 폴더, 아니면 파일 하나다.
  - `mirror.AwsCliMirror(bucket: str, root: Path, run=subprocess.run)`: `aws s3 sync`, `aws s3 cp`, `aws s3api list-objects-v2`를 부른다. 올릴 때 `public/`은 `--cache-control "public, max-age=300"`, 임시 파일(`.tmp-*`)은 제외한다. 명령이 실패하면 `ReinventError`를 낸다(오류 글에 버킷 이름을 넣지 않는다).
  - `refresh.run_refresh(store, mirror, year, *, steps, model_factory, limits, now=None, log=print) -> dict`(위 `status.json`의 내용)와 명령 `refresh --year N [--steps …] [--no-push]`. 버킷 이름은 환경 변수 `CONTENT_BUCKET`에서 읽고 없으면 오류로 끝난다. `--no-push`는 내려받고 만들기만 한다.

- [ ] **Step 1: `mirror.py`.** 가짜 `run`으로 명령 줄을 검사하는 테스트를 먼저 쓴다(폴더와 파일의 구분, `only`가 주어지면 `--exclude "*"`와 `--include`로 고른 것만, `delete`와 `exclude`, `public/`의 캐시 머리, 실패 때 버킷 이름이 없는 오류). 구현한다.

- [ ] **Step 2: `refresh.py`의 실패하는 테스트.** 가짜 `Mirror`(부른 것을 기록)와 임시 `LocalStore`, 단계의 실제 일을 하는 함수들을 바꿔 끼울 수 있게 한 구조로 쓴다(단계 함수는 `refresh.STEPS: dict[str, Callable]`에 둔다).
  - 세 단계가 모두 성공하면 약속의 표대로 내려받고 올린다. 올리기는 모든 단계가 끝난 뒤에 한다. `status.json`이 약속의 꼴이고 마지막에 올라간다.
  - 한 단계가 예외를 내면 그 단계의 올리기는 없고 다른 두 단계는 올린다. 상태에 `ok: false`와 오류 종류가 있고 직전의 건수가 `previous`에 남는다. 반환값으로 종료 코드를 정할 수 있다.
  - 건수가 직전의 90%보다 적으면 그 단계는 실패다(직전 상태가 없으면 확인하지 않는다).
  - `videos`: `NothingYet`이면 `ok: true`, `note: "no playlist yet"`, 건수 0이고, 그래도 빈 `captions-needed.txt`를 쓴다. 영상이 있으면 받는 곳(`inbox/captions/<연도>/`)의 자막을 `import_captions`로 가져오고 목록을 쓴다.
  - `catalog`의 `added`, `removed`, `changed`: 직전 공개 목록(`public/data/<연도>/index.en.json`)과 새 목록을 키로 비교한다. 제목, 날짜, 시작과 끝 시각, 장소 가운데 하나라도 다르면 바뀐 것이다.
  - 상한(`limits`)이 생성 함수의 `limit`으로 전달된다.
  - `--steps`로 일부만 돌리면 나머지 단계의 상태는 직전 값을 그대로 둔다.
  - 오류 글에 YouTube 키가 들어가지 않는다(키를 넣어 만든 가짜 오류로 검사: 상태의 `error`는 오류 종류와 메시지의 앞 200자이고, 환경 변수 `YOUTUBE_API_KEY`의 값이 들어 있으면 `***`로 바꾼다).
  Run → FAIL.

- [ ] **Step 3: 구현.** 내려받기는 필요한 것만 한다: `public/data/status.json`, `public/data/<연도>/index.en.json`, `raw/whatsnew/<연도>.json`, `work/whatsnew/<연도>.json`, `work/insights/<연도>/`, `raw/catalog/<연도>/`의 가장 새 파일 하나(`mirror.list`로 고른다), `work/abstract/<연도>/`, `raw/youtube/<연도>/`, `inbox/captions/<연도>/`. 없는 파일은 오류가 아니다. 기존 명령 함수(`cli.collect_whats_new` 등)를 그대로 부르지 말고 그 안의 일을 하는 함수들을 직접 부른다(인자 객체를 꾸며 넘기지 않는다). `cli.py`에서 공통으로 쓸 것이 있으면 작은 함수로 빼서 두 곳이 함께 쓴다.

- [ ] **Step 4: `scripts/publish-data.sh`.** 올리기 전에 버킷의 `public/data/status.json`을 읽어 `updatedAt`이 로컬 것보다 새로우면 "클러스터가 더 새 자료를 올렸다. `scripts/pull-data.sh`를 먼저 돌리라"는 글과 함께 멈춘다(`ALLOW_STALE=1`이면 넘어간다). `scripts/pull-data.sh`는 `public/data/2026/`, `public/data/whatsnew/2026.json`, `public/data/whatsnew/2026/`, `public/data/status.json`도 받게 한다. 가짜 `aws`와 `terraform`을 PATH에 둔 테스트(`tests/test_publish_script.py`, 기존 스크립트 테스트의 방식)를 쓴다.

- [ ] **Step 5:** `uv run pytest -q` 통과, `bash -n scripts/publish-data.sh scripts/pull-data.sh`. 커밋.

```bash
git add src/reinvent/mirror.py src/reinvent/refresh.py src/reinvent/cli.py scripts/publish-data.sh scripts/pull-data.sh tests/test_mirror.py tests/test_refresh.py tests/test_cli.py tests/test_publish_script.py
git commit -m "feat: refresh the 2026 data in one command with independent steps and a status file"
```

---

### Task 3: 이미지, 권한, CronJob

**Files:**
- Create: `Dockerfile.pipeline`, `.dockerignore`(없으면), `scripts/build-pipeline.sh`, `scripts/refresh-entrypoint.sh`, `infra/terraform/pipeline/{main,variables,outputs,versions}.tf`, `k8s/pipeline/{kustomization.yaml,pipeline.yaml,install.sh}`, `tests/test_pipeline_scripts.py`
- Modify: `.gitignore`(`k8s/pipeline/.image`), `docs/runbooks/deploy.md`

**Interfaces:**
- Consumes: `reinvent refresh`(과업 2).
- Produces: Terraform 출력 `repository_url`, `pipeline_role_name`, `pipeline_secret_name`. `k8s/pipeline/install.sh render|diff|apply|put-secret|run-now`.

- [ ] **Step 1: 이미지.** `Dockerfile.pipeline`: `public.ecr.aws/docker/library/python:3.12-slim` 위에 `uv`로 잠긴 의존성(`uv sync --frozen --no-dev`)과 `src/`를 넣고, AWS CLI는 프로젝트 환경과 섞이지 않게 `uv tool install awscli`로 따로 넣는다. 사용자 1000, 작업 폴더 `/app`, `ENTRYPOINT ["/app/scripts/refresh-entrypoint.sh"]`. `scripts/refresh-entrypoint.sh`는 `set -euo pipefail`, `set +x`로 시작하고, `aws secretsmanager get-secret-value --secret-id "$PIPELINE_SECRET" --query SecretString --output text`의 결과를 파이썬 한 줄로 읽어 `YOUTUBE_API_KEY`, `CATALOG_API_PROFILE_ID`, `CATALOG_WIDGET_ID`를 내보낸 뒤(값을 찍지 않는다) `exec python -m reinvent --data-dir "${DATA_DIR:-/data}" refresh --year "${REFRESH_YEAR:-2026}" "$@"`를 부른다. 비밀을 읽지 못하면 그 이유(값이 아닌)를 찍고 1로 끝난다. `scripts/build-pipeline.sh`는 `scripts/build-web.sh`와 같은 방식으로 빌드해 올리고 `k8s/pipeline/.image`에 쓴다.

- [ ] **Step 2: Terraform `infra/terraform/pipeline`.** `infra/terraform/chat`의 구성과 표기를 따른다(공급자 버전, 변수, 기본 태그, `terraform_remote_state`로 `base`의 버킷 이름).
  - `aws_ecr_repository.pipeline`(`<project>/pipeline`, 스캔 켬, 태그 변경 불가) 와 오래된 이미지 10개만 남기는 수명 주기 정책.
  - `aws_secretsmanager_secret.pipeline`(`<project>/pipeline`, 복구 기간 7일). 값은 만들지 않는다.
  - `aws_iam_role.pipeline`(`<project>-pipeline`, `pods.eks.amazonaws.com`)과 정책: Sonnet 5.5 호출(`anthropic.claude-sonnet-5-5*`의 기반 모델 ARN 두 개와 `global.anthropic.claude-sonnet-5-5` 추론 프로필), 버킷 목록(`s3:ListBucket`, `s3:prefix`가 `raw/*`, `work/*`, `inbox/*`, `public/data/*`), 읽기(`raw/*`, `work/*`, `inbox/*`, `public/data/*`), 쓰기(`raw/whatsnew/*`, `raw/catalog/*`, `raw/youtube/*`, `work/*`, `public/data/2026/*`, `public/data/whatsnew/2026.json`, `public/data/whatsnew/2026/*`, `public/data/status.json`), 삭제(`public/data/2026/*`, `public/data/whatsnew/2026/*`만), 그 비밀 하나의 `secretsmanager:GetSecretValue`.
  - `aws_eks_pod_identity_association.pipeline`(네임스페이스 `reinvent`, 서비스 계정 `pipeline`).
  확인: `terraform -chdir=infra/terraform/pipeline init -backend=false`, `validate`, `terraform fmt -check -recursive infra/terraform`.

- [ ] **Step 3: 매니페스트 `k8s/pipeline/pipeline.yaml`.** 서비스 계정 `pipeline`과 CronJob `refresh`(네임스페이스 `reinvent`).
  - `schedule: "5 0,6,12,18 * * *"`, `timeZone: "Etc/UTC"`(한국 시각 09:05, 15:05, 21:05, 03:05), `concurrencyPolicy: Forbid`, `startingDeadlineSeconds: 3600`, `successfulJobsHistoryLimit: 4`, `failedJobsHistoryLimit: 4`.
  - Job: `backoffLimit: 0`, `activeDeadlineSeconds: 5400`, `ttlSecondsAfterFinished: 172800`, `restartPolicy: Never`.
  - Pod: `nodeSelector`와 `tolerations`는 `k8s/web/web.yaml`의 것과 같게, `runAsNonRoot`, 사용자 1000, `seccompProfile: RuntimeDefault`, 컨테이너는 `allowPrivilegeEscalation: false`, `readOnlyRootFilesystem: true`, 권한 모두 제거. `emptyDir` 두 개(`/data` 크기 상한 4Gi, `/tmp` 1Gi). 요청 CPU 500m, 메모리 1Gi, 상한 메모리 2Gi, `ephemeral-storage` 요청 4Gi.
  - 환경 변수: `CONTENT_BUCKET=${CONTENT_BUCKET}`, `PIPELINE_SECRET=${PIPELINE_SECRET}`, `AWS_REGION=ap-northeast-2`, `HOME=/tmp`, `DATA_DIR=/data`.

- [ ] **Step 4: `k8s/pipeline/install.sh`.** `k8s/web/install.sh`의 구조와 보호 장치(다른 클러스터면 거부, Terraform 출력 읽기)를 따른다.
  - `render | diff | apply`: 매니페스트를 그리고 비교하고 적용한다.
  - `put-secret`: `~/.config/my-reinvent/youtube_api_key`와 `~/.config/my-reinvent/catalog.json`(연도 `2026`)을 읽어 약속의 JSON을 만들고 `aws secretsmanager put-secret-value --secret-id <이름> --secret-string file:///dev/stdin`으로 넣는다. 값을 화면이나 파일에 쓰지 않는다. 파일이 없거나 값이 비면 무엇이 없는지만 알리고 끝난다.
  - `run-now`: `kubectl -n reinvent create job --from=cronjob/refresh "refresh-manual-$(date -u +%Y%m%d%H%M%S)"`.
  `tests/test_pipeline_scripts.py`: 가짜 `kubectl`, `terraform`, `aws`를 PATH에 두고 호출 순서와 인자를 검사한다(`put-secret`의 표준 입력으로 간 JSON의 키, 화면 출력에 값이 없는지, 다른 클러스터 거부, `refresh-entrypoint.sh`가 비밀을 읽지 못하면 값을 찍지 않고 끝나는지).

- [ ] **Step 5: 절차 문서.** `docs/runbooks/deploy.md`에 "자동 갱신 켜기"를 쓴다: `infra/terraform/pipeline` 적용, `k8s/pipeline/install.sh put-secret`, `scripts/build-pipeline.sh`, `install.sh diff`와 `apply`, `run-now`로 한 번 돌려 로그와 `status.json` 확인. 끄는 방법(`kubectl -n reinvent patch cronjob refresh -p '{"spec":{"suspend":true}}'`), 로컬에서 2026 자료를 만질 때는 `scripts/pull-data.sh`를 먼저 돌린다는 규칙, 상한과 비용, 내리기 순서에 이 폴더를 더한다.

- [ ] **Step 6:** `uv run pytest -q`, `bash -n`(새 스크립트 모두), `kubectl kustomize k8s/pipeline`(로컬 렌더링만), Terraform 확인 통과. 커밋.

```bash
git add Dockerfile.pipeline .dockerignore .gitignore scripts/build-pipeline.sh scripts/refresh-entrypoint.sh infra/terraform/pipeline k8s/pipeline tests/test_pipeline_scripts.py docs/runbooks/deploy.md
git commit -m "feat: run the refresh four times a day as a CronJob with its own role, image and secret"
```

---

### Task 4: PC 자막 도구 (2026)

**Files:**
- Modify: `tools/pc-captions/collect.sh`, `tools/pc-captions/collect.ps1`, `tools/pc-captions/README.md`, `tests/test_pc_collect_script.py`
- Create: `tools/pc-captions/schedule.sh`, `tools/pc-captions/schedule.ps1`, `scripts/push-captions.sh`

**Interfaces:**
- Consumes: `<사이트>/data/2026/captions-needed.txt`, 버킷의 받는 곳 `inbox/captions/2026/`.

동작(두 스크립트가 같다):

- 연도는 환경 변수 `YEAR`(PowerShell은 `-Year`), 기본 `2025`. `2025`의 동작은 지금과 같다.
- `2026`이면 목록을 사이트에서 받는다. 사이트 주소는 `SITE`(또는 `-Site`), 없으면 같은 폴더의 `site.txt` 첫 줄. 둘 다 없으면 안내하고 끝난다. `curl -fsS`(PowerShell은 `Invoke-WebRequest`)로 `<사이트>/data/2026/captions-needed.txt`를 `video-urls-2026.txt`에 받는다. 받지 못하면(404 포함) "목록을 받지 못했습니다. 영상이 아직 없거나 주소가 틀렸습니다."를 알리고 0으로 끝난다(예약 실행이 실패로 쌓이지 않게).
- 목록이 비면 "새로 받을 영상이 없습니다."로 끝난다.
- 자막은 `captions-2026/`에 받는다. 받는 방식과 `yt-dlp` 인자는 지금과 같다.
- 올리기: `aws` 명령이 있고 버킷 이름이 있으면(`BUCKET` 또는 `-Bucket`, 없으면 `bucket.txt` 첫 줄) `aws s3 sync captions-2026/ s3://<버킷>/inbox/captions/2026/ --exclude "*" --include "*.json3"`로 올린다(`AWS_PROFILE`은 사용자의 환경을 그대로 쓴다). 실패하면 그 사실을 알리고 압축 파일을 만든다. `aws`나 버킷 이름이 없으면 `captions-2026.zip`을 만들고 전달 방법을 알린다.
- 버킷 이름과 사이트 주소는 저장소에 넣지 않는다(`site.txt`, `bucket.txt`는 사용자에게 주는 묶음에만 넣는다. `.gitignore`에 더한다).

- [ ] **Step 1:** `tests/test_pc_collect_script.py`에 가짜 `yt-dlp`, 가짜 `curl`, 가짜 `aws`로 위 동작의 실패하는 테스트를 쓴다(2025 동작 유지, 목록 받기, 404, 빈 목록, 올리기 인자, 올리기 실패 때 압축, `aws`가 없을 때 압축).
- [ ] **Step 2:** `collect.sh`를 고치고 `collect.ps1`을 같은 동작으로 고친다(PowerShell은 이 환경에서 실행할 수 없으므로 `collect.sh`와 줄 단위로 대응하게 쓰고 안내문에 "Windows 스크립트는 실행해 보지 못했다"고 적지 않는다. 대신 README의 문제 해결 표에 첫 실행 때 확인할 것을 적는다).
- [ ] **Step 3: 예약 실행.** `schedule.sh install|remove|status`: 사용자의 crontab에 `0 */6 * * *`로 `YEAR=2026 <폴더>/collect.sh >> <폴더>/collect.log 2>&1` 한 줄을 표시 주석(`# my-reinvent captions`)과 함께 넣고 뺀다. 이미 있으면 다시 넣지 않는다. `schedule.ps1 -Action install|remove|status`: `schtasks /Create /TN "my-reinvent-captions" /SC HOURLY /MO 6 /TR "powershell -ExecutionPolicy Bypass -File <경로>\collect.ps1 -Year 2026" /F`와 `/Delete`, `/Query`. 가짜 `crontab`으로 `schedule.sh`를 테스트한다.
- [ ] **Step 4: `scripts/push-captions.sh <묶음 또는 폴더> [연도]`.** 로컬에 받은 압축 파일이나 폴더의 `*.json3`을 임시 폴더에 풀어 버킷의 받는 곳으로 올린다(버킷 이름은 `infra/terraform/base` 출력). 가짜 `aws`와 `terraform`으로 테스트한다.
- [ ] **Step 5: README.** 2026 사용법(처음 한 번 확인, 예약 실행 켜기와 끄기, 올리기 두 가지 방법, 하루 네 번 서버가 가져간다는 설명, 문제 해결)을 쓴다. 2025 설명은 그대로 둔다.
- [ ] **Step 6:** `uv run pytest -q`, `bash -n` 통과. 커밋.

```bash
git add tools/pc-captions scripts/push-captions.sh tests/test_pc_collect_script.py tests/test_push_captions.py .gitignore
git commit -m "feat: collect 2026 captions on a PC from the site's pending list, upload them, and run on a schedule"
```

---

### Task 5: 갱신 시각 표시와 확인 (웹)

**Files:**
- Modify: `web/lib/site.ts`, `web/lib/types.ts`, `web/components/site-footer.tsx`, `web/lib/text/ko.ts`, `web/lib/text/en.ts`, 그 테스트, `scripts/verify-site.sh`

- [ ] **Step 1:** `statusUrl()` → `/data/status.json`, 형식 `StatusFile`. 바닥글은 `useLoad<StatusFile>(statusUrl())`로 받아 `updatedAt`이 있으면 `t.updatedAt(시각)`(한국어 `자료 갱신 11월 19일 09:05`, 영어 `Data updated Nov 19, 09:05`, 보는 사람의 시간대)을 작게 보인다. 파일이 없거나 받지 못하면 아무것도 보이지 않는다(오류 안내도 없다). 실패하는 테스트를 먼저 쓴다.
- [ ] **Step 2:** `scripts/verify-site.sh`에 `/data/status.json`이 있으면 JSON이고 `updatedAt`이 있는지, `/data/2026/captions-needed.txt`가 있으면 200인지의 검사를 더한다(없는 것은 실패가 아니라 건너뜀으로 찍는다).
- [ ] **Step 3:** `npx vitest run`, `npx tsc --noEmit`, `npm run build`, `bash -n scripts/verify-site.sh` 통과. 커밋.

```bash
git add web/lib web/components/site-footer.tsx scripts/verify-site.sh
git commit -m "feat: show when the data was last refreshed"
```

---

## 구현 뒤에 controller가 하는 일

1. 로컬에서 `reinvent refresh --year 2026 --no-push`를 임시 폴더로 한 번 돌려 실제 원본으로 세 단계를 확인한다(생성 상한을 작게 준다).
2. 사용자에게 배포 승인을 받는다: `infra/terraform/pipeline` 적용, 비밀 넣기, 이미지, CronJob. 승인에 포함할 것: 자동 생성의 비용(하루 5달러 안팎, 상한 약 13달러)과 로컬과 클러스터의 쓰기 규칙.
3. 배포 뒤 `run-now`로 한 번 돌려 로그와 `status.json`, 사이트의 갱신 시각을 확인한다.
4. PC 도구 묶음(`site.txt`, `bucket.txt` 포함)을 사용자에게 보낸다.

## 실행 중 바뀐 것

- 생성 실패는 단계를 실패시키지 않고 건수(`failed`)로만 적는다. 연속 실패로 생성이 멈추면 항목에 `stopped`가 붙고 명령이 1로 끝난다.
- 모델이 만든 작업 기록은 단계가 건수 확인을 지난 뒤라면 단계가 실패해도 버킷에 올린다. 공개 파일과 원본은 단계가 성공했을 때만 올린다. 이렇게 하지 않으면 실패한 실행마다 같은 것을 다시 사게 된다.
- 내려받기 실패는 그 단계만 실패시킨다. 상태 파일을 받지 못하면 실행 전체를 멈춘다.
- 버킷에 올리기 전에 PC와 같은 확인을 한다. 한국어 글의 비율(75%), 직전 건수의 90%, 정리 수의 90%다. 직전 상태가 없으면 내려받은 공개 목록과 원본의 건수를 기준으로 쓴다.
- 갱신은 2026년만 받는다. 역할의 쓰기 권한도 2026년 경로 열한 개로 좁혔고, 정책 파일의 경로와 코드가 올리는 경로를 맞춰 보는 테스트를 두었다. `public/img/`는 내려받지 않는다.
- 실패한 공지는 다음 실행에서 대기열 뒤로 간다(`work/rejected/insights/<연도>/`에 표시를 둔다).
- 재생목록에 영상이 아직 없는 경우도 "아직 없음"으로 다룬다.
- 이미지 안의 AWS CLI(v1)는 `AWS_REGION`을 읽지 않는다. 매니페스트에 `AWS_DEFAULT_REGION`을 넣고 진입 스크립트도 채운다. 로컬에서 이미지를 읽기 전용 루트와 사용자 1000으로 돌려 확인했다.
- 신뢰 정책에 네임스페이스와 서비스 계정의 요청 태그 조건을 넣었다(AWS 문서의 예시와 같은 꼴이다).
- `run-now`는 실행 중인 갱신이 있거나 다음 예약 실행이 90분 안이면 거절한다(`FORCE=1`로 넘어간다).
- PC 쪽 스크립트: `publish-data.sh`는 버킷의 상태 파일이 더 새롭거나 로컬에 없으면 멈추고, 클러스터가 쓰는 두 파일은 올리지도 지우지도 않는다. `pull-data.sh`는 2026 공개 폴더 두 곳만 버킷과 똑같이 맞춘다. main의 "What's New가 줄어들면 멈춤" 확인과 함께 돈다.
- PC 자막 도구: 받은 목록에서 YouTube 영상 주소 꼴의 줄만 남긴다. 예약 줄에 설치할 때의 PATH를 넣는다. Windows 예약은 `Register-ScheduledTask`로 만든다. 도구가 만드는 파일은 git이 무시한다.

## 확인 결과

- 테스트: Python 677개, 웹 372개, 타입 검사, 빌드, `terraform validate`, 매니페스트 렌더링 통과.
- 이미지: 로컬에서 빌드해(올리지 않음) Pod와 같은 제약으로 실행했다. AWS CLI 1.46.3과 `python -m reinvent`가 돌고, 쓰기는 `/data`와 `/tmp`만 되고, 자격 증명이 없으면 값을 찍지 않고 실패의 종류와 함께 1로 끝난다.
- 실제 원본으로 `refresh --year 2026 --no-push`를 한 번 돌렸다(상한을 5, 3, 5로 줄임, 약 0.11달러). What's New는 450건을 받아 제목 5건과 정리 3건을 만들었고, 버킷에 한국어 제목이 189건뿐이라 공개는 거절됐다(전체 생성을 올리기 전이라 예상한 동작이다). 일정은 정상이었고 전날 이후 추가 12, 삭제 2, 변경 41을 셌다. 영상은 "아직 재생목록 없음"이었다.
- 가짜 모델과 공유 가짜 버킷으로 두 번 이어 돌리는 테스트: 첫 실행이 한국어 확인에서 실패해도 작업 기록 300건이 버킷에 남고, 둘째 실행은 남은 150건만 만든다.

## 검토에서 뒤로 넘긴 것

- 배포하지 않았다. 켜는 순서와 첫 실행에서 볼 값은 `docs/runbooks/deploy.md`의 "자동 갱신 켜기"에 있다. PC에서 2026 전체 생성을 올린 뒤에 켠다.
- 2026 영상을 2026 세션에 연결하고 영상의 상세 정리를 만드는 일은 다음 계획이다. 이 계획은 영상 목록과 자막을 버킷에 모으는 데까지 한다.
- PowerShell 스크립트 두 개(`collect.ps1`, `schedule.ps1`)는 이 환경에서 실행해 보지 못했다. 첫 실행 때 확인할 명령을 README에 적었다.
- 상태 파일의 `catalog.sessions`는 카탈로그 원본의 항목 수이고, 직전 상태가 없을 때의 기준은 공개 목록의 세션 수다(반복 세션을 묶은 수). 첫 실행에서만 서로 다른 수를 비교한다.
- 받는 곳(`inbox/`)은 비우지 않는다. 성공한 공지의 실패 표시는 버킷에 남는다(순서에만 영향을 준다).
- Windows의 예약 실행은 로그를 UTF-16으로 쓴다.


## 켠 결과 (2026-11-19)

사용자가 "승인"이라고 답한 뒤 켰다. 순서는 `docs/runbooks/deploy.md`의 "자동 갱신 켜기"를 따랐다.

- 켜기 전 조건: 전체 생성 기록이 버킷에 있었다(제목과 요약 기록 있음, 2026년 정리 기록 450개).
- Terraform `infra/terraform/pipeline`: 6개 추가, 변경과 삭제 없음(이미지 저장소와 수명 규칙, 값 없는 비밀, 역할과 정책, `reinvent` 네임스페이스 `pipeline` 서비스 계정의 Pod Identity 연결). 상태 파일 사본을 `~/.config/my-reinvent/tfstate-backup/`에 더했다.
- 비밀: `put-secret`으로 세 값을 넣었고, 값은 보지 않고 세 키가 비어 있지 않은 것만 확인했다.
- 작업 이미지 태그 `20261119-045715`. 매니페스트로 서비스 계정 `pipeline`과 CronJob `refresh`가 생겼고, 적용 직후 멈춰 두었다.
- 첫 실행(수동, `refresh-manual-20261119045818`): 3분 반 만에 성공했다. What's New는 새 공지 1건을 찾아 제목과 정리를 썼다(451건, 정리 451건). 세션 카탈로그는 12개 추가, 2개 삭제, 41개 변경이고 새 초록 요약 24건을 썼다(공개 세션 1,985개). 동영상은 재생 목록이 아직 없어 0건이고 빈 `captions-needed.txt`가 올라갔다. 모델 비용은 약 0.12달러다.
- 다음 예약 시각이 67분 뒤여서 `run-now`의 90분 규칙에 걸렸다. CronJob을 멈춘 상태라 예약 실행이 시작될 수 없으므로 `FORCE=1`로 돌렸고, 작업이 끝난 뒤에 다시 켰다. 이 경우를 절차 문서에 적었다.
- 실행 뒤 확인: `/data/status.json`이 세 단계 모두 `ok`로 올라왔다. 바닥글에 "자료 갱신 11월 19일 05:01"이 나오고 콘솔의 403이 사라졌다. `scripts/verify-site.sh`가 다시 통과했다.
- 05:06Z에 CronJob을 다시 켰다. 첫 예약 실행은 06:05Z다.

켜면서 발견해 고친 것:

- `scripts/pull-data.sh`로 받은 뒤에도 로컬의 What's New 색인이 450건으로 남았다(공개된 색인은 451건). `aws s3 sync`는 내려받을 때 크기가 같은 파일을 로컬 것이 더 새로울 때만 받는데, 건수만 바뀐 색인은 크기가 같았다. `--dryrun`으로 확인한 뒤 `pull-data.sh`와 `mirror.py`의 받기에 `--exact-timestamps`를 붙였다. 다시 받은 뒤 네 폴더 모두 더 받을 것이 0개다.
- 클러스터의 작업 이미지는 이 변경 이전 것이다. 작업은 빈 컨테이너에서 시작해 모든 파일을 새로 받으므로 이 결함의 영향을 받지 않는다. 다음에 이미지를 빌드할 때 함께 들어간다.
- 상태 파일의 `catalog.sessions`(2,647)는 원본 카탈로그의 항목 수이고 공개 세션 수(1,985)와 다르다. 화면은 이 값을 쓰지 않는다.
