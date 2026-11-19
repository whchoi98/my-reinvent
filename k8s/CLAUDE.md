# k8s 모듈

## Role

공유 클러스터에 올리는 매니페스트다. `web/`은 사이트(전용 NodePool, Deployment, Service, 내부 ALB를 만드는 Ingress)이고 `pipeline/`은 하루 네 번 도는 갱신 작업(CronJob `refresh`와 서비스 계정 `pipeline`)이다. 커밋하지 않는 값(이미지 주소, 버킷 이름, 보안 그룹)은 설치 스크립트가 Terraform 출력에서 읽어 채운다.

## Key Files

| 파일 | 내용 |
|---|---|
| `web/web.yaml`, `web/nodepool.yaml`, `web/kustomization.yaml` | 웹 Deployment와 Service, Ingress, 전용 NodePool과 EC2NodeClass |
| `web/install.sh` | 값을 채워 매니페스트를 보여 주거나(`render`) 비교하거나(`diff`) 적용한다(`apply`) |
| `pipeline/pipeline.yaml`, `pipeline/kustomization.yaml` | CronJob `refresh`(UTC 0시, 6시, 12시, 18시 5분)와 서비스 계정 |
| `pipeline/install.sh` | `render`, `diff`, `apply`에 더해 비밀 채우기(`put-secret`)와 한 번 실행(`run-now`) |

## Rules

- 클러스터 `ow-on-gpu`는 다른 실습과 함께 쓴다. `reinvent` 네임스페이스, `reinvent` NodePool과 EC2NodeClass 밖의 자원을 만들거나 바꾸거나 지우지 않는다
- `apply`, `put-secret`, `run-now`는 사용자의 승인을 받은 뒤에만 실행한다. 적용 전에 `diff`로 차이를 본다
- 이미지 주소는 빌드 스크립트가 `.image` 파일에 쓰고 git이 추적하지 않는다. 매니페스트에 주소를 직접 쓰지 않는다
- Pod는 사설 서브넷에 두고 ALB는 내부용(`internal`)으로 둔다
- `run-now`는 예약 실행 90분 전부터 거절한다. `FORCE=1`은 CronJob을 멈춰 둔 동안에만 쓴다
- 갱신 작업이 도는 동안에는 이 장비에서 자료를 올리지 않는다
- 갱신 작업의 비밀 값을 출력하거나 로그에 남기지 않는다
