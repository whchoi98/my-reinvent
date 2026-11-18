# 배포 절차

사이트는 CloudFront, 내부 ALB, EKS의 `reinvent` 네임스페이스, S3 버킷으로 이루어진다. 배포는 사용자의 승인을 받은 뒤에만 실행한다.

## 구성

| 위치 | 내용 |
|---|---|
| `infra/terraform/base` | 이미지 저장소(ECR), 콘텐츠 버킷(S3), 내부 ALB의 보안 그룹 |
| `k8s/web` | 전용 NodePool, 웹 Deployment와 Service, 내부 ALB를 만드는 Ingress |
| `infra/terraform/edge` | CloudFront 배포, VPC origin, WAF, 버킷 정책, 보안 응답 헤더, 요청 로그 버킷 |
| `scripts/` | 이미지 빌드, 데이터 올리기, 배포 확인, 로컬 미리보기 |

Terraform 상태는 각 폴더의 로컬 파일이고 git이 추적하지 않는다. 배포 주소, 계정 ID, 이미지 주소는 저장소에 적지 않는다.

## 처음 배포

내부 ALB는 Ingress를 적용해야 생기고, CloudFront는 그 ALB를 찾아 연결한다. 그래서 순서를 지킨다.

```bash
# 1. 기반 자원
terraform -chdir=infra/terraform/base init
terraform -chdir=infra/terraform/base apply

# 2. 이미지
scripts/build-web.sh

# 3. 클러스터 접속 정보와 워크로드
aws eks update-kubeconfig --region ap-northeast-2 --name ow-on-gpu --kubeconfig .kubeconfig
k8s/web/install.sh diff
k8s/web/install.sh apply

# 4. 공개 경로
terraform -chdir=infra/terraform/edge init
terraform -chdir=infra/terraform/edge apply

# 5. 데이터
scripts/publish-data.sh

# 6. 확인
scripts/verify-site.sh
```

- 3번에서 Karpenter가 Graviton 노드를 새로 띄우므로 몇 분 걸린다.
- 4번의 CloudFront 배포는 10분 안팎 걸린다.
- 주소는 `terraform -chdir=infra/terraform/edge output -raw site_domain`으로 본다.

## 배포 전 확인

`scripts/preview-web.sh`는 웹을 빌드해 `http://127.0.0.1:3210`에서 연다. `/data/*`와 `/img/*`는 로컬의 `data/public/`에서 답하고 응답 헤더는 배포와 같고, HTTPS에서만 뜻이 있는 `Strict-Transport-Security`만 다르다. 화면을 고친 뒤에는 여기서 먼저 확인한다.

## 다시 배포

| 바뀐 것 | 실행할 것 |
|---|---|
| 웹 코드 | `scripts/build-web.sh`, `k8s/web/install.sh diff`, `k8s/web/install.sh apply` |
| 데이터 | `uv run reinvent build --year <연도>`, `uv run reinvent build-whatsnew --year <연도>`, `scripts/publish-data.sh` |
| 새 기기, 또는 `data/`를 지운 뒤 | 먼저 `scripts/pull-data.sh`로 `raw/`, `work/`, 그림을 내려받는다. 그러지 않고 `build`와 `publish-data.sh`를 돌리면 생성한 한국어 글이 없는 데이터가 만들어지고, `publish-data.sh`가 올리기를 거부한다 |
| 생성한 글과 썸네일 | `uv run reinvent generate-abstracts --year 2026`, `uv run reinvent generate-whatsnew --year <연도>`, `uv run reinvent collect-thumbnails --year 2025`을 돌린 뒤 위의 데이터 줄을 실행한다. 생성 명령은 Bedrock의 Sonnet 5.5를 부르므로 비용이 든다. 이미 만든 항목은 다시 만들지 않는다 |
| 2025 세션의 요약과 상세 정리 | `uv run reinvent generate-sessions --year 2025`(자막이 있고 기록이 없는 세션 전부) 또는 `--keys 2025-AIM331,2025-CMP307`(고른 세션)을 돌린 뒤 `build`와 `publish-data.sh`를 실행한다. 세션 하나에 Sonnet 5.5를 세 번 부르고 공개 단가로 0.2달러 안팎이 든다. 전체는 1,027개라 몇 시간이 걸린다. 중간에 멈춰도 끝난 세션은 남고, 다시 실행하면 남은 세션만 한다. 실패한 세션은 로그에 이유가 나오고 다시 실행하면 다시 시도한다 |
| 매니페스트 | `k8s/web/install.sh diff`, `k8s/web/install.sh apply` |
| CloudFront, WAF | `terraform -chdir=infra/terraform/edge apply` |

데이터는 CloudFront가 5분 동안, 그림은 하루 동안 캐시한다. 데이터는 올린 뒤 5분 안에 반영된다.

## 내리기

만든 순서의 반대로 지운다. 버킷에는 내용이 있으므로 Terraform이 지우지 못한다. 버킷을 지우려면 먼저 내용을 직접 비운다.

```bash
terraform -chdir=infra/terraform/edge destroy
k8s/web/install.sh render | kubectl --kubeconfig .kubeconfig delete -f -
terraform -chdir=infra/terraform/base destroy
```

## 주의

- `work/`는 한 곳에서만 쓴다. 지금은 이 저장소의 `data/work/`이고, 생성 작업을 클러스터로 옮기면 그쪽이 쓰고 로컬은 `pull-data.sh`로 받기만 한다.
- 클러스터 `ow-on-gpu`는 다른 실습과 함께 쓴다. `reinvent` 네임스페이스와 `reinvent` NodePool 밖의 자원은 건드리지 않는다.
- `infra/terraform/edge`는 Ingress가 만든 ALB를 태그로 찾는다. Ingress를 지우고 다시 만들면 ALB가 바뀌므로 `edge`를 다시 적용한다.
- WAF는 IP 하나가 5분에 10,000번 넘게 요청하면 막는다. 행사장처럼 여러 사람이 같은 IP로 접속하는 환경을 고려해 높게 잡았다. 값은 `waf_rate_limit` 변수로 바꾼다.
- 처음 배포할 때는 `reinvent` 네임스페이스가 아직 없어서 `k8s/web/install.sh diff`가 오류로 끝난다. 그때는 `k8s/web/install.sh render`의 출력을 확인하고 적용한다.
- 클러스터 `ow-on-gpu`를 정리하기 전에 이 사이트를 먼저 내린다. 순서가 바뀌면 ALB와 보안 그룹, 노드가 남아 VPC를 지울 수 없다.
- 서비스 워커의 저장 규칙을 바꾸면 `web/public/sw.js`의 `VERSION`을 올린다. 올리지 않으면 이미 설치된 브라우저가 옛 규칙의 저장분을 계속 쓴다.
- `terraform plan -out`으로 저장한 plan 파일에는 계정 값이 들어 있다. git이 무시하지만 적용한 뒤에는 지운다.
- 요청 로그는 `terraform -chdir=infra/terraform/edge output -raw log_bucket`의 버킷 `cloudfront/` 아래에 쌓이고 90일 뒤 지워진다. 로그에는 접속 IP가 들어 있다.
- 콘텐츠 보안 정책은 `infra/terraform/edge/content-security-policy.txt`에 있다. Terraform, 로컬 미리보기, 배포 확인이 모두 이 파일을 읽는다.
