# 개발자 온보딩

이 저장소를 처음 여는 사람을 위한 안내입니다. 작업 환경 준비, 테스트 실행, 로컬 미리보기, 데이터를 만드는 방법, 배포 절차가 있는 곳을 차례로 적습니다.

먼저 알아 둘 규칙이 셋 있습니다.

- 모든 배포는 소유자의 명시적 승인을 받은 뒤에만 합니다. 데이터 게시, 웹 이미지, 갱신 작업 이미지, 매니페스트 적용, Terraform 변경이 모두 배포입니다. 한 번의 승인은 그때 보여 준 변경에만 해당합니다.
- 환경 식별자와 비밀 값은 저장소에 넣지 않습니다. 계정 id, ARN, CloudFront 주소, 버킷 이름, 이미지 주소, YouTube 키, 카탈로그 접근 값이 그렇습니다. 문서, 테스트, 커밋 메시지, 로그에도 넣지 않습니다.
- 클러스터는 다른 작업과 함께 씁니다. `reinvent` 네임스페이스와 같은 이름의 NodePool, EC2NodeClass 밖의 것은 만들지도 바꾸지도 지우지도 않습니다.

## 빠른 시작

### 1. 사전 요구 사항

| 도구 | 버전 | 쓰는 곳 |
|---|---|---|
| Python | 3.12 이상 | 수집, 정규화, 생성 파이프라인(`pyproject.toml`) |
| uv | 지정 없음 | 이 저장소의 모든 Python 명령을 `uv run`으로 실행합니다. 갱신 작업 이미지는 0.10.9를 씁니다(`Dockerfile.pipeline`) |
| Node.js와 npm | Node.js 24 이상 | 웹 애플리케이션(`web/package.json`). 웹 이미지도 Node 24로 빌드합니다 |
| jq | 지정 없음 | Claude Code 훅이 이벤트를 읽을 때 씁니다 |
| Bash | 4 이상 | 준비 스크립트와 하네스 테스트 |
| git | 지정 없음 | 훅을 설치합니다 |
| AWS CLI, Docker, kubectl, Terraform | Terraform은 1.14.0 이상 | 배포하거나 버킷의 데이터를 받을 때만 씁니다. 없어도 개발과 테스트는 됩니다 |

테스트에는 AWS 자격 증명, YouTube 키, 카탈로그 접근 값이 필요하지 않습니다.

### 2. 준비

```bash
bash scripts/setup.sh
```

이 스크립트는 도구를 확인하고 잠금 파일대로 Python과 Node 의존성을 설치하고(`uv sync`와 `web/`의 `npm ci`), git 훅을 설치합니다. AWS와 클러스터에는 아무것도 만들거나 바꾸지 않습니다.

git 훅만 다시 설치하려면 다음을 실행합니다. `commit-msg` 훅은 커밋 메시지에서 Co-Authored-By 줄을 지우고 `pre-commit` 훅은 스테이징한 내용에 비밀 값과 환경 식별자 검사를 돌립니다.

```bash
bash scripts/install-hooks.sh
```

### 3. 확인

```bash
uv run pytest -q          # 파이프라인과 스크립트의 테스트
cd web && npm test        # 웹의 테스트(vitest)
cd web && npm run typecheck
bash tests/run-all.sh     # 훅, 비밀 값 검사, 문서 구조를 보는 하네스 테스트
```

네 명령이 모두 통과하면 준비가 끝난 것입니다. 하네스 테스트는 저장소 루트에서 실행합니다.

## 프로젝트 개요

AWS re:Invent 2025와 2026의 세션, 영상, What's New를 한곳에서 찾고 읽는 비공식 안내 사이트입니다. 화면에 보이는 내용은 미리 만들어 S3에 JSON으로 저장하고 요청 시점에 모델을 부르는 기능은 AI 도우미 하나입니다. 전체 구조는 [architecture.md](architecture.md)에 있습니다.

| 폴더 | 내용 |
|---|---|
| `src/` | Python 패키지 `reinvent`. 수집기, 정규화, 생성, 무인 갱신, 명령줄 |
| `web/` | Next.js 애플리케이션. 화면, AI 도우미의 API, 서비스 워커 |
| `infra/` | Terraform 스택 넷(`base`, `chat`, `edge`, `pipeline`) |
| `k8s/` | 웹 워크로드와 갱신 작업의 매니페스트, 설치 스크립트 |
| `scripts/` | 이미지 빌드, 데이터 받기와 게시, 사이트 점검, 로컬 미리보기, 준비 |
| `tools/` | PC용 자막 수집 도구, 글꼴 부분 집합 스크립트, 카탈로그 접근 값을 찾는 스크립트 |
| `tests/` | pytest 테스트와 하네스 테스트 |
| `docs/` | 설계, 계획, 런북, 이 문서들 |
| `data/` | 버킷을 본뜬 로컬 미러. git이 추적하지 않으며 처음에는 없습니다 |

## 규칙이 있는 곳

| 문서 | 내용 |
|---|---|
| `CLAUDE.md` | 프로젝트의 규칙, 주요 명령, 구조 |
| `src/CLAUDE.md`, `web/CLAUDE.md`, `infra/CLAUDE.md`, `k8s/CLAUDE.md`, `scripts/CLAUDE.md`, `tools/CLAUDE.md`, `tests/CLAUDE.md` | 폴더별 역할, 주요 파일, 규칙 |
| `docs/superpowers/specs/2026-11-18-my-reinvent-design.md` | 설계 문서. 무엇을 만들고 무엇을 만들지 않는지 |
| `docs/superpowers/plans/` | 단계별 계획과 결과. 검토로 바뀐 점과 배포 기록이 끝에 있습니다 |
| `docs/runbooks/deploy.md` | 배포, 다시 배포, AI 도우미와 자동 갱신 켜기, 내리기 |
| `docs/runbooks/catalog-access-values.md` | 카탈로그가 수집기를 거절할 때의 조치 |
| [reference/INDEX.md](reference/INDEX.md) | 계층별 구현 안내 |
| [api-reference.md](api-reference.md) | HTTP 경로, 공개 데이터 파일, `reinvent` 명령 |

## 개발 흐름

- 코드, 주석, 커밋 메시지는 영어로, 문서는 한국어로 씁니다. 커밋 제목은 `feat:`, `fix:`, `test:`, `docs:`, `chore:` 접두어로 시작합니다.
- 테스트를 먼저 쓰고 구현합니다. Python 테스트는 `tests/`에, 웹 테스트는 대상 파일 옆의 `*.test.ts`와 `*.test.tsx`에 둡니다.
- 세션 제목은 번역하지 않습니다. 어느 언어에서나 원제목을 보여 주고 한국어로 만드는 글은 한 줄 소개, 요약, 정리입니다.
- 모델은 정해져 있습니다. AI 도우미는 Haiku 5.5만, 그 밖의 생성은 Sonnet 5.5만 씁니다.
- 화면을 수정했으면 아래의 로컬 미리보기에서 먼저 확인합니다.
- 커밋하기 전에 위의 확인 명령 넷을 돌립니다. 훅이 비밀 값이나 환경 식별자를 찾으면 커밋을 막으며 무엇을 찾았는지는 출력하지 않고 검사 이름만 알려 줍니다.

## 로컬에서 사이트 보기

미리보기는 로컬 미러(`data/public/`)를 읽습니다. 미러를 채우는 방법은 둘입니다.

버킷에 접근할 수 있으면 받습니다. 이 스크립트는 `infra/terraform/base`의 Terraform 출력에서 버킷 이름을 읽으므로 그 스택을 적용한 장비에서만 동작합니다.

```bash
scripts/pull-data.sh             # 전부. 데이터가 없는 장비에서 처음 한 번
scripts/pull-data.sh --cluster   # 갱신 작업이 쓰는 2026년 파일과 상태 파일만
```

접근할 수 없으면 직접 만듭니다. 수집에는 YouTube 키와 카탈로그 접근 값이 필요합니다. 값을 두는 곳은 아래 "데이터 만들기"에 적었습니다.

```bash
uv run reinvent collect-catalog --year 2026
uv run reinvent build --year 2026
uv run reinvent collect-whatsnew --year 2026
uv run reinvent build-whatsnew --year 2026
```

미러가 있으면 미리보기를 띄웁니다.

```bash
scripts/preview-web.sh
```

`http://127.0.0.1:3210`에서 열립니다. `/data/*`와 `/img/*`는 로컬 미러에서 답하고 응답 헤더는 배포된 사이트와 같습니다. HTTPS에서만 뜻이 있는 전송 보안 헤더만 빠집니다. 다시 빌드하지 않으려면 `SKIP_BUILD=1`을 붙이고 포트를 바꾸려면 `PORT`를 줍니다. 미리보기에서 AI 도우미까지 쓰려면 Bedrock을 부를 자격 증명과 함께 `CHAT_CONTENT_DIR`에 `data/public`의 절대 경로를 줍니다. 이때 모델 호출 비용이 듭니다.

## 데이터 만들기

데이터는 `uv run reinvent <명령> --year <연도>`로 만들고 결과는 `data/` 아래에 버킷과 같은 구조로 쌓입니다. 명령 전체는 [api-reference.md](api-reference.md)에 있습니다.

| 순서 | 명령 | 필요한 것 |
|---|---|---|
| 수집 | `collect-youtube`, `collect-catalog`, `collect-whatsnew`, `collect-thumbnails` | YouTube 키, 카탈로그 접근 값 |
| 자막 | `pending-captions`, `import-captions` | PC에서 받은 자막 묶음 |
| 생성 | `generate-abstracts`, `generate-whatsnew`, `generate-sessions`, `generate-insights` | Bedrock의 Sonnet 5.5를 부를 자격 증명. 비용이 듭니다 |
| 빌드 | `build`, `build-whatsnew` | 없음 |

- YouTube 키는 `~/.config/my-reinvent/youtube_api_key`에, 카탈로그 접근 값은 `~/.config/my-reinvent/catalog.json`에 둡니다. 환경 변수로도 줄 수 있습니다. 접근 값이 없거나 바뀌었으면 `docs/runbooks/catalog-access-values.md`를 따릅니다.
- 자막은 서버에서 받지 못합니다. YouTube가 서버의 영상 단위 요청에 봇 확인으로 답하기 때문이며 이 확인을 우회하지 않습니다. `tools/pc-captions/README.md`의 순서대로 PC에서 받습니다.
- 생성 명령은 이미 만든 기록을 건너뛰고 원문이 바뀐 항목만 다시 만듭니다. 처음에는 `--limit`으로 적은 수만 돌려 결과와 비용을 확인합니다.
- 행사 연도(2026)의 데이터는 클러스터의 갱신 작업이 하루 네 번 다시 만듭니다. 작업이 켜져 있는 동안 2026년 데이터를 다루거나 게시하려면 `scripts/pull-data.sh --cluster`로 먼저 받습니다.

## 배포

배포는 승인을 받은 뒤에 `docs/runbooks/deploy.md`의 순서대로 합니다. 여기서는 무엇이 있는지만 적습니다.

| 대상 | 명령 | 비고 |
|---|---|---|
| AWS 리소스 | `infra/terraform/` 아래 스택의 `terraform apply` | 순서는 `base`, `chat`, 워크로드, `edge`이고 `pipeline`은 자동 갱신을 켤 때 적용합니다 |
| 웹 이미지 | `scripts/build-web.sh` 다음에 `k8s/web/install.sh diff`와 `apply` | arm64 장비에서만 빌드합니다 |
| 갱신 작업 이미지 | `scripts/build-pipeline.sh` 다음에 `k8s/pipeline/install.sh diff`와 `apply` | 예약 실행과 겹치지 않게 합니다 |
| 데이터 | `scripts/publish-data.sh` | 미러가 불완전하거나 클러스터보다 뒤처졌으면 스크립트가 멈춥니다 |
| 확인 | `scripts/verify-site.sh` | 배포된 사이트를 바깥에서 점검합니다 |

하지 말아야 할 일입니다.

- 승인 없이 배포하지 않습니다. 이전 승인은 다음 배포에 해당하지 않습니다.
- 갱신 작업이 도는 중에 데이터를 게시하지 않습니다.
- `ALLOW_STALE=1`, `ALLOW_SHRINK=1`, `ALLOW_ENGLISH_ONLY=1`은 스크립트의 보호 장치를 끄는 값입니다. 이유를 확인한 뒤에만 쓰고 습관으로 붙이지 않습니다.
- `terraform plan`의 출력, 사이트 주소, 이미지 주소를 파일이나 문서에 옮겨 적지 않습니다. 사이트 주소는 `terraform -chdir=infra/terraform/edge output -raw site_domain`으로 읽습니다.
- 클러스터에서 `reinvent` 네임스페이스 밖의 것을 건드리지 않습니다.

## 알아 둘 개념

- **세션 키**: `<year>-<code>` 형식입니다(예: `2026-ANT319`). 제목에 코드가 없는 2025년 영상은 `<year>-yt-<videoId>`를 씁니다. 2026년 카탈로그의 반복 세션은 기본 코드 하나로 묶여 시간대를 여러 개 갖습니다.
- **세 경로**: 버킷과 로컬 미러에는 `raw/`(받은 원본), `work/`(생성한 기록), `public/`(사이트가 읽는 파일)이 있습니다. CloudFront는 `public/`만 읽습니다.
- **작업 기록**: 생성한 글은 입력의 해시와 프롬프트 버전을 함께 남깁니다. 원문이나 버전이 바뀐 항목만 다시 만듭니다.
- **갱신 작업**: 클러스터의 CronJob `refresh`가 2026년의 What's New, 카탈로그, 영상 목록을 다시 받고 생성하고 게시합니다. 원본의 건수가 지난 정상 실행의 90%보다 적으면 그 단계는 아무것도 바꾸지 않고 실패합니다.
- **상태 파일**: 갱신 작업이 마지막에 쓰는 `/data/status.json`입니다. 바닥글의 갱신 시각이 여기서 나오고 게시 스크립트가 미러가 뒤처졌는지 판단하는 기준이기도 합니다.
- **AI 도우미**: 웹 Pod 안에서 도는 Haiku 5.5 agent입니다. 화면이 읽는 공개 파일과 AWS Knowledge MCP Server를 도구로 쓰고 방문자별 한도와 하루 예산이 있습니다.

## 문제가 생기면

| 증상 | 확인할 것 |
|---|---|
| `collect-catalog`가 거절당합니다 | 카탈로그 접근 값이 바뀌었을 수 있습니다. `docs/runbooks/catalog-access-values.md`를 따릅니다 |
| `scripts/preview-web.sh`가 `data/public is missing`으로 멈춥니다 | 로컬 미러가 없습니다. 위의 "로컬에서 사이트 보기"대로 채웁니다 |
| `k8s/web/install.sh`가 이미지 파일이 없다고 멈춥니다 | `scripts/build-web.sh`를 먼저 실행합니다. 이미지 참조 파일은 git이 추적하지 않습니다 |
| `scripts/publish-data.sh`가 미러가 뒤처졌다고 멈춥니다 | `scripts/pull-data.sh --cluster`로 받은 뒤 다시 실행합니다 |
| 커밋이 막힙니다 | 스테이징한 내용에 비밀 값이나 환경 식별자가 있습니다. 그 값을 빼고 다시 커밋합니다. 훅을 건너뛰지 않습니다 |
| `bash tests/run-all.sh`에서 문서의 경로 검사가 실패합니다 | 문서에 적은 경로가 저장소에 없습니다. 파일을 옮겼으면 문서도 함께 수정합니다 |

## 참고 자료

- 구조와 설계 결정: [architecture.md](architecture.md)
- 경로, 데이터 파일, 명령: [api-reference.md](api-reference.md)
- 계층별 안내: [reference/INDEX.md](reference/INDEX.md)
- 배포 절차: [runbooks/deploy.md](runbooks/deploy.md)
- PC용 자막 수집 도구: `tools/pc-captions/README.md`
