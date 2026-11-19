# infra 모듈

## Role

AWS 자원을 만드는 Terraform이다. 스택은 넷이고 저마다 폴더 하나와 로컬 상태 파일 하나를 쓴다. 리전은 ap-northeast-2이고 CloudFront용 WAF만 us-east-1에 만든다.

## Key Files

| 파일 | 내용 |
|---|---|
| `terraform/base/main.tf` | 웹 이미지 저장소(ECR), 콘텐츠 버킷(S3), 내부 ALB의 보안 그룹 |
| `terraform/edge/main.tf` | CloudFront 배포, VPC origin, WAF, 버킷 정책, 보안 응답 헤더, 요청 로그 버킷 |
| `terraform/edge/content-security-policy.txt` | 콘텐츠 보안 정책. Terraform, 미리보기, 배포 확인이 모두 이 파일을 읽는다 |
| `terraform/chat/main.tf` | AI Chatbot의 DynamoDB 테이블, `web` Pod의 IAM 역할과 Pod Identity 연결, 해시 비밀 |
| `terraform/pipeline/main.tf` | 갱신 작업의 이미지 저장소, 비밀(값 없이 생성), `pipeline` 서비스 계정의 IAM 역할과 Pod Identity 연결 |
| `terraform/base/outputs.tf`, `terraform/edge/outputs.tf`, `terraform/chat/outputs.tf`, `terraform/pipeline/outputs.tf` | 스크립트와 매니페스트가 읽는 출력 |

## Rules

- `terraform apply`와 `terraform destroy`는 사용자의 승인을 받은 뒤에만 실행한다
- `terraform plan`의 출력을 파일이나 보고에 옮기지 않는다. 저장한 plan 파일은 지운다
- 계정 ID, ARN, 버킷 이름, 주소를 `.tf` 파일에 쓰지 않는다. 변수, data source, 다른 스택의 출력에서 가져온다
- 상태 파일(`terraform.tfstate`)과 `.tfvars`는 git이 추적하지 않는다. 상태 파일에는 해시 비밀이 들어 있으니 내용을 출력하지 않는다
- apply 뒤에는 상태 파일의 사본을 `~/.config/my-reinvent/tfstate-backup/`에 새로 둔다
- 외부 접근은 CloudFront의 VPC origin만 허용한다. ALB를 인터넷에 열지 않고 보안 그룹에 0.0.0.0/0을 넣지 않는다
- 공유 클러스터의 자원은 Pod Identity 연결 둘(`reinvent` 네임스페이스의 `web`, `pipeline`)만 만든다
- 순서가 있다. 내부 ALB는 Ingress를 적용해야 생기고 `edge`는 그 ALB를 찾는다. 처음 배포와 내리는 순서는 `docs/runbooks/deploy.md`를 따른다
