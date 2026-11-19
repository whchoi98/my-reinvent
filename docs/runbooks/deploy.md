# 배포 절차

사이트는 CloudFront, 내부 ALB, EKS의 `reinvent` 네임스페이스, S3 버킷으로 이루어진다. 배포는 사용자의 승인을 받은 뒤에만 실행한다.

## 구성

| 위치 | 내용 |
|---|---|
| `infra/terraform/base` | 이미지 저장소(ECR), 콘텐츠 버킷(S3), 내부 ALB의 보안 그룹 |
| `infra/terraform/chat` | AI 도우미의 DynamoDB 테이블, `web` Pod의 IAM 역할, 역할을 `reinvent` 네임스페이스의 `web` 서비스 계정에 잇는 Pod Identity 연결 |
| `infra/terraform/pipeline` | 자동 갱신 작업의 이미지 저장소(ECR), 비밀 하나(Secrets Manager, 값 없이 생성), `pipeline` 서비스 계정의 IAM 역할과 Pod Identity 연결 |
| `k8s/pipeline` | 자동 갱신 CronJob `refresh`와 서비스 계정 `pipeline`, 설치 스크립트 |
| `k8s/web` | 전용 NodePool, 웹 Deployment와 Service, 내부 ALB를 만드는 Ingress |
| `infra/terraform/edge` | CloudFront 배포, VPC origin, WAF(공통 규칙, 전체 속도 제한, `/api/chat` 속도 제한), 버킷 정책, 보안 응답 헤더, 요청 로그 버킷 |
| `scripts/` | 이미지 빌드, 데이터 올리기, 배포 확인, 로컬 미리보기 |

Terraform 상태는 각 폴더의 로컬 파일이고 git이 추적하지 않는다. 배포 주소, 계정 ID, 이미지 주소는 저장소에 적지 않는다.

## 처음 배포

내부 ALB는 Ingress를 적용해야 생기고, CloudFront는 그 ALB를 찾아 연결한다. 그래서 순서를 지킨다.

```bash
# 1. 기반 자원
terraform -chdir=infra/terraform/base init
terraform -chdir=infra/terraform/base apply

# 2. AI 도우미의 테이블과 권한 (base의 상태를 읽으므로 base 다음에 적용한다)
terraform -chdir=infra/terraform/chat init
terraform -chdir=infra/terraform/chat apply

# 3. 이미지
scripts/build-web.sh

# 4. 클러스터 접속 정보와 워크로드
aws eks update-kubeconfig --region ap-northeast-2 --name ow-on-gpu --kubeconfig .kubeconfig
k8s/web/install.sh diff
k8s/web/install.sh apply

# 5. 공개 경로
terraform -chdir=infra/terraform/edge init
terraform -chdir=infra/terraform/edge apply

# 6. 데이터
scripts/publish-data.sh

# 7. 확인
scripts/verify-site.sh
```

- `k8s/web/install.sh`는 `chat`의 `chat_table`과 `base`의 `content_bucket` 출력을 읽어 Pod의 환경 변수로 넣는다. 2번을 건너뛰면 어떤 출력이 없는지 한 줄을 알리고 멈춘다.
- 4번에서 Karpenter가 Graviton 노드를 새로 띄우므로 몇 분 걸린다.
- 5번의 CloudFront 배포는 10분 안팎 걸린다.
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
| What's New의 정리(공지별 한국어와 영어 글) | `uv run reinvent generate-insights --year <연도>`를 돌린 뒤 `build-whatsnew`와 `publish-data.sh`를 실행한다. 공지 한 건에 Sonnet 5.5를 한 번 불러 두 언어를 함께 받고 공개 단가로 0.022달러 안팎이 든다. 이미 만든 공지는 다시 만들지 않는다 |
| What's New 갱신 | 아래 "What's New 갱신"의 순서를 따른다 |
| 2025 세션의 요약과 상세 정리 | `uv run reinvent generate-sessions --year 2025`(자막이 있고 기록이 없는 세션 전부) 또는 `--keys 2025-AIM331,2025-CMP307`(고른 세션)을 돌린 뒤 `build`와 `publish-data.sh`를 실행한다. 세션 하나에 Sonnet 5.5를 세 번 부르고 공개 단가로 0.2달러 안팎이 든다. 전체는 1,027개라 몇 시간이 걸린다. 중간에 멈춰도 끝난 세션은 남고, 다시 실행하면 남은 세션만 한다. 실패한 세션은 로그에 이유가 나오고 다시 실행하면 다시 시도한다 |
| AI 도우미를 처음 켜거나 권한, 비밀 값이 바뀜 | 아래 "AI 도우미 켜기"의 순서를 따른다 |
| 매니페스트 | `k8s/web/install.sh diff`, `k8s/web/install.sh apply` |
| CloudFront, WAF | `terraform -chdir=infra/terraform/edge apply` |

데이터는 CloudFront가 5분 동안, 그림은 하루 동안 캐시한다. 데이터는 올린 뒤 5분 안에 반영된다.

## What's New 갱신

공지를 새로 모으고 정리를 만들어 올리는 순서는 다음과 같다. 앞 단계가 끝나야 다음 단계가 의미가 있다.

1. `uv run reinvent collect-whatsnew --year <연도>`: AWS의 What's New 목록과 본문을 모은다.
2. `uv run reinvent generate-whatsnew --year <연도>`: 제목과 요약의 한국어 글을 만든다.
3. `uv run reinvent generate-insights --year <연도>`: 공지별 한국어와 영어 정리를 만든다.
4. `uv run reinvent build-whatsnew --year <연도>`: 공개 파일을 만든다.
5. `scripts/publish-data.sh`: 공개 파일을 올린다.

대상 기간은 2025가 한 해 전체이고 2026이 10월 1일부터 12월 31일이다. 공개 파일은 `public/data/whatsnew/` 아래에 네 가지다.

| 파일 | 내용 |
|---|---|
| `<연도>.json` | 전체 목록. 챗봇 서버가 읽는다 |
| `<연도>/index.json` | 범주, 달별 건수, 최신 공지 8건 |
| `<연도>/months/<YYYY-MM>.json` | 한 달의 공지 목록 |
| `<연도>/items/<id>.json` | 공지 하나의 상세와 정리 |

정리 한 건의 비용은 약 0.022달러다. 배포 뒤에는 `scripts/verify-site.sh`가 연도마다 색인, 첫 달 파일, 첫 공지의 상세 파일과 화면이 열리는지 확인한다.

## AI 도우미 켜기

이미 떠 있는 사이트에 도우미를 켜는 순서다. 순서를 지켜야 하는 이유가 있다.

1. `terraform -chdir=infra/terraform/chat init`, `terraform -chdir=infra/terraform/chat apply`. 테이블, 역할, Pod Identity 연결, 방문자 해시용 비밀 값을 만든다. 3번의 `install.sh`가 이 출력을 읽으므로 가장 먼저 한다.
2. `terraform -chdir=infra/terraform/edge apply`. `/api/chat`의 속도 제한 규칙이 있어야 하므로 엔드포인트가 답하기 전에 적용한다.
3. 되돌릴 때를 위해 먼저 `cat k8s/web/.image`로 지금 이미지 태그를 적어 둔다. 그다음 `scripts/build-web.sh`, `k8s/web/install.sh diff`, `k8s/web/install.sh apply`.
4. 이미지나 매니페스트는 그대로이고 연결이나 비밀 값만 바뀌었다면 `kubectl -n reinvent rollout restart deploy/web`을 실행한다. Pod는 시작할 때 Pod Identity 자격 증명을 받는다.
5. `scripts/verify-site.sh`를 실행하고 Pod 로그에 DynamoDB나 Bedrock 오류가 없는지 본다. 도우미는 저장소가 실패해도 답하므로 테이블 이름이 틀리거나 권한이 빠지면 로그에서만 보인다.

`install.sh apply`는 비밀 값을 `reinvent` 네임스페이스의 Secret `web-chat`(키 `hashSecret`)으로 만들거나 갱신한다. `render`와 `diff`는 값을 출력하지 않는다.

다시 끄는 방법은 둘 중 하나다.

- 적어 둔 태그를 `k8s/web/.image`에 쓰고 `k8s/web/install.sh apply`를 실행한다.
- `kubectl -n reinvent rollout undo deploy/web`을 실행한다.

테이블, 역할, WAF 규칙은 그대로 둬도 된다. 쓰이지 않는 동안 비용이 거의 들지 않는다.

## AI 도우미의 한도와 비용

한도는 `web` Deployment의 환경 변수로 바꾼다. 값이 숫자가 아니거나 0 이하면 기본값을 쓴다. 값을 바꾸려면 `k8s/web/web.yaml`의 `env`에 줄을 더하고 `k8s/web/install.sh apply`를 실행한다.

| 환경 변수 | 기본값 | 뜻 |
|---|---|---|
| `CHAT_IP_LIMIT` | 20 | 방문자 한 명이 한 구간에 보낼 수 있는 질문 수 |
| `CHAT_IP_WINDOW_SEC` | 600 | 위 구간의 길이(초) |
| `CHAT_DAILY_BUDGET_USD` | 10 | 하루(UTC) 모델 사용 예산(달러). 넘으면 안내 문구를 돌려준다 |
| `CHAT_CACHE_TTL_SEC` | 86400 | 같은 첫 질문의 답을 저장해 두는 시간(초) |

배포한 매니페스트는 `CHAT_IP_LIMIT`을 60으로 둔다(2026-11-18, 사용자가 증설을 요청). 여러 사람이 같은 주소로 나오는 곳을 고려한 값이다. WAF의 `/api/chat` 규칙(5분 100회)보다 높이려면 그 규칙도 함께 올린다.

- 비용 상한은 하루 예산 10달러다. 한 달 내내 한도에 닿아도 모델 비용은 300달러 안팎이다. 실제로는 답 캐시와 짧은 질문 덕분에 훨씬 적다. Haiku 5.5의 공개 단가는 100만 토큰당 입력 0.10달러, 출력 0.50달러다.
- 하루 예산은 DynamoDB 테이블에 마이크로달러로 쌓는다. Pod마다 따로 세지 않으므로 Pod 수를 늘려도 상한은 같다.
- WAF의 `/api/chat` 속도 제한은 IP 하나에 5분 100회다. `infra/terraform/edge`의 `waf_chat_rate_limit` 변수로 바꾸고 `edge`를 다시 적용한다. WAF가 먼저 막고, 그다음 Pod의 방문자별 한도와 하루 예산이 막는다.
- 테이블은 요청 수(방문자와 날짜를 해시한 값만 쓴다), 하루 사용액, 답 캐시를 담고 `expiresAt`이 지나면 지운다. 대화 내용은 저장하지 않는다.
- Pod의 권한은 Haiku 5.5 호출, 이 테이블의 읽기와 쓰기, 콘텐츠 버킷 `public/`의 읽기뿐이다.

## 자동 갱신 켜기

`reinvent refresh --year 2026`을 하루 네 번(UTC 00:05, 06:05, 12:05, 18:05, 한국 시각 09:05, 15:05, 21:05, 03:05) 클러스터의 CronJob `refresh`로 돌린다. 먼저 AI 도우미와 같은 `base`와 `k8s/web`이 적용돼 있어야 한다(버킷과 `reinvent` 네임스페이스를 쓴다).

### 켜기 전에 할 일

PC에서 2026 생성을 끝내고 `scripts/publish-data.sh`로 올린다. 작업은 한 번에 제목과 요약 300건, 정리 150건까지만 만든다. PC가 만든 작업 기록이 버킷에 없으면 작업이 처음 며칠 동안 쌓인 항목을 다시 사게 된다. 올린 뒤 버킷에 작업 기록이 있는지 확인한다. 두 명령 모두 버킷 이름을 화면에 쓰지 않는다.

```bash
bucket="$(terraform -chdir=infra/terraform/base output -raw content_bucket)"
aws s3 ls "s3://$bucket/work/whatsnew/2026.json" >/dev/null 2>&1 && echo "제목과 요약 기록: 있음" || echo "제목과 요약 기록: 없음"
echo "정리 기록: $(aws s3 ls "s3://$bucket/work/insights/2026/" 2>/dev/null | wc -l)개"
```

제목과 요약 기록이 없거나 정리 기록이 0개이면 작업을 켜지 않고 PC에서 먼저 올린다.

### 켜는 순서

```bash
# 1. 이미지 저장소, 비밀(값 없음), 역할, Pod Identity 연결
terraform -chdir=infra/terraform/pipeline init
terraform -chdir=infra/terraform/pipeline apply

# 2. 비밀 값 넣기: ~/.config/my-reinvent의 youtube_api_key와 catalog.json(2026)을 읽는다
k8s/pipeline/install.sh put-secret

# 3. 이미지
scripts/build-pipeline.sh

# 4. 매니페스트. 적용한 바로 뒤에 CronJob을 멈춰 둔다
k8s/pipeline/install.sh diff
k8s/pipeline/install.sh apply
kubectl --kubeconfig .kubeconfig -n reinvent patch cronjob refresh -p '{"spec":{"suspend":true}}'

# 5. 한 번 돌려 보기
k8s/pipeline/install.sh run-now
kubectl --kubeconfig .kubeconfig -n reinvent get jobs
kubectl --kubeconfig .kubeconfig -n reinvent logs job/<방금 만든 작업 이름>

# 6. 확인이 끝나면 CronJob을 다시 켠다
kubectl --kubeconfig .kubeconfig -n reinvent patch cronjob refresh -p '{"spec":{"suspend":false}}'
```

- 2번은 값을 화면, 파일, 명령줄에 쓰지 않는다. 파일이 없거나 값이 비면 무엇이 없는지만 알리고 멈춘다. 비밀은 Terraform이 값 없이 만들므로 값은 상태 파일에 들어가지 않는다.
- 4번의 `diff`는 처음에는 모든 객체가 새로 생긴다고 나온다. `apply`는 `reinvent` 네임스페이스가 없으면 `k8s/web/install.sh apply`를 먼저 하라고 알리고 멈춘다.
- 5번의 `run-now`는 다음 예약 시각까지 90분이 넘게 남았을 때만 쓴다. 그보다 가까우면 스크립트가 다음 예약 시각과 다시 실행할 수 있는 시각을 알리고 멈춘다. 갱신이 이미 돌고 있을 때(`refresh-`로 시작하는 작업이 실행 중일 때)도 그 작업 이름을 알리고 멈춘다. 작업은 `refresh-manual-<시각>`이라는 이름으로 생기고 2일 뒤에 지워진다. 예약 실행의 작업도 최근 4개씩 남는다.
- 처음 켤 때는 4번에서 CronJob을 멈춰 두었으므로 예약 실행이 시작되지 않는다. 이때는 다음 예약 시각이 90분 안쪽이어도 `FORCE=1 k8s/pipeline/install.sh run-now`로 돌려도 겹치지 않는다. 대신 6번은 그 작업이 끝난 뒤에만 한다. 멈춘 사이에 예약 시각이 지나갔고 그로부터 1시간이 안 됐으면, 다시 켜는 순간 놓친 실행이 바로 시작한다(`startingDeadlineSeconds: 3600`).
- 이미지를 바꾸면 3번부터 다시 한다. 태그가 바뀌지 않는 덮어쓰기는 저장소가 막는다.

### 첫 실행에서 보여야 하는 것

PC의 작업 기록이 버킷에 있으면 첫 실행은 PC가 생성한 뒤에 나온 공지만 만든다.

| 볼 곳 | 보여야 하는 값 |
|---|---|
| 로그의 `titles: written N`과 `insights: written N` | PC에서 생성한 뒤 새로 나온 공지의 수(수십 건) |
| 로그의 `abstracts: written N` | 0에 가까운 수 |
| 로그의 `videos` | `ok`. 상태 파일의 `note`는 재생목록이 아직 없다는 `no playlist yet`(재생목록은 있고 영상이 없으면 `no video yet`) |
| `kubectl --kubeconfig .kubeconfig -n reinvent get jobs` | 방금 만든 작업이 완료(Complete, `1/1`) |
| 사이트의 `/data/status.json` | 5분 안에 `updatedAt`이 방금 시각이고 세 단계 모두 `ok`가 `true` |

로그에 `titles: written 300`이나 `insights: written 150`이 나오면 PC의 작업 기록이 버킷에 없는 것이다. CronJob을 멈춘 채로 두고 PC에서 생성과 `scripts/publish-data.sh`를 마친 뒤 다시 확인한다. 사이트 주소는 `terraform -chdir=infra/terraform/edge output -raw site_domain`으로 본다.

새로 만들 글이 없던 실행은 모델 권한을 확인한 것이 아니다. 새 공지가 있는 다음 실행의 로그에서 `tokens in`이 0보다 크고 `failed`가 0인지 본다.

### 상태 파일의 `failed`와 `stopped`, exit code 1

- `failed`는 그 갱신에서 만들지 못한 글의 수다. 다음 갱신이 다시 시도한다. 계속 실패하는 공지 정리는 대기열의 뒤로 가므로 새 공지를 막지 않는다.
- `"stopped": true`는 생성이 연속 실패로 멈췄다는 뜻이다. 이때 작업은 exit code 1로 끝난다. 모델 장애나 권한 문제일 때가 많으므로 작업 로그에서 `stopped after too many failures in a row` 줄과 그 앞의 실패 이유를 본다. 단계의 `ok`가 `true`이면 그때까지 만든 글은 공개됐고 나머지는 다음 갱신이 한다.
- 단계가 실패해도(`ok`가 `false`) 건수 확인을 통과한 뒤 만든 작업 기록은 버킷에 올린다. 다음 갱신이 같은 글을 다시 사지 않기 위해서다. 원본과 공개 파일은 올리지 않으므로 사이트는 그대로다.

### 작업을 켜고 끄기

끄려면 CronJob을 멈춘다. 이미 돌고 있는 작업은 끝까지 간다.

```bash
kubectl --kubeconfig .kubeconfig -n reinvent patch cronjob refresh -p '{"spec":{"suspend":true}}'
# 다시 켜기
kubectl --kubeconfig .kubeconfig -n reinvent patch cronjob refresh -p '{"spec":{"suspend":false}}'
```

### 작업이 켜져 있는 동안 지킬 규칙

- 손으로 시작한 실행과 예약 실행이 겹치면 안 된다. CronJob의 `concurrencyPolicy: Forbid`는 손으로 만든 작업을 보지 못하므로 `run-now`가 예약 시각 전 90분 안에는 시작하지 않는다. `FORCE=1`은 겹치지 않는다고 확신할 때만 붙인다.
- 작업은 `raw/`, `work/`, `public/data/` 중 2026 자료를 버킷에 직접 쓴다. 작업을 켠 뒤에는 PC에서 2026 자료를 만지거나 자료를 올리기 전에 항상 `scripts/pull-data.sh --cluster`를 먼저 돌려 최신 상태를 받는다. `--cluster`는 작업이 쓰는 2026 파일과 상태 파일만 받는다. 옵션 없는 `scripts/pull-data.sh`는 `raw/`와 `work/` 전체를 받으므로, 이 PC에서 새로 만들고 아직 올리지 않은 파일(예: 2025 공지의 제목과 정리)을 버킷의 옛 파일로 덮어쓴다. 옵션 없는 형태는 새 기기에서만 쓴다. 이 스크립트는 `--exact-timestamps`로 받는다. `aws s3 sync`는 내려받을 때 크기가 같은 파일을 로컬 것이 더 새로울 때만 받기 때문에, 이 옵션이 없으면 건수만 바뀐 색인처럼 크기가 그대로인 변경을 놓친다. 로컬에서 만든 파일은 시각이 버킷과 달라서 처음 한 번은 다시 내려받는다. 받지 않고 `publish-data.sh`로 올리면 작업이 만든 내용을 덮어쓰게 된다.
- 예약 실행이 도는 시각(UTC 00:05, 06:05, 12:05, 18:05에 시작해 길면 90분)에는 PC에서 받거나 올리지 않는다.
- `ALLOW_STALE=1`은 습관처럼 쓰지 않는다. 버킷이 더 새 자료를 가졌다는 경고를 건너뛰고 작업의 결과를 덮어쓴다.
- 공지 정리의 프롬프트 버전을 바꿀 때는 새 버전의 이미지를 배포하기 전에 PC에서 전체 생성을 돌려 올린다. 작업은 정리가 있는 공지의 수가 직전 갱신의 90%보다 적으면 공개 파일을 올리지 않는다. 그동안 옛 이미지의 작업이 돌면 새 버전의 기록을 옛 버전으로 다시 만들어 덮어쓰므로 PC에서 생성을 시작하기 전에 CronJob을 멈추고 새 이미지를 적용한 뒤에 다시 켠다.
- 작업은 2025 자료(`public/data/2025/`, `public/data/whatsnew/2025*`)와 `public/img/`를 지우거나 덮어쓰지 않는다. 역할은 2026 경로에만 쓰기를 허용하고 삭제는 `public/data/2026/`과 `public/data/whatsnew/2026/` 안에서만 된다.
- 자막은 이 작업이 받지 않는다. PC에서 받아 `inbox/captions/2026/`에 올린 파일을 작업이 가져가고 아직 필요한 영상의 주소는 `public/data/2026/captions-needed.txt`에 쓴다.

### 한 번에 만드는 수와 비용

한 번의 갱신에서 만드는 글에는 상한이 있다. 넘은 것은 다음 갱신이 이어서 한다. 상한은 호출 수가 아니라 항목 수다.

| 대상 | 한 번에 만드는 수 | 모델 호출 |
|---|---|---|
| 공지의 제목과 요약 | 300건 | 15건씩 묶어 20번 |
| 공지 정리(insights) | 150건 | 한 건에 한 번, 150번 |
| 세션 초록 요약 | 400건 | 20건씩 묶어 20번 |

상한을 모두 채우면 한 번의 갱신에서 모델 호출은 190번 안팎이고 답이 규칙에 맞지 않아 다시 묻는 호출까지 더하면 많아야 그 두 배다. 공지 정리 한 건은 공개 단가로 약 0.022달러라 정리만으로 한 번에 약 3.3달러, 하루 네 번이면 13.2달러다. 제목과 초록 요약까지 더한 하루의 상한은 대략 18달러에서 21달러로 추정한다(측정이 아니라 위쪽 경계다). 평소에는 새로 생긴 공지와 세션만 만들므로 하루 몇 달러에 머문다. 상한은 CronJob의 환경 변수 `REFRESH_MAX_TITLES`, `REFRESH_MAX_INSIGHTS`, `REFRESH_MAX_ABSTRACTS`로 바꾼다. 값을 바꾸려면 `k8s/pipeline/pipeline.yaml`의 `env`에 줄을 더하고 `k8s/pipeline/install.sh apply`를 실행한다.

원본의 건수가 직전 갱신의 90%보다 적으면 그 단계는 실패로 끝나고 아무것도 올리지 않는다. 한 단계가 실패해도 다른 단계는 계속하고 공개된 내용은 그대로 남는다.

## 내리기

만든 순서의 반대로 지운다. 자동 갱신의 CronJob은 `edge`보다 먼저 지운다. 버킷에는 내용이 있으므로 Terraform이 지우지 못한다. 버킷을 지우려면 먼저 내용을 직접 비운다.

```bash
k8s/pipeline/install.sh render | kubectl --kubeconfig .kubeconfig delete -f -   # CronJob과 서비스 계정
terraform -chdir=infra/terraform/edge destroy
terraform -chdir=infra/terraform/pipeline destroy   # 비밀은 7일 동안 삭제 대기 상태로 남는다
k8s/web/install.sh render | kubectl --kubeconfig .kubeconfig delete -f -
kubectl --kubeconfig .kubeconfig -n reinvent delete secret web-chat   # install.sh apply가 만든 Secret
terraform -chdir=infra/terraform/chat destroy
terraform -chdir=infra/terraform/base destroy
```

- `k8s/pipeline/.image`나 Terraform 출력이 없어 `render`가 멈추면 `kubectl --kubeconfig .kubeconfig -n reinvent delete cronjob/refresh serviceaccount/pipeline`으로 지운다.
- `pipeline`을 destroy한 뒤 7일 동안은 비밀 이름이 예약돼 있어 같은 이름으로 다시 만들 수 없다.

## 주의

- 자동 갱신을 켜면 2026 자료의 기준은 버킷이다. 작업이 `raw/`와 `work/`를 쓰므로 PC는 2026 자료를 만지기 전에 `scripts/pull-data.sh --cluster`로 먼저 받고, 로컬의 `data/work/`를 기준으로 삼지 않는다. 2025 자료는 지금처럼 로컬에서 만든다.
- 클러스터 `ow-on-gpu`는 다른 실습과 함께 쓴다. `reinvent` 네임스페이스와 `reinvent` NodePool 밖의 자원은 건드리지 않는다.
- `infra/terraform/edge`는 Ingress가 만든 ALB를 태그로 찾는다. Ingress를 지우고 다시 만들면 ALB가 바뀌므로 `edge`를 다시 적용한다.
- WAF는 IP 하나가 5분에 10,000번 넘게 요청하면 막는다. 행사장처럼 여러 사람이 같은 IP로 접속하는 환경을 고려해 높게 잡았다. 값은 `waf_rate_limit` 변수로 바꾼다. `/api/chat`만 따로 세는 규칙은 5분에 100번이고 `waf_chat_rate_limit` 변수로 바꾼다.
- 처음 배포할 때는 `reinvent` 네임스페이스가 아직 없어서 `k8s/web/install.sh diff`가 오류로 끝난다. 그때는 `k8s/web/install.sh render`의 출력을 확인하고 적용한다.
- 클러스터 `ow-on-gpu`를 정리하기 전에 이 사이트를 먼저 내린다. 순서가 바뀌면 ALB와 보안 그룹, 노드가 남아 VPC를 지울 수 없다.
- 서비스 워커의 저장 규칙을 바꾸면 `web/public/sw.js`의 `VERSION`을 올린다. 올리지 않으면 이미 설치된 브라우저가 옛 규칙의 저장분을 계속 쓴다.
- `terraform plan -out`으로 저장한 plan 파일에는 계정 값이 들어 있다. git이 무시하지만 적용한 뒤에는 지운다.
- 요청 로그는 `terraform -chdir=infra/terraform/edge output -raw log_bucket`의 버킷 `cloudfront/` 아래에 쌓이고 90일 뒤 지워진다. 로그에는 접속 IP가 들어 있다.
- 콘텐츠 보안 정책은 `infra/terraform/edge/content-security-policy.txt`에 있다. Terraform, 로컬 미리보기, 배포 확인이 모두 이 파일을 읽는다.
- 지도의 행사장 위치와 행사장 사이 이동 시간, 이동 수단은 `web/lib/venues.ts`에 있다. 이동 시간과 이동 수단은 추정값이다. AWS가 셔틀 정보를 공개하면 이 파일을 수정한다.
