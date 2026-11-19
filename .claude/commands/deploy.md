---
description: 승인받은 범위(웹 이미지, 자료, 갱신 작업, Terraform 스택)만 배포하고 공개 주소에서 확인한다
allowed-tools: Read, Glob, Grep, Bash(git status:*), Bash(git log:*), Bash(uv run pytest:*), Bash(npm test --prefix web:*), Bash(bash tests/run-all.sh:*)
---

# 배포

실제 AWS 계정과 공유 클러스터를 바꾼다. 사용자의 명시적인 승인이 이 대화에 있을 때만 진행하고, 승인은 그때 보여 준 변경에만 해당한다. 배포 명령은 일부러 미리 허용하지 않았다. 명령마다 사용자가 승인한다. 순서와 명령의 원본은 `docs/runbooks/deploy.md`다.

$ARGUMENTS로 대상을 고른다: `web`(웹 이미지와 매니페스트), `data`(자료 올리기), `pipeline`(갱신 작업 이미지와 매니페스트), `infra`(Terraform 스택). 비어 있으면 무엇을 배포할지 먼저 묻는다.

## 1단계: 사전 확인

1. 브랜치와 작업 트리를 본다: `git status`, `git log --oneline -3`. 커밋하지 않은 변경이 있으면 배포하지 않는다
2. 테스트를 돌린다(`/test-all`). 실패가 있으면 배포하지 않는다
3. 무엇이 바뀌는지 사용자에게 보여 준다. 대상, 새 리소스가 있는지, 돈이 드는 글 생성이 따라오는지를 적는다
4. 승인이 없으면 여기서 멈추고 묻는다

## 2단계: 배포

의존 관계를 따른다. 웹 이미지를 먼저 만들고, 자료를 올리고, 매니페스트를 마지막에 적용하면 새 화면이 새 자료 없이 뜨는 시간이 짧다.

```bash
# web: 이미지 빌드와 올리기, 차이 보기, 적용
scripts/build-web.sh
k8s/web/install.sh diff
k8s/web/install.sh apply

# data: 갱신 작업이 쓴 파일을 먼저 받고, 올라갈 것과 지워질 것을 본 뒤에 올린다
scripts/pull-data.sh --cluster
scripts/publish-data.sh

# pipeline: 갱신 작업 이미지와 매니페스트
scripts/build-pipeline.sh
k8s/pipeline/install.sh diff
k8s/pipeline/install.sh apply
```

- 출력에는 계정 ID, 이미지 주소, 버킷 이름이 섞여 나온다. 사용자에게 보일 때는 가린다
- 자료를 올리기 전에 갱신 작업이 돌고 있지 않은지 본다. 도는 동안에는 올리지 않는다
- `scripts/publish-data.sh`가 미러가 오래됐다고 멈추면 `scripts/pull-data.sh --cluster`를 다시 한다. `ALLOW_STALE=1`로 넘어가지 않는다
- `k8s/pipeline/install.sh run-now`는 예약 실행 90분 전부터 거절한다. `FORCE=1`은 CronJob을 멈춰 둔 동안에만 쓴다
- Terraform은 스택마다 `plan`으로 차이를 본 뒤 `apply`한다. plan의 출력을 파일이나 보고에 옮기지 않고, apply 뒤에는 상태 파일의 사본을 새로 둔다
- 클러스터에서는 `reinvent` 네임스페이스와 `reinvent` NodePool만 건드린다

## 3단계: 확인

```bash
scripts/verify-site.sh
```

그 다음 공개 주소를 브라우저로 직접 연다.

- 바꾼 화면이 그려지는지, 콘솔에 오류와 경고가 없는지
- 넓은 화면과 좁은 화면(390px)에서 가로 넘침이 없는지
- 바꾼 것이 AI Chatbot이면 질문 하나가 답하는지
- 새 Pod의 로그에 오류가 없는지

사이트 주소는 `terraform -chdir=infra/terraform/edge output -raw site_domain`으로 읽고 문서나 커밋에 쓰지 않는다.

## 4단계: 보고

- 배포한 대상과 코드의 커밋, 새 이미지 태그와 되돌릴 때 쓸 이전 태그
- 확인한 것과 확인하지 못한 것
- 계획 문서(`docs/superpowers/plans/`)에 적을 결과. 적었으면 어느 문서인지
- 사용자가 정할 일(병합, 푸시, 되돌리기)

## 막혔을 때

### 롤아웃이 끝나지 않을 때
새 Pod의 상태와 이벤트를 읽어 원인을 보고한다. 같은 명령을 그대로 다시 실행하지 않는다. 되돌리려면 이전 이미지 태그로 매니페스트를 다시 적용하는데, 이것도 승인이 필요하다.

### 확인이 실패할 때
무엇이 실패했는지 그대로 보고한다. 확인을 건너뛰지 않는다.

### 올릴 파일 수가 크게 줄었을 때
`scripts/publish-data.sh`가 멈춘다. 수집이 덜 됐거나 미러가 오래된 것이다. `ALLOW_SHRINK=1`은 줄어든 이유를 확인하고 사용자가 승인했을 때만 쓴다.
