# Project Context

## Overview

my-reinvent는 AWS re:Invent 2025와 2026의 세션, 영상, What's New를 한곳에서 찾고 읽는 사이트를 만드는 저장소다. 콘텐츠 파이프라인(Python)이 세션 카탈로그, YouTube 영상 정보, What's New를 모으고, 한국어와 영어 글을 미리 만들어 S3에 올린다. 사이트(Next.js)는 그 파일을 읽어 보여 주고, 화면 오른쪽 아래의 AI Chatbot만 요청할 때 모델을 부른다. 사이트는 CloudFront, VPC origin, 내부 ALB를 거쳐 EKS의 Pod에서 돈다.

설계의 원본은 `docs/superpowers/specs/2026-11-18-my-reinvent-design.md`이고, 단계별 계획과 그 실행 결과는 `docs/superpowers/plans/`에 있다. 운영 절차는 `docs/runbooks/deploy.md`에 있다.

이 저장소는 공개 저장소다. 커밋한 내용은 되돌릴 수 없다고 보고 쓴다.

## Tech Stack

버전의 원본은 `pyproject.toml`, `uv.lock`, `web/package.json`, `infra/terraform/base/versions.tf`다.

- **콘텐츠 파이프라인** (`src/`): Python 3.12 이상, httpx, anthropic SDK(Bedrock). `uv`로 실행한다. 명령은 `reinvent` CLI 하나다
- **사이트** (`web/`): Next.js 16.4.6(App Router), React 19.3.0, TypeScript 5, Node.js 24. 테스트는 vitest
- **AI Chatbot** (`web/lib/chat/`): Bedrock의 Haiku 5.5, DynamoDB(한도와 답 기억), 사이트 자료를 읽는 도구
- **인프라** (`infra/`): Terraform 1.14 이상, AWS provider 6.73대. 스택은 `base`, `edge`, `chat`, `pipeline` 넷이고 리전은 ap-northeast-2다
- **클러스터** (`k8s/`): kustomize 매니페스트. 웹 Deployment와 Ingress, Karpenter NodePool, 자동 갱신 CronJob
- **테스트**: pytest, vitest, 하니스 테스트는 Bash(`tests/run-all.sh`)

## Project Structure

```
src/reinvent/           콘텐츠 파이프라인. 수집기, 정규화, 글 생성, 버킷 미러, 자동 갱신, CLI
web/                    Next.js 사이트. 화면(app/, components/), 계산과 자료 읽기(lib/), AI Chatbot(lib/chat/)
infra/terraform/        Terraform 스택 넷: base, edge, chat, pipeline
k8s/                    클러스터 매니페스트: web(사이트), pipeline(자동 갱신 작업)
scripts/                이미지 빌드, 자료 올리기와 받기, 배포 확인, 로컬 미리보기, 비밀 검사, 작업 환경 준비
tools/                  PC용 자막 수집 도구, 글꼴 만들기, 카탈로그 접근 값 찾기
tests/                  pytest와 하니스 테스트(run-all.sh, hooks/, structure/)
docs/superpowers/       설계 문서(specs/)와 구현 계획(plans/)
docs/runbooks/          운영 절차: 배포, 카탈로그 접근 값
docs/architecture.md    전체 구조와 Mermaid 그림(영어와 한국어)
docs/reference/         층별 구현 참조
docs/decisions/         ADR. 지금은 템플릿만 있다
docs/onboarding.md      처음 작업하는 사람을 위한 안내
docs/api-reference.md   사이트의 HTTP 경로, 공개 자료 파일, CLI 명령
docs/design/prototype/  화면 시안
.claude/                Claude Code 설정(settings.json), 훅, 스킬, 명령, 에이전트
```

모듈은 `src`, `web`, `infra`, `k8s`, `scripts`, `tools`, `tests`이고 저마다 `CLAUDE.md`가 있다. `data/`와 `dist/`는 이 장비의 로컬 폴더이고 git이 추적하지 않는다.

## Conventions

### 승인이 필요한 일

아래 일은 사용자의 명시적인 승인을 받은 뒤에만 한다. 승인은 그 한 번에만 유효하고, 이전 승인은 다음 일로 이어지지 않는다.

- 클러스터를 바꾸는 일: 매니페스트 적용, 이미지 교체, 작업 실행(`k8s/web/install.sh apply`, `k8s/pipeline/install.sh apply`와 `run-now`)
- 이미지를 만들어 올리는 일: `scripts/build-web.sh`, `scripts/build-pipeline.sh`
- 버킷을 바꾸는 일: `scripts/publish-data.sh`, `scripts/push-captions.sh`
- `terraform apply`와 `terraform destroy`
- 돈이 드는 글 생성: `uv run reinvent generate-*`와 `refresh`
- `git push`. 강제 푸시는 하지 않는다

`.claude/settings.json`이 이 명령들에 확인을 묻게 해 두었다. 확인 창을 피하려고 다른 명령으로 돌아가지 않는다.

### 저장소와 출력에 넣지 않는 것

- 이 저장소는 공개 저장소다. 한 번 푸시한 값은 지워도 남는다고 보고 다룬다
- AWS 계정 ID, ARN, CloudFront 주소와 배포 ID, ALB 주소, 버킷 이름, 이미지 주소, 보안 그룹과 VPC의 ID, 공인 IP. 코드, 문서, 커밋 메시지, 보고 어디에도 쓰지 않는다
- 사이트 주소는 `terraform -chdir=infra/terraform/edge output -raw site_domain`으로 읽고, 사용자에게 답할 때만 말한다
- YouTube API 키, 카탈로그 접근 값, 대화 해시 비밀, 갱신 작업의 비밀. 값을 출력하거나 로그에 남기지 않는다. 키와 접근 값은 `~/.config/my-reinvent/` 아래에 있고 저장소 밖이다
- `terraform plan`의 출력. 파일이나 보고에 옮기지 않고, 저장한 plan 파일은 지운다
- 예시가 필요하면 문서용 계정 ID `123456789012`와 문서용 주소 `d111111abcdef8.cloudfront.net`만 쓴다
- 커밋 전에 `scripts/secret-scan.sh`가 올라가는 줄을 검사한다. `git commit --no-verify`는 쓰지 않는다

### 내용의 규칙

- AI Chatbot은 Haiku 5.5만 쓴다. 그 밖의 모든 글 생성은 Sonnet 5.6이다
- 세션 제목은 번역하지 않는다. What's New의 제목은 한국어로 옮기고 원문을 함께 둔다
- 사이트가 보여 주는 글은 미리 만들어 S3에 둔다. 화면을 열 때 모델을 부르지 않는다
- YouTube의 봇 확인을 우회하지 않는다. 자막은 사용자의 PC에서 받아 `tools/pc-captions/`의 도구로 올린다
- 생성한 글에 원문에 없는 숫자, 날짜, 리전 수를 쓰지 않는다. 검증에서 떨어진 답은 올리지 않는다

### 공유 클러스터와 AWS

- 클러스터 `ow-on-gpu`는 다른 실습과 함께 쓴다. `reinvent` 네임스페이스, `reinvent` NodePool과 EC2NodeClass, 서비스 계정 `web`과 `pipeline`의 Pod Identity 연결만 만들고 바꾸고 지운다
- 외부 접근 경로는 CloudFront, VPC origin, 내부 ALB, Pod 하나뿐이다. Pod는 사설 서브넷에 둔다
- 리전은 ap-northeast-2다. CloudFront의 WAF만 us-east-1에 있다
- Terraform 상태는 각 스택 폴더의 로컬 파일이다. apply 뒤에는 사본을 `~/.config/my-reinvent/tfstate-backup/`에 새로 둔다
- 클러스터를 정리하기 전에 이 사이트(매니페스트 둘과 Terraform 스택 넷)를 먼저 내린다

### 자료와 자동 갱신

- CronJob `refresh`가 하루 네 번 2026년 자료(카탈로그, 영상, What's New)를 다시 모으고 올린다
- 이 장비에서 2026년 자료를 손대거나 올리기 전에 `scripts/pull-data.sh --cluster`로 작업이 쓴 파일을 먼저 받는다. 인자 없는 `scripts/pull-data.sh`는 새 장비용이고 로컬의 올리지 않은 파일을 덮는다
- 갱신 작업이 도는 동안에는 올리지 않는다. 오래된 미러를 올리지 않고, `ALLOW_STALE=1`을 습관으로 쓰지 않는다
- 올리기 전에 `aws s3 sync --dryrun`으로 올라갈 파일과 지워질 파일을 먼저 본다

### 코드와 글

- 코드, 주석, 커밋 메시지는 영어, 문서는 한국어다. `README.md`, `CHANGELOG.md`, `docs/architecture.md`, `docs/reference/`는 영어와 한국어를 함께 쓴다
- 커밋 메시지는 Conventional Commits(`feat:`, `fix:`, `docs:`, `test:`, `chore:`)다. AI 도우미를 적는 줄(Co-Authored-By, Claude-Session)은 넣지 않는다. `commit-msg` 훅이 지운다
- 한국어 글에는 엠대시, 가운데점, 화살표, 장식용 이모지를 쓰지 않는다. 결론을 먼저 쓴다
- 화면의 문구는 `web/lib/text/ko.ts`와 `web/lib/text/en.ts`에 두고 두 파일의 키를 맞춘다
- 색과 크기는 `web/app/globals.css`의 토큰에서 가져온다
- 테스트를 먼저 쓴다. 화면을 바꿨으면 브라우저에서 본 뒤에 끝났다고 말한다

### 이 장비에서

- 프로세스를 명령줄 패턴으로 끝내지 않는다(`pkill -f` 금지). `ss -ltnp`로 포트를 쓰는 PID를 찾아 그 PID만 끝낸다
- uv 캐시를 지우지 않는다(`uv cache clean`, `uv cache prune`). 같은 장비의 다른 작업이 그 캐시를 쓴다
- 임시 파일은 저장소 밖에 둔다

## Key Commands

```bash
bash scripts/setup.sh                     # 도구 확인, uv sync, npm ci, git 훅 설치. AWS는 건드리지 않는다
uv run pytest -q                          # 파이프라인과 스크립트의 테스트
npm test --prefix web                     # 사이트의 테스트(vitest)
npm run typecheck --prefix web            # 타입 검사
bash tests/run-all.sh                     # 하니스 테스트: 훅, 비밀 검사, 프로젝트와 문서의 구조
uv run reinvent --help                    # CLI 명령 목록
scripts/pull-data.sh --cluster            # 갱신 작업이 쓴 2026년 파일 받기
scripts/preview-web.sh                    # 로컬 미리보기(빌드한 사이트와 로컬 자료)
scripts/verify-site.sh                    # 배포된 사이트를 밖에서 확인
bash scripts/secret-scan.sh               # 스테이징한 변경 검사(pre-commit 훅이 부른다)
```

배포 명령은 `docs/runbooks/deploy.md`에 순서대로 있고, 모두 승인이 필요하다.

```bash
scripts/build-web.sh                      # 웹 이미지 빌드와 올리기
k8s/web/install.sh diff                   # 적용 전에 차이 보기
k8s/web/install.sh apply                  # 웹 매니페스트 적용
scripts/publish-data.sh                   # 로컬 미러를 버킷에 올리기
scripts/build-pipeline.sh                 # 갱신 작업 이미지 빌드와 올리기
k8s/pipeline/install.sh apply             # 갱신 작업 매니페스트 적용
```

## Auto-Sync Rules

Plan 모드를 나온 뒤와 코드를 크게 바꾼 뒤에 아래 규칙을 따른다.

### Post-Plan Mode Actions

Plan 모드를 나와 구현을 시작하기 전에:

1. **구조가 바뀌는 결정**을 했으면 `docs/architecture.md`를 수정한다
2. **대안을 비교해 내린 결정**이면 `docs/decisions/ADR-NNN-title.md`를 만든다
3. **새 최상위 소스 디렉터리**를 만들면 그 디렉터리에 `CLAUDE.md`를 만들고 `.claude/hooks/check-doc-sync.sh`의 `SOURCE_ROOTS`에 넣는다
4. **운영 절차를 정했으면** `docs/runbooks/`에 런북을 만든다
5. **이 파일에 적은 명령이나 규칙이 바뀌면** 위 구역을 수정한다

### Code Change Sync Rules

| 바꾼 것 | 함께 수정할 것 |
|---|---|
| 공개 파일의 경로나 필드(`src/reinvent/normalize/`, `src/reinvent/store.py`) | `web/lib/`의 읽는 쪽, `docs/api-reference.md`, `docs/reference/data.md` |
| 생성 프롬프트와 검증(`src/reinvent/generate/`) | 그 생성기의 버전 상수, `docs/reference/agent-llm.md` |
| 수집기(`src/reinvent/collectors/`) | `docs/reference/data.md`, 갱신 작업 이미지(승인 필요) |
| CLI 명령(`src/reinvent/cli.py`) | `README.md`의 Usage, `docs/api-reference.md` |
| 사이트의 경로, 상태 코드, 응답 필드(`web/app/api/`, `web/lib/chat/`) | `docs/api-reference.md`, `docs/reference/api.md`, `docs/reference/agent-llm.md` |
| 화면(`web/app/`, `web/components/`, `web/app/globals.css`) | `docs/reference/frontend.md`, `docs/reference/ui.md` |
| 화면 문구(`web/lib/text/`) | 두 언어 파일의 키 |
| Terraform(`infra/terraform/`) | `docs/architecture.md`의 Infrastructure 표, `docs/reference/iac.md`, `docs/runbooks/deploy.md` |
| 콘텐츠 보안 정책(`infra/terraform/edge/content-security-policy.txt`) | `docs/reference/security.md`. 미리보기와 배포 확인은 같은 파일을 읽는다 |
| 매니페스트(`k8s/`) | `docs/runbooks/deploy.md`, `docs/reference/infrastructure.md` |
| 배포와 자료 스크립트의 단계와 인자(`scripts/`) | `docs/runbooks/deploy.md`, `docs/onboarding.md`, `README.md`의 Usage, `.claude/commands/deploy.md` |
| 비밀 검사와 git 훅 | 하니스 테스트(`tests/hooks/`), `docs/reference/security.md` |
| 환경 변수 | `.env.example`, `README.md`의 Configuration |
| 디렉터리 추가나 이름 변경 | 이 파일의 Project Structure, 그 모듈의 `CLAUDE.md` |

### ADR Numbering

`docs/decisions/ADR-*.md`에서 가장 큰 번호에 1을 더한다. 형식은 `ADR-NNN-concise-title.md`다.

## Implementation References

<!-- AUTO-MANAGED:references -->
층별 구현 참조는 `docs/reference/`에 있다. 색인은 [INDEX](docs/reference/INDEX.md)다.
- [Infrastructure](docs/reference/infrastructure.md)
- [Data](docs/reference/data.md)
- [API](docs/reference/api.md)
- [IaC](docs/reference/iac.md)
- [Frontend](docs/reference/frontend.md)
- [UI](docs/reference/ui.md)
- [Security](docs/reference/security.md)
- [Agent and LLM](docs/reference/agent-llm.md)
<!-- /AUTO-MANAGED -->
