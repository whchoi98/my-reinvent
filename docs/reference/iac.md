# Infrastructure as Code / IaC 구현 상세

<a href="#english"><img src="https://img.shields.io/badge/lang-English-blue.svg" alt="English"></a>
<a href="#korean"><img src="https://img.shields.io/badge/lang-한국어-red.svg" alt="한국어"></a>

<a id="english"></a>

## English

### 1. Overview
The AWS resources are four small Terraform stacks under `infra/terraform/`, applied in an order that follows what each one needs to exist first. Terraform needs version 1.14.0 or newer and the AWS provider 6.73 or a later 6.x release. State is a local file in each folder, which git does not track. The cluster itself is not managed here: the stacks look it up by name and add only two Pod Identity associations to it.

### 2. Components
| Component | Path | Purpose |
|---|---|---|
| Stack `base` | `infra/terraform/base/main.tf` | What must exist before the workload is applied: the repository of the web image, the content bucket and the security group of the internal ALB |
| Stack `chat` | `infra/terraform/chat/main.tf` | The table of the assistant, the role of the web pods, its Pod Identity association and the secret for hashing visitor addresses |
| Stack `edge` | `infra/terraform/edge/main.tf` | The public path: the VPC origin, the distribution, the web ACL, the response headers policy, the bucket policy and the bucket of request logs |
| Stack `pipeline` | `infra/terraform/pipeline/main.tf` | What the refresh job needs: its image repository, one secret without a value, its role and its Pod Identity association |
| Content security policy | `infra/terraform/edge/content-security-policy.txt` | Read by the `edge` stack and joined into one header value |
| Outputs | `infra/terraform/base/outputs.tf`, `infra/terraform/edge/outputs.tf`, `infra/terraform/chat/outputs.tf`, `infra/terraform/pipeline/outputs.tf` | The names the scripts need: repositories, the bucket, the table, the secret, the roles and the address of the site |
| Variables | `infra/terraform/edge/variables.tf` | Every stack has the region, the name prefix and the cluster name. `edge` adds the VPC name, the Ingress it looks for, the two rate limits of the firewall and the days request logs are kept |
| Role test | `tests/test_pipeline_role.py` | Reads the `pipeline` stack as text and checks that the role allows every upload of the job and nothing more |

### 3. Key Decisions
- The stacks are split by order. The ALB exists only after the Ingress is applied, and the `edge` stack finds it by the tags the load balancer controller puts on it, so `edge` comes after the workload. The rule that lets CloudFront reach the ALB is also in `edge`, because CloudFront creates its security group only when the first VPC origin is made.
- `chat`, `edge` and `pipeline` read the outputs of `base` from its local state file. There is no remote backend: the state files stay on the machine that applies them, and names with a random suffix (the two buckets) never reach the repository.
- The secret of the refresh job is created without a version. A value in Terraform would end up in the state, so `k8s/pipeline/install.sh put-secret` fills it from files in the home folder.
- The role of the refresh job lists the objects it may write and the folders it may delete from, for the event year only, and the trust policy names the namespace and the service account. The list is kept next to a pointer to the code that uploads, and a test compares the two.
- The role of the web pods reads only `public/` and may list the bucket only under that prefix. Without the list permission S3 answers 403 for a missing key, and a session that does not exist would read as one that is denied.
- The web ACL uses a second provider for us-east-1, the only region where a web ACL for CloudFront can be created.
- Both repositories can be deleted with images in them and the log bucket with its objects, so the site can be taken down in the reverse order of its creation. The content bucket has no such setting and must be emptied by hand first.

### 4. Code Pointers
- `infra/terraform/edge/main.tf`: `aws_cloudfront_distribution.site`, `aws_wafv2_web_acl.site` and `aws_vpc_security_group_ingress_rule.alb_from_cloudfront`
- `infra/terraform/pipeline/main.tf`: the lists `job_writes` and `job_deletes` in `locals`
- `infra/terraform/chat/main.tf`: the four statements of the web role
- `infra/terraform/base/main.tf`: `aws_security_group.alb` and its single egress rule
- `k8s/web/install.sh`: `read_output`, which reads the outputs the manifests need

### 5. Cross-references
- Related modules: `infra/CLAUDE.md`, `k8s/CLAUDE.md`
- Related documents: `docs/superpowers/specs/2026-11-18-my-reinvent-design.md` (section 10), `docs/superpowers/plans/2026-11-18-stage2-infra-skeleton.md`, `docs/superpowers/plans/2026-11-18-chatbot.md`, `docs/superpowers/plans/2026-11-18-auto-refresh.md`
- Related ADRs: none yet
- Related runbooks: `docs/runbooks/deploy.md` (the order of a first deployment and of taking the site down)

<a id="korean"></a>

## 한국어

### 1. 개요
AWS 리소스는 `infra/terraform/` 아래의 작은 Terraform 스택 넷이고 각 스택에 먼저 있어야 하는 것을 따라 순서대로 적용합니다. Terraform은 1.14.0 이상, AWS provider는 6.73 이상의 6.x 버전이 필요합니다. 상태는 폴더마다 로컬 파일로 두며 git이 추적하지 않습니다. 클러스터 자체는 여기서 관리하지 않습니다. 스택은 클러스터를 이름으로 찾고 Pod Identity 연결 둘만 더합니다.

### 2. 구성요소
| 구성요소 | 경로 | 목적 |
|---|---|---|
| 스택 `base` | `infra/terraform/base/main.tf` | 워크로드를 적용하기 전에 있어야 하는 것입니다. 웹 이미지 저장소, 콘텐츠 버킷, 내부 ALB의 보안 그룹을 만듭니다 |
| 스택 `chat` | `infra/terraform/chat/main.tf` | AI 도우미의 테이블, 웹 Pod의 역할, 그 Pod Identity 연결, 방문자 주소를 해시할 때 쓰는 비밀 값을 만듭니다 |
| 스택 `edge` | `infra/terraform/edge/main.tf` | 공개 경로입니다. VPC origin, 배포, 웹 ACL, 응답 헤더 정책, 버킷 정책, 요청 로그 버킷을 만듭니다 |
| 스택 `pipeline` | `infra/terraform/pipeline/main.tf` | 갱신 작업에 필요한 것입니다. 이미지 저장소, 값이 없는 비밀 하나, 역할, Pod Identity 연결을 만듭니다 |
| 콘텐츠 보안 정책 | `infra/terraform/edge/content-security-policy.txt` | `edge` 스택이 읽어 헤더 값 하나로 잇습니다 |
| 출력 | `infra/terraform/base/outputs.tf`, `infra/terraform/edge/outputs.tf`, `infra/terraform/chat/outputs.tf`, `infra/terraform/pipeline/outputs.tf` | 스크립트에 필요한 이름입니다. 저장소, 버킷, 테이블, 비밀, 역할, 사이트 주소가 있습니다 |
| 변수 | `infra/terraform/edge/variables.tf` | 리전, 이름 접두어, 클러스터 이름은 모든 스택에 있습니다. `edge`에는 VPC 이름, 찾을 Ingress, 방화벽의 속도 제한 둘, 요청 로그 보존 일수가 더 있습니다 |
| 역할 테스트 | `tests/test_pipeline_role.py` | `pipeline` 스택을 글로 읽어 역할이 작업의 모든 올리기를 허용하고 그 밖의 것은 허용하지 않는지 확인합니다 |

### 3. 주요 결정
- 스택은 순서에 따라 나눴습니다. ALB는 Ingress를 적용해야 생기고 `edge` 스택은 로드 밸런서 컨트롤러가 붙인 태그로 ALB를 찾으므로 `edge`는 워크로드 다음입니다. CloudFront가 ALB에 닿게 하는 규칙도 `edge`에 있습니다. CloudFront가 첫 VPC origin을 만들 때에야 자기 보안 그룹을 만들기 때문입니다.
- `chat`, `edge`, `pipeline`은 `base`의 출력을 로컬 상태 파일에서 읽습니다. 원격 백엔드는 없습니다. 상태 파일은 적용한 장비에만 남고 무작위 접미어가 붙은 이름(버킷 둘)은 저장소에 들어오지 않습니다.
- 갱신 작업의 비밀은 버전 없이 만듭니다. Terraform에 값을 주면 상태에 남으므로 `k8s/pipeline/install.sh put-secret`이 홈 폴더의 파일에서 읽어 채웁니다.
- 갱신 작업의 역할에는 쓸 수 있는 객체와 지울 수 있는 폴더를 행사 연도에 한해 나열했고 신뢰 정책은 네임스페이스와 서비스 계정을 지정합니다. 목록 옆에 올리기 코드의 위치를 적어 두었고 테스트가 둘을 비교합니다.
- 웹 Pod의 역할은 `public/`만 읽고 그 경로 아래만 나열할 수 있습니다. 나열 권한이 없으면 S3가 없는 키에 403으로 답해, 없는 세션이 거부된 세션처럼 읽힙니다.
- 웹 ACL은 us-east-1을 가리키는 두 번째 provider를 씁니다. CloudFront용 웹 ACL을 만들 수 있는 리전이 그곳뿐입니다.
- 저장소 둘은 이미지가 있어도, 로그 버킷은 객체가 있어도 지울 수 있어 사이트를 만든 순서의 반대로 내릴 수 있습니다. 콘텐츠 버킷에는 이 설정이 없으므로 먼저 손으로 비워야 합니다.

### 4. 코드 포인터
- `infra/terraform/edge/main.tf`: `aws_cloudfront_distribution.site`, `aws_wafv2_web_acl.site`, `aws_vpc_security_group_ingress_rule.alb_from_cloudfront`
- `infra/terraform/pipeline/main.tf`: `locals`의 `job_writes`와 `job_deletes` 목록
- `infra/terraform/chat/main.tf`: 웹 역할의 구문 넷
- `infra/terraform/base/main.tf`: `aws_security_group.alb`와 하나뿐인 나가는 규칙
- `k8s/web/install.sh`: 매니페스트에 필요한 출력을 읽는 `read_output`

### 5. 상호 참조
- 관련 모듈: `infra/CLAUDE.md`, `k8s/CLAUDE.md`
- 관련 문서: `docs/superpowers/specs/2026-11-18-my-reinvent-design.md`(10장), `docs/superpowers/plans/2026-11-18-stage2-infra-skeleton.md`, `docs/superpowers/plans/2026-11-18-chatbot.md`, `docs/superpowers/plans/2026-11-18-auto-refresh.md`
- 관련 ADR: 아직 없음
- 관련 런북: `docs/runbooks/deploy.md`(처음 배포하는 순서와 사이트를 내리는 순서)
