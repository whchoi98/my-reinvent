# Infrastructure / 인프라 구현 상세

<a href="#english"><img src="https://img.shields.io/badge/lang-English-blue.svg" alt="English"></a>
<a href="#korean"><img src="https://img.shields.io/badge/lang-한국어-red.svg" alt="한국어"></a>

<a id="english"></a>

## English

### 1. Overview
The site runs as two containers on a shared EKS cluster: the Next.js server behind an internal ALB, and the refresh job as a CronJob. Both run on arm64 nodes of one Karpenter NodePool that only this project uses. Images are built on an arm64 machine and pushed to ECR, and the manifests are rendered with values that are not committed. The AWS resources around the cluster are described in [iac.md](iac.md).

### 2. Components
| Component | Path | Purpose |
|---|---|---|
| Web image | `web/Dockerfile` | Three stages on the Node 24 slim image: install from the lock file, build, and a runner that holds the standalone server, runs as the user `node` and listens on port 3000 |
| Refresh image | `Dockerfile.pipeline` | Python 3.12 slim with uv 0.10.9: the project environment from `uv.lock` without the dev group, the AWS CLI in an environment of its own, bytecode compiled at build time, user 1000 |
| Job entrypoint | `scripts/refresh-entrypoint.sh` | Reads the one secret, exports its three values and runs `reinvent refresh`. It never prints a value of the secret |
| Build scripts | `scripts/build-web.sh`, `scripts/build-pipeline.sh` | Build on this machine (arm64 only), push with a UTC timestamp as the tag and write the image reference to a file git does not track |
| Nodes | `k8s/web/nodepool.yaml` | EC2NodeClass and NodePool `reinvent`: arm64, on-demand, c and m families newer than generation 6 with two vCPUs, a taint, a CPU limit of 8, and consolidation only when a node has been empty for 30 minutes |
| Web workload | `k8s/web/web.yaml` | Deployment, Service, PodDisruptionBudget, HorizontalPodAutoscaler and the Ingress of the internal ALB, with probes on `/healthz` |
| Refresh job | `k8s/pipeline/pipeline.yaml` | CronJob `refresh` at minute 5 of hours 0, 6, 12 and 18 UTC: no overlap, no retry, 90 minutes at most |
| Install scripts | `k8s/web/install.sh`, `k8s/pipeline/install.sh` | `render`, `diff` and `apply` the manifests with values read from Terraform outputs. The pipeline script also has `put-secret` and `run-now` |
| Local preview | `scripts/preview-web.sh`, `scripts/preview-site.mjs` | Serve the production build on this machine, with the local data mirror behind the same paths and security headers as the deployed site |

### 3. Key Decisions
- Everything is arm64. The nodes are Graviton instances, so the build scripts refuse to run on another architecture instead of producing an image that cannot start.
- A rollout takes no pod out of rotation early: `maxUnavailable` is 0, the namespace asks the load balancer controller for a readiness gate, the budget keeps one pod available, and a pod sleeps 15 seconds before it stops so that the ALB has deregistered it.
- The keep-alive timeout of the server (125 seconds) is longer than the idle timeout of the ALB (120 seconds), so the load balancer never reuses a connection the server has already closed.
- The web pods are spread over at least two zones, and the autoscaler keeps between 2 and 6 replicas at 70% CPU.
- Both containers have a read-only root file system. The web pod writes to two `emptyDir` volumes (`/tmp` and the Next.js cache), the job to `/data` and `/tmp`, and the job image compiles its bytecode at build time because it cannot write any at run time.
- A refresh never overlaps another and is never retried by Kubernetes: `concurrencyPolicy: Forbid`, `backoffLimit: 0` and `activeDeadlineSeconds: 5400`. What a run could not finish waits for the next scheduled run.
- `run-now` refuses to start a one-off job within 90 minutes before a scheduled start, unless `FORCE=1` is set: `concurrencyPolicy: Forbid` does not see a job made by hand, so a manual run still going at a scheduled start would run beside the scheduled one.
- A refresh carries the note that keeps Karpenter from disrupting its node: an evicted run only wastes the model calls it made.

### 4. Code Pointers
- `k8s/web/web.yaml`: the Deployment (environment, probes, security context) and the annotations of the Ingress
- `k8s/pipeline/pipeline.yaml`: the schedule, the limits of a run and the volumes
- `k8s/pipeline/install.sh`: `run-now` and the check against the schedule
- `Dockerfile.pipeline`: the two environments and the compile step
- `scripts/preview-site.mjs`: the stand-in for the distribution used by the local preview

### 5. Cross-references
- Related modules: `k8s/CLAUDE.md`, `scripts/CLAUDE.md`, `infra/CLAUDE.md`
- Related documents: `docs/superpowers/specs/2026-11-18-my-reinvent-design.md` (section 10), `docs/superpowers/plans/2026-11-18-stage2-infra-skeleton.md`, `docs/superpowers/plans/2026-11-18-auto-refresh.md`
- Related ADRs: none yet
- Related runbooks: `docs/runbooks/deploy.md`

<a id="korean"></a>

## 한국어

### 1. 개요
사이트는 함께 쓰는 EKS 클러스터에서 컨테이너 둘로 돕니다. 하나는 내부 ALB 뒤의 Next.js 서버이고 하나는 CronJob으로 도는 갱신 작업입니다. 둘 다 이 프로젝트만 쓰는 Karpenter NodePool의 arm64 노드에서 돕니다. 이미지는 arm64 장비에서 빌드해 ECR에 올리고 매니페스트는 커밋하지 않는 값으로 채워서 적용합니다. 클러스터 주변의 AWS 리소스는 [iac.md](iac.md)에 적었습니다.

### 2. 구성요소
| 구성요소 | 경로 | 목적 |
|---|---|---|
| 웹 이미지 | `web/Dockerfile` | Node 24 slim 이미지 위의 세 단계입니다. 잠금 파일로 설치하고 빌드하고 실행 단계에는 standalone 서버만 둡니다. 사용자 `node`로 돌고 3000번 포트를 엽니다 |
| 갱신 이미지 | `Dockerfile.pipeline` | Python 3.12 slim과 uv 0.10.9를 씁니다. dev 그룹을 뺀 프로젝트 환경을 `uv.lock`으로 만들고 AWS CLI는 별도 환경에 두고 바이트코드를 빌드 때 컴파일합니다. 사용자는 1000입니다 |
| 작업 진입점 | `scripts/refresh-entrypoint.sh` | 비밀 하나를 읽어 값 셋을 환경 변수로 내보내고 `reinvent refresh`를 실행합니다. 비밀 값은 출력하지 않습니다 |
| 빌드 스크립트 | `scripts/build-web.sh`, `scripts/build-pipeline.sh` | 이 장비(arm64만)에서 빌드해 UTC 시각을 태그로 올리고 이미지 참조를 git이 추적하지 않는 파일에 적습니다 |
| 노드 | `k8s/web/nodepool.yaml` | EC2NodeClass와 NodePool `reinvent`입니다. arm64, 온디맨드, 6세대보다 새로운 c와 m 계열의 vCPU 두 개 인스턴스를 쓰고 taint와 CPU 한도 8이 있으며 노드가 30분 동안 비었을 때만 정리합니다 |
| 웹 워크로드 | `k8s/web/web.yaml` | Deployment, Service, PodDisruptionBudget, HorizontalPodAutoscaler, 내부 ALB의 Ingress입니다. 프로브는 `/healthz`를 봅니다 |
| 갱신 작업 | `k8s/pipeline/pipeline.yaml` | CronJob `refresh`가 UTC 0시, 6시, 12시, 18시의 5분에 돕니다. 겹쳐 돌지 않고 재시도하지 않고 길어도 90분입니다 |
| 설치 스크립트 | `k8s/web/install.sh`, `k8s/pipeline/install.sh` | Terraform 출력에서 읽은 값으로 매니페스트를 `render`, `diff`, `apply`합니다. pipeline 쪽에는 `put-secret`과 `run-now`도 있습니다 |
| 로컬 미리보기 | `scripts/preview-web.sh`, `scripts/preview-site.mjs` | 프로덕션 빌드를 이 장비에서 띄웁니다. 로컬 데이터 미러를 배포된 사이트와 같은 경로와 보안 헤더로 내보냅니다 |

### 3. 주요 결정
- 모두 arm64입니다. 노드가 Graviton 인스턴스이므로 빌드 스크립트는 다른 아키텍처에서 실행을 거부합니다. 시작하지 못할 이미지를 만들지 않기 위해서입니다.
- 롤아웃 중에 Pod를 일찍 빼지 않습니다. `maxUnavailable`은 0이고 네임스페이스가 로드 밸런서 컨트롤러에 readiness gate를 요청합니다. 예산이 Pod 하나를 남깁니다. Pod는 멈추기 전에 15초를 기다려 ALB가 등록을 해제할 시간을 줍니다.
- 서버의 keep-alive 시간(125초)이 ALB의 유휴 시간(120초)보다 깁니다. 서버가 이미 닫은 연결을 로드 밸런서가 다시 쓰는 일이 없습니다.
- 웹 Pod는 가용 영역 둘 이상에 나누어 두고 오토스케일러가 CPU 70%를 기준으로 복제본을 2개에서 6개 사이로 유지합니다.
- 두 컨테이너 모두 루트 파일 시스템이 읽기 전용입니다. 웹 Pod는 `emptyDir` 볼륨 둘(`/tmp`와 Next.js 캐시)에, 작업은 `/data`와 `/tmp`에 씁니다. 작업 이미지는 실행 중에 바이트코드를 쓸 수 없어 빌드 때 컴파일합니다.
- 갱신은 다른 갱신과 겹치지 않고 쿠버네티스가 재시도하지 않습니다. `concurrencyPolicy: Forbid`, `backoffLimit: 0`, `activeDeadlineSeconds: 5400`을 씁니다. 한 번의 실행이 끝내지 못한 일은 다음 예약 실행이 이어받습니다.
- `run-now`는 예약 시작 90분 전부터는 일회성 작업을 시작하지 않습니다. `FORCE=1`을 붙이면 시작합니다. `concurrencyPolicy: Forbid`는 손으로 만든 작업을 보지 못하므로, 예약 시각까지 끝나지 않은 수동 실행은 예약 실행과 동시에 돌게 됩니다.
- 갱신 Pod에는 Karpenter가 그 노드를 정리하지 못하게 하는 표시가 있습니다. 중간에 쫓겨난 실행은 그때까지의 모델 호출만 낭비합니다.

### 4. 코드 포인터
- `k8s/web/web.yaml`: Deployment(환경 변수, 프로브, 보안 컨텍스트)와 Ingress의 annotation
- `k8s/pipeline/pipeline.yaml`: 일정, 실행의 한도, 볼륨
- `k8s/pipeline/install.sh`: `run-now`와 일정 확인
- `Dockerfile.pipeline`: 두 환경과 컴파일 단계
- `scripts/preview-site.mjs`: 로컬 미리보기가 쓰는 배포 대역

### 5. 상호 참조
- 관련 모듈: `k8s/CLAUDE.md`, `scripts/CLAUDE.md`, `infra/CLAUDE.md`
- 관련 문서: `docs/superpowers/specs/2026-11-18-my-reinvent-design.md`(10장), `docs/superpowers/plans/2026-11-18-stage2-infra-skeleton.md`, `docs/superpowers/plans/2026-11-18-auto-refresh.md`
- 관련 ADR: 아직 없음
- 관련 런북: `docs/runbooks/deploy.md`
