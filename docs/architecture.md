# Architecture

<a href="#english"><img src="https://img.shields.io/badge/lang-English-blue.svg" alt="English"></a>
<a href="#korean"><img src="https://img.shields.io/badge/lang-한국어-red.svg" alt="한국어"></a>

---

<a id="english"></a>

# English

## System Overview

my-reinvent is an unofficial guide to AWS re:Invent 2025 and 2026. A visitor finds sessions without signing in, watches the videos of 2025, reads what a session covers in Korean and English, follows the What's New announcements of the same period, plans a week with the venue map, and asks an assistant. Session titles are shown in their original wording in both languages.

Everything a page shows is made ahead of time and stored as JSON in one S3 bucket. A Python pipeline collects the session catalog, the video list and the What's New announcements, writes the Korean and English texts with Sonnet 5.6, and publishes the files. A Next.js application on EKS serves the screens behind CloudFront, and the browser reads the JSON files straight from the bucket through CloudFront. The only model call made at request time is the assistant, which runs on Haiku 5.5 inside the web pods.

## Components

### Presentation Layer
- **web/app/**: Next.js App Router pages under a language and a year: the home of a year, the session list, one session, the agenda, the venue map, the What's New list and one announcement. The root address redirects to the Korean home.
- **web/components/**: The screens as React components, grouped by screen (home, sessions, detail, agenda, map, whatsnew, chat), with the header, the footer and the theme switch.
- **web/lib/**: What the screens compute in the browser: loading and caching the JSON files, filters and search, recommendations from saved preferences, the agenda and its calendar export, travel times between venues, and the texts of both languages.
- **web/public/sw.js**: A hand-written service worker. It stores the pages a visitor opened, the build assets, and the data files and images those pages read, so the lists, the agenda and What's New work offline.

### Security Layer
- **infra/terraform/edge/main.tf**: The web ACL (the AWS common rule set and two rate limits, one of them for the assistant alone), the response headers policy, the origin access control of the bucket and the rule that lets only the CloudFront VPC origin reach the load balancer.
- **infra/terraform/edge/content-security-policy.txt**: The content security policy, one directive per line. Terraform, the local preview and the site check all read this file.
- **web/lib/chat/validate.ts**: Checks the body of a question (size, shape, lengths) and reads the visitor's address from the forwarded header.
- **web/lib/safe-url.ts**: Checks addresses that come from the data files before they become links or images.
- **scripts/secret-scan.sh**: Blocks commits that add secrets, identifiers of the AWS account or deployed addresses.

### Ingestion Layer
- **src/reinvent/collectors/**: Four collectors: the video lists of the AWS Events channel through the YouTube Data API, the public session catalog, the What's New list, and video thumbnails. The first three store what they received under `raw/` as it came, and the thumbnails go to the image folder under `public/`.
- **src/reinvent/captions.py**: Imports caption files collected elsewhere, chooses one track per known video and records which one it chose.
- **tools/pc-captions/**: The kit that collects captions on a PC, because YouTube answers per-video requests from the server with a bot check.
- **scripts/push-captions.sh**: Uploads caption files from a PC to the inbox prefix of the bucket, where the refresh job picks them up.

### Processing Layer
- **src/reinvent/normalize/**: Turns the raw catalog, video and announcement data into the session model and writes the public JSON files: two index files and two label files per year, one file per session, and the What's New files by month and by announcement.
- **src/reinvent/refresh.py**: The unattended refresh of the event year. Three independent steps (What's New, catalog, videos) pull what they need, check their counts against the last good run, generate, build and upload, and the status file is written last.
- **k8s/pipeline/pipeline.yaml**: The CronJob that runs the refresh four times a day in the `reinvent` namespace.
- **src/reinvent/cli.py**: The `reinvent` command with one subcommand per collection, generation and build step, for work done by hand on a work machine.

### AI/ML Layer
- **src/reinvent/generate/**: Every text made ahead of time, on Sonnet 5.6 through Bedrock with JSON output that follows a schema: Korean one-liners and summaries from abstracts, Korean titles and summaries of announcements, write-ups of sessions from their captions (facts first, then the text, then a verification pass), and two-language insights for announcements. Each answer is validated before it is stored.
- **web/lib/chat/**: The assistant. An agent loop on Haiku 5.5 with four tools, the limits and the cache in front of it, and the prompt that keeps answers to what the tools returned.

### Query Layer
- **web/app/api/chat/route.ts**: The only API route that calls a model. It reads a bounded body and answers with a stream of server-sent events.
- **web/lib/chat/tools.ts**: The tools of the assistant: search the sessions, read one session, search What's New, and ask the AWS Knowledge MCP Server.
- **web/lib/data.ts**: The browser side loader: one request per address for the life of a page, with a time limit and a retry.

### Storage Layer
- **infra/terraform/base/main.tf**: The content bucket, private. The collected originals under `raw/`, the generated records under `work/` and the caption inbox stay private, and CloudFront reads `public/` only.
- **infra/terraform/chat/main.tf**: The DynamoDB table of the assistant. One key serves request counts per visitor, the spend of the day and cached answers, and every item expires.
- **src/reinvent/store.py**: The local mirror of the bucket: files under one folder addressed by bucket keys, written atomically.
- **src/reinvent/mirror.py**: Pulls from and pushes to the bucket with the AWS CLI. The bucket name never reaches a message.
- **scripts/publish-data.sh**: Uploads the local mirror from a work machine, with guards against publishing a mirror that is incomplete, behind the cluster or smaller than what is published.
- **scripts/pull-data.sh**: Brings data from the bucket to a work machine, either everything or only what the refresh job writes.

### Observability Layer
- **web/app/healthz/route.ts**: The health check of the load balancer and of the kubelet probes.
- **web/components/data-status.tsx**: Shows in the footer when the refresh job last finished, read from the status file the job writes.
- **scripts/verify-site.sh**: Checks the deployed site from the outside: pages, redirects, security headers, data files, the assistant, and that the private prefixes cannot be read.

## Full Architecture Diagram

```mermaid
flowchart TB
  Visitor(["Visitor's browser"])

  subgraph Edge["Security and edge"]
    Waf["AWS WAF web ACL"]
    Cdn["CloudFront distribution"]
  end

  subgraph Presentation["Presentation"]
    Alb["Internal ALB"]
    Web["Web pods: Next.js on EKS, namespace reinvent"]
    Worker["Service worker in the browser"]
  end

  subgraph Query["Query"]
    ChatApi["POST /api/chat"]
    Tools["Assistant tools"]
  end

  subgraph Models["AI and ML"]
    Haiku["Bedrock: Haiku 5.5"]
    Sonnet["Bedrock: Sonnet 5.6"]
    Knowledge(["AWS Knowledge MCP Server"])
  end

  subgraph Storage["Storage"]
    PublicData[("S3 bucket: public/")]
    PrivateData[("S3 bucket: raw/, work/ and the caption inbox")]
    ChatTable[("DynamoDB chat table")]
    JobSecret[("Secrets Manager secret")]
  end

  subgraph Processing["Processing"]
    Job["CronJob refresh"]
    Cli["reinvent CLI on a work machine"]
  end

  subgraph Ingestion["Ingestion"]
    YouTube(["YouTube Data API"])
    Catalog(["re:Invent session catalog"])
    News(["AWS What's New list"])
    Kit["Caption kit on a PC"]
  end

  Visitor --> Waf --> Cdn
  Visitor --- Worker
  Cdn -->|"/data, /img, /downloads"| PublicData
  Cdn -->|"pages and /api through a VPC origin"| Alb --> Web
  Web --> ChatApi
  ChatApi --> ChatTable
  ChatApi --> Haiku
  Haiku --> Tools
  Tools --> PublicData
  Tools --> Knowledge
  Job --> JobSecret
  Job --> YouTube
  Job --> Catalog
  Job --> News
  Job --> Sonnet
  Job --> PrivateData
  Job --> PublicData
  Kit -->|"caption files"| PrivateData
  Kit -->|"caption bundle"| Cli
  Cli --> Sonnet
  Cli --> PrivateData
  Cli --> PublicData
```

## Data Flow Summary

A page view:

```mermaid
flowchart LR
  Browser(["Browser"]) --> Edge["CloudFront and WAF"]
  Edge -->|"pages and build assets"| Alb["Internal ALB"] --> Pods["Web pods"]
  Edge -->|"/data and /img"| Bucket[("S3: public/")]
```

To render a page the web pods read no session data. The browser fetches the index of the year, the label file or one session file from `/data/` and filters, sorts and recommends on its own. Preferences, pinned sessions and the theme are stored only in the browser; a question to the assistant carries the preferences along.

A question to the assistant:

```mermaid
flowchart LR
  Browser(["Browser"]) -->|"POST /api/chat"| Edge["CloudFront and WAF"] --> Pod["Web pod"]
  Pod --> Table[("DynamoDB: limits, spend, cached answers")]
  Pod --> Model["Bedrock: Haiku 5.5"]
  Model -->|"tool calls"| Tools["Tools"]
  Tools --> Bucket[("S3: public/")]
  Tools --> Knowledge(["AWS Knowledge MCP Server"])
  Pod -->|"server-sent events"| Browser
```

The pod validates the body, counts the request against the visitor's window, looks for a cached answer, checks the budget of the day, and only then starts the agent loop. The model answers from tool results: the tools read the same public files the screens read. Token counts are turned into spend while the stream runs, so a call that is cut off is still counted.

The scheduled refresh of the event year:

```mermaid
flowchart LR
  Cron["CronJob refresh"] --> Pull["Pull from the bucket"] --> Collect["Collect: What's New, catalog, videos"]
  Collect --> Guard{"Count guard"}
  Guard -->|"passes"| Generate["Generate with Sonnet 5.6"] --> Build["Build public files"] --> Push["Push work, raw, public"] --> Status["Write status.json last"]
  Guard -->|"fails"| Status
```

Each of the three steps runs on its own, so a failed source does not stop the others. A step that fails after its count guard still uploads the work records it paid for, and its public files stay as they were.

Captions and session write-ups, done by hand:

```mermaid
flowchart LR
  Kit["PC: caption kit"] -->|"bundle of json3 files"| Import["reinvent import-captions"] --> Writeups["reinvent generate-sessions"] --> BuildCmd["reinvent build"] --> Publish["scripts/publish-data.sh"] --> Bucket[("S3 bucket")]
```

A write-up is made from the caption of a session's video in three model steps (facts, text, verification) and is merged into the session file only when it was written from the current caption and its links pass the check.

## Infrastructure

### Deployment Region
- ap-northeast-2 (Seoul) for the cluster, the bucket, the table, the secret and both image repositories. CloudFront is global, and its web ACL is created in us-east-1 because a web ACL for CloudFront can only live there. Both models are called from Seoul through the `global.` inference profiles.

### Modules / Resources

Four Terraform stacks under `infra/terraform/`, each with local state. `edge`, `chat` and `pipeline` read the outputs of `base` from its state file.

| Stack | Resource | What it is |
|---|---|---|
| `base` | `aws_ecr_repository.web` | Repository of the web image, scanned on push |
| `base` | `aws_s3_bucket.content` | The content bucket, with every public access setting blocked |
| `base` | `aws_security_group.alb` | Front-end security group of the internal ALB. Its only egress is to the web port of the cluster security group |
| `edge` | `aws_cloudfront_vpc_origin.web` | The VPC origin that reaches the internal ALB over HTTP on port 80 |
| `edge` | `aws_vpc_security_group_ingress_rule.alb_from_cloudfront` | Lets the security group CloudFront made for its VPC origins reach port 80 of the ALB, and nothing else |
| `edge` | `aws_cloudfront_origin_access_control.content` | Signs the requests CloudFront sends to the bucket |
| `edge` | `aws_cloudfront_response_headers_policy.site` | Security headers on every response: transport security, no sniffing, no framing, the referrer policy and the content security policy |
| `edge` | `aws_wafv2_web_acl.site` | The AWS common rule set, a rate limit per address and a stricter one for `/api/chat` |
| `edge` | `aws_cloudfront_distribution.site` | Two origins (the web pods and the `public/` prefix of the bucket) and the cache behaviors described below |
| `edge` | `aws_s3_bucket_policy.content` | Lets this distribution, and nothing else, read `public/` |
| `edge` | `aws_s3_bucket.logs` | CloudFront request logs, removed after the retention period |
| `chat` | `aws_dynamodb_table.chat` | On-demand table with the partition key `pk` and time to live on `expiresAt` |
| `chat` | `aws_iam_role.web` | Role of the web pods: invoke Haiku 5.5, use the table, read and list `public/` |
| `chat` | `aws_eks_pod_identity_association.web` | Binds the role to the service account `web` of the namespace `reinvent` |
| `chat` | `random_password.hash` | The secret mixed into the hash of a visitor's address |
| `pipeline` | `aws_ecr_repository.pipeline` | Repository of the refresh image: immutable tags, the newest ten images are kept |
| `pipeline` | `aws_secretsmanager_secret.pipeline` | The YouTube key and the catalog access values. Created without a value so that the value never enters the Terraform state |
| `pipeline` | `aws_iam_role.pipeline` | Role of the refresh job: invoke Sonnet 5.6, read the private prefixes, and write or delete only the listed objects of the event year |
| `pipeline` | `aws_eks_pod_identity_association.pipeline` | Binds the role to the service account `pipeline` of the namespace `reinvent` |

Cache behaviors of the distribution:

| Path | Origin | Caching |
|---|---|---|
| default | web pods | Disabled |
| `/_next/static/*` | web pods | Cached, because the build assets carry a hash in their names |
| `/api/*` | web pods | Disabled and not compressed, so that a streamed answer is not buffered |
| `/data/*`, `/downloads/*`, `/img/*` | bucket, prefix `public/` | Cached for as long as the `Cache-Control` header set at upload says |

Kubernetes objects, all in the namespace `reinvent` except the two node objects:

| File | Objects |
|---|---|
| `k8s/web/nodepool.yaml` | EC2NodeClass and NodePool `reinvent`: arm64, on-demand, two-vCPU instances of the c and m families, kept apart by a taint |
| `k8s/web/web.yaml` | Namespace, ServiceAccount `web`, Deployment, Service, PodDisruptionBudget, HorizontalPodAutoscaler (2 to 6 replicas) and the Ingress that makes the internal ALB |
| `k8s/pipeline/pipeline.yaml` | ServiceAccount `pipeline` and the CronJob `refresh` |

### Deployed Resources
- The address of the site is the output `site_domain` of the stack `edge`. It is never written into the repository; read it with `terraform -chdir=infra/terraform/edge output -raw site_domain`.
- The cluster is shared with other work. This project owns the namespace `reinvent`, the NodePool and the EC2NodeClass of that name, and the two Pod Identity associations, and touches nothing else on the cluster.
- The image references and the names of the bucket, the table and the secret are not in the manifests. `k8s/web/install.sh` and `k8s/pipeline/install.sh` render them from Terraform outputs and from files git does not track.
- Both containers run as a non-root user with a read-only root file system and every capability dropped.

## Key Design Decisions

- Content is generated ahead of time and stored in S3, and pages read only those files: a page view makes no model call and does not depend on YouTube or the catalog answering at that moment. The assistant is the one feature that calls a model at request time.
- The assistant uses Haiku 5.5 and every other generation uses Sonnet 5.6. The rule is the owner's, and the roles enforce it: the role of the web pods can invoke only Haiku 5.5 and the role of the refresh job only Sonnet 5.6. The assistant also refuses another model id, because its spend is computed with Haiku 5.5 prices.
- The only way in is CloudFront, through a VPC origin, to an internal ALB, to pods in private subnets. The security group of the ALB accepts only the security group CloudFront made for its VPC origins, so nothing reaches the pods around the firewall and the headers.
- Captions are collected on a PC. YouTube answers per-video requests from the server's address with a bot check, and that check is not worked around; lists and metadata still come through the YouTube Data API.
- The refresh job guards what it publishes. A source that returns fewer than 90% of the items of the last good run fails its step before anything is written, public files go up only when three quarters of the items carry Korean text, the number of generations per run is capped, the generation of insights starts no new item after ten failures in a row, and the status file is written last. The reason is that a sync with deletion from a partial collection would take content off the site.
- The role of the refresh job can write and delete only the listed objects of the event year, and a test compares that list with what the job uploads: a mistake in the job cannot touch another year or the private data of earlier work.
- What's New is collected without the year tag and walked twice with page sizes 100 and 73. Posts from the newer publishing path carry no year tag, so the filter missed them, and the order of posts of the same minute differs between requests, so one walk can skip an item at a page border.
- Session titles are never translated: every language shows the original title, and the generated Korean text is the one-liner, the summary and the write-up.
- Generated text is validated before it is stored. Numbers must come from the source, lengths are bounded, web addresses are refused in announcement insights, and a session write-up that loses more than 30% to its verification pass is not trusted. A record keeps the hash of its input, so only items whose source changed are generated again.
- The assistant has four limits in layers: a rate rule in the firewall for `/api/chat`, a count per visitor and time window, a budget for the day and a cache of first questions. A visitor is counted by a keyed hash of the address for one day, and the address itself is never stored.
- The cluster is shared, so this project is limited to the `reinvent` namespace and NodePool. Terraform defines nothing on the cluster except the two Pod Identity associations, and the nodes carry a taint so that no other workload lands on them.
- A publish from a work machine uploads images first, then the files the lists point to, and the lists last, so a list never names a file that is not there yet. Before it uploads, the script compares the status file of the bucket with the local one and stops when the cluster has published something newer.
- Environment values stay out of the repository. The manifests carry placeholders, the install scripts fill them from Terraform outputs, and the image references live in files git does not track.

## Operations
- Every deployment (a data publish, an image, a manifest, a Terraform change) needs the owner's explicit approval of that deployment first.
- The order of a first deployment, of a redeployment, of turning the assistant and the refresh job on, and of taking the site down is in [docs/runbooks/deploy.md](runbooks/deploy.md).
- When the catalog starts to refuse the collector, follow [docs/runbooks/catalog-access-values.md](runbooks/catalog-access-values.md).
- While the refresh job is on, run `scripts/pull-data.sh --cluster` before touching the data of the event year or publishing from a work machine, and never publish while a job is running.
- After a deployment, `scripts/verify-site.sh` checks the site from the outside.
- First steps for a new contributor: [docs/onboarding.md](onboarding.md).
- Routes, data files and commands: [docs/api-reference.md](api-reference.md). Layer by layer: [docs/reference/INDEX.md](reference/INDEX.md).
- Rules: `CLAUDE.md` and the design document `docs/superpowers/specs/2026-11-18-my-reinvent-design.md`. The plans under `docs/superpowers/plans/` record what each stage built and what its reviews changed.

---

<a id="korean"></a>

# 한국어

## 시스템 개요

my-reinvent는 AWS re:Invent 2025와 2026의 비공식 안내 사이트입니다. 방문자는 로그인 없이 세션을 찾아 2025년 영상을 보고 세션 내용을 한국어와 영어로 읽습니다. 같은 시기의 What's New 공지를 따라가고 행사장 지도로 한 주의 동선을 짭니다. 궁금한 것은 AI 도우미에게 묻습니다. 세션 제목은 두 언어 모두 원문 그대로 보여 줍니다.

화면에 보이는 내용은 모두 미리 만들어 S3 버킷 하나에 JSON으로 저장합니다. Python 파이프라인이 세션 카탈로그, 영상 목록, What's New 공지를 수집하고 Sonnet 5.6으로 한국어와 영어 글을 써서 파일을 게시합니다. EKS의 Next.js 애플리케이션이 CloudFront 뒤에서 화면을 제공하고 브라우저는 JSON 파일을 CloudFront로 버킷에서 바로 읽습니다. 요청 시점에 모델을 부르는 기능은 AI 도우미 하나이며 웹 Pod 안에서 Haiku 5.5로 동작합니다.

## 구성 요소

### Presentation Layer
- **web/app/**: 언어와 연도 아래에 놓인 Next.js App Router 페이지입니다. 연도별 홈, 세션 목록, 세션 하나, 일정, 행사장 지도, What's New 목록, 공지 하나가 있습니다. 루트 주소는 한국어 홈으로 넘깁니다.
- **web/components/**: 화면을 이루는 React 컴포넌트입니다. 화면별(home, sessions, detail, agenda, map, whatsnew, chat)로 묶여 있고 머리, 바닥, 테마 전환이 함께 있습니다.
- **web/lib/**: 화면이 브라우저에서 계산하는 것들입니다. JSON 파일을 읽고 기억하는 일, 필터와 검색, 저장한 선호에 따른 추천, 일정과 캘린더 내보내기, 행사장 사이의 이동 시간, 두 언어의 문구가 들어 있습니다.
- **web/public/sw.js**: 직접 작성한 서비스 워커입니다. 방문자가 연 페이지, 빌드 자산, 그 페이지가 읽는 데이터 파일과 이미지를 저장해 목록, 일정, What's New가 오프라인에서도 열리게 합니다.

### Security Layer
- **infra/terraform/edge/main.tf**: 웹 ACL(AWS 공통 규칙 묶음과 속도 제한 둘, 그중 하나는 AI 도우미 전용), 응답 헤더 정책, 버킷의 origin access control, CloudFront VPC origin만 로드 밸런서에 닿게 하는 규칙을 둡니다.
- **infra/terraform/edge/content-security-policy.txt**: 콘텐츠 보안 정책을 지시문 하나에 한 줄씩 적은 파일입니다. Terraform, 로컬 미리보기, 사이트 점검이 모두 이 파일을 읽습니다.
- **web/lib/chat/validate.ts**: 질문 본문(크기, 모양, 길이)을 검사하고 전달 헤더에서 방문자 주소를 읽습니다.
- **web/lib/safe-url.ts**: 데이터 파일에서 온 주소를 링크나 이미지로 쓰기 전에 검사합니다.
- **scripts/secret-scan.sh**: 비밀 값, AWS 계정 식별자, 배포된 주소를 더하는 커밋을 막습니다.

### Ingestion Layer
- **src/reinvent/collectors/**: 수집기 넷입니다. YouTube Data API로 받는 AWS Events 채널의 영상 목록, 공개 세션 카탈로그, What's New 목록, 영상 썸네일을 받습니다. 앞의 셋은 받은 내용을 그대로 `raw/` 아래에 저장하고 썸네일은 `public/` 아래의 이미지 폴더에 둡니다.
- **src/reinvent/captions.py**: 다른 곳에서 받은 자막 파일을 가져와 아는 영상마다 트랙 하나를 고르고 어느 트랙을 골랐는지 기록합니다.
- **tools/pc-captions/**: PC에서 자막을 받는 도구입니다. YouTube가 서버에서 보내는 영상 단위 요청에 봇 확인으로 답하기 때문에 따로 둡니다.
- **scripts/push-captions.sh**: PC에서 받은 자막 파일을 버킷의 inbox 경로로 올립니다. 갱신 작업이 그곳에서 가져갑니다.

### Processing Layer
- **src/reinvent/normalize/**: 카탈로그, 영상, 공지 원본을 세션 모델로 바꾸고 공개 JSON 파일을 씁니다. 연도마다 목록 파일 둘과 이름표 파일 둘, 세션마다 파일 하나, What's New의 달별 파일과 공지별 파일을 만듭니다.
- **src/reinvent/refresh.py**: 행사 연도의 무인 갱신입니다. 서로 독립된 세 단계(What's New, 카탈로그, 영상)가 있습니다. 단계마다 필요한 것을 받아 지난 정상 실행과 건수를 비교한 뒤 생성, 빌드, 올리기를 차례로 합니다. 상태 파일은 마지막에 씁니다.
- **k8s/pipeline/pipeline.yaml**: `reinvent` 네임스페이스에서 갱신을 하루 네 번 돌리는 CronJob입니다.
- **src/reinvent/cli.py**: `reinvent` 명령입니다. 수집, 생성, 빌드 단계마다 하위 명령이 하나씩 있고 작업용 장비에서 손으로 하는 일에 씁니다.

### AI/ML Layer
- **src/reinvent/generate/**: 미리 만드는 글 전부입니다. Bedrock의 Sonnet 5.6을 스키마를 따르는 JSON 출력으로 부릅니다. 초록으로 만드는 한국어 한 줄 소개와 요약, 공지의 한국어 제목과 요약, 자막으로 만드는 세션 정리(사실 추출, 본문, 검증 순서), 공지의 두 언어 정리가 있습니다. 답은 저장하기 전에 검사합니다.
- **web/lib/chat/**: AI 도우미입니다. 도구 넷을 쓰는 Haiku 5.5 agent 루프, 그 앞의 한도와 캐시, 도구가 돌려준 내용만으로 답하게 하는 프롬프트가 들어 있습니다.

### Query Layer
- **web/app/api/chat/route.ts**: 모델을 부르는 유일한 API 경로입니다. 크기를 제한해 본문을 읽고 server-sent events 스트림으로 답합니다.
- **web/lib/chat/tools.ts**: AI 도우미의 도구입니다. 세션 검색, 세션 하나 읽기, What's New 검색, AWS Knowledge MCP Server 질의가 있습니다.
- **web/lib/data.ts**: 브라우저 쪽 로더입니다. 페이지가 살아 있는 동안 주소마다 요청을 한 번만 보내고 시간 제한과 재시도를 둡니다.

### Storage Layer
- **infra/terraform/base/main.tf**: 비공개 콘텐츠 버킷입니다. `raw/` 아래의 수집 원본, `work/` 아래의 생성 기록, 자막 inbox는 비공개로 남고 CloudFront는 `public/`만 읽습니다.
- **infra/terraform/chat/main.tf**: AI 도우미의 DynamoDB 테이블입니다. 키 하나로 방문자별 요청 수, 하루 사용액, 캐시한 답을 담고 모든 항목이 만료됩니다.
- **src/reinvent/store.py**: 버킷의 로컬 미러입니다. 한 폴더 아래의 파일을 버킷 키로 가리키고 원자적으로 씁니다.
- **src/reinvent/mirror.py**: AWS CLI로 버킷에서 받고 버킷으로 올립니다. 버킷 이름은 어떤 메시지에도 나오지 않습니다.
- **scripts/publish-data.sh**: 작업용 장비의 로컬 미러를 올립니다. 미러가 불완전하거나, 클러스터보다 뒤처졌거나, 게시된 것보다 작으면 멈추는 보호 장치가 있습니다.
- **scripts/pull-data.sh**: 버킷의 데이터를 작업용 장비로 받습니다. 전부 받거나 갱신 작업이 쓰는 것만 받습니다.

### Observability Layer
- **web/app/healthz/route.ts**: 로드 밸런서와 kubelet 프로브가 쓰는 상태 확인입니다.
- **web/components/data-status.tsx**: 갱신 작업이 마지막으로 끝난 시각을 바닥글에 보여 줍니다. 작업이 쓰는 상태 파일에서 읽습니다.
- **scripts/verify-site.sh**: 배포된 사이트를 바깥에서 점검합니다. 페이지, 리디렉션, 보안 헤더, 데이터 파일, AI 도우미를 보고 비공개 경로가 읽히지 않는지 확인합니다.

## 전체 아키텍처 그림

```mermaid
flowchart TB
  Visitor(["Visitor's browser"])

  subgraph Edge["Security and edge"]
    Waf["AWS WAF web ACL"]
    Cdn["CloudFront distribution"]
  end

  subgraph Presentation["Presentation"]
    Alb["Internal ALB"]
    Web["Web pods: Next.js on EKS, namespace reinvent"]
    Worker["Service worker in the browser"]
  end

  subgraph Query["Query"]
    ChatApi["POST /api/chat"]
    Tools["Assistant tools"]
  end

  subgraph Models["AI and ML"]
    Haiku["Bedrock: Haiku 5.5"]
    Sonnet["Bedrock: Sonnet 5.6"]
    Knowledge(["AWS Knowledge MCP Server"])
  end

  subgraph Storage["Storage"]
    PublicData[("S3 bucket: public/")]
    PrivateData[("S3 bucket: raw/, work/ and the caption inbox")]
    ChatTable[("DynamoDB chat table")]
    JobSecret[("Secrets Manager secret")]
  end

  subgraph Processing["Processing"]
    Job["CronJob refresh"]
    Cli["reinvent CLI on a work machine"]
  end

  subgraph Ingestion["Ingestion"]
    YouTube(["YouTube Data API"])
    Catalog(["re:Invent session catalog"])
    News(["AWS What's New list"])
    Kit["Caption kit on a PC"]
  end

  Visitor --> Waf --> Cdn
  Visitor --- Worker
  Cdn -->|"/data, /img, /downloads"| PublicData
  Cdn -->|"pages and /api through a VPC origin"| Alb --> Web
  Web --> ChatApi
  ChatApi --> ChatTable
  ChatApi --> Haiku
  Haiku --> Tools
  Tools --> PublicData
  Tools --> Knowledge
  Job --> JobSecret
  Job --> YouTube
  Job --> Catalog
  Job --> News
  Job --> Sonnet
  Job --> PrivateData
  Job --> PublicData
  Kit -->|"caption files"| PrivateData
  Kit -->|"caption bundle"| Cli
  Cli --> Sonnet
  Cli --> PrivateData
  Cli --> PublicData
```

## 데이터 흐름 요약

페이지 한 번의 조회입니다.

```mermaid
flowchart LR
  Browser(["Browser"]) --> Edge["CloudFront and WAF"]
  Edge -->|"pages and build assets"| Alb["Internal ALB"] --> Pods["Web pods"]
  Edge -->|"/data and /img"| Bucket[("S3: public/")]
```

웹 Pod는 페이지를 그릴 때 세션 데이터를 읽지 않습니다. 브라우저가 `/data/`에서 연도의 목록 파일, 이름표 파일, 세션 파일을 받아 필터, 정렬, 추천을 스스로 합니다. 선호, 찜한 세션, 테마는 브라우저에만 저장하고 AI 도우미에게 질문할 때 선호를 함께 보냅니다.

AI 도우미에게 하는 질문입니다.

```mermaid
flowchart LR
  Browser(["Browser"]) -->|"POST /api/chat"| Edge["CloudFront and WAF"] --> Pod["Web pod"]
  Pod --> Table[("DynamoDB: limits, spend, cached answers")]
  Pod --> Model["Bedrock: Haiku 5.5"]
  Model -->|"tool calls"| Tools["Tools"]
  Tools --> Bucket[("S3: public/")]
  Tools --> Knowledge(["AWS Knowledge MCP Server"])
  Pod -->|"server-sent events"| Browser
```

Pod는 본문 검사, 방문자 시간 창의 요청 수 확인, 캐시한 답 찾기, 하루 예산 확인을 차례로 마친 다음에야 agent 루프를 시작합니다. 모델은 도구 결과로 답하며 도구는 화면이 읽는 공개 파일을 그대로 읽습니다. 토큰 수는 스트림이 흐르는 동안 사용액으로 바꾸므로 중간에 끊긴 호출도 집계됩니다.

행사 연도의 예약 갱신입니다.

```mermaid
flowchart LR
  Cron["CronJob refresh"] --> Pull["Pull from the bucket"] --> Collect["Collect: What's New, catalog, videos"]
  Collect --> Guard{"Count guard"}
  Guard -->|"passes"| Generate["Generate with Sonnet 5.6"] --> Build["Build public files"] --> Push["Push work, raw, public"] --> Status["Write status.json last"]
  Guard -->|"fails"| Status
```

세 단계는 각자 돌기 때문에 원본 하나가 실패해도 나머지는 멈추지 않습니다. 건수 확인을 지난 뒤에 실패한 단계는 비용을 들여 만든 작업 기록만 올리고 공개 파일은 그대로 둡니다.

손으로 하는 자막 가져오기와 세션 정리입니다.

```mermaid
flowchart LR
  Kit["PC: caption kit"] -->|"bundle of json3 files"| Import["reinvent import-captions"] --> Writeups["reinvent generate-sessions"] --> BuildCmd["reinvent build"] --> Publish["scripts/publish-data.sh"] --> Bucket[("S3 bucket")]
```

세션 정리는 그 세션 영상의 자막으로 모델을 세 번 불러(사실 추출, 본문, 검증) 만듭니다. 지금의 자막으로 썼고 링크 검사를 통과한 정리만 세션 파일에 합칩니다.

## 인프라

### 배포 리전
- 클러스터, 버킷, 테이블, 비밀, 이미지 저장소 둘은 ap-northeast-2(서울)에 있습니다. CloudFront는 전역 서비스이고 CloudFront용 웹 ACL은 us-east-1에만 둘 수 있어 그곳에 만듭니다. 두 모델은 서울에서 `global.` 추론 프로필로 부릅니다.

### 모듈과 리소스

`infra/terraform/` 아래에 Terraform 스택이 넷 있고 상태는 각자 로컬에 둡니다. `edge`, `chat`, `pipeline`은 `base`의 출력을 그 상태 파일에서 읽습니다.

| 스택 | 리소스 | 내용 |
|---|---|---|
| `base` | `aws_ecr_repository.web` | 웹 이미지 저장소. 올릴 때 검사합니다 |
| `base` | `aws_s3_bucket.content` | 콘텐츠 버킷. 공개 접근 설정을 모두 막았습니다 |
| `base` | `aws_security_group.alb` | 내부 ALB의 앞쪽 보안 그룹. 나가는 규칙은 클러스터 보안 그룹의 웹 포트 하나입니다 |
| `edge` | `aws_cloudfront_vpc_origin.web` | 내부 ALB의 80번 포트에 HTTP로 닿는 VPC origin |
| `edge` | `aws_vpc_security_group_ingress_rule.alb_from_cloudfront` | CloudFront가 VPC origin용으로 만든 보안 그룹만 ALB의 80번 포트에 닿게 합니다 |
| `edge` | `aws_cloudfront_origin_access_control.content` | CloudFront가 버킷에 보내는 요청에 서명합니다 |
| `edge` | `aws_cloudfront_response_headers_policy.site` | 모든 응답의 보안 헤더. 전송 보안, 형식 추측 금지, 프레임 금지, referrer 정책, 콘텐츠 보안 정책입니다 |
| `edge` | `aws_wafv2_web_acl.site` | AWS 공통 규칙 묶음, 주소별 속도 제한, `/api/chat`에 거는 더 엄격한 속도 제한 |
| `edge` | `aws_cloudfront_distribution.site` | origin 둘(웹 Pod와 버킷의 `public/` 경로)과 아래에 적은 캐시 동작 |
| `edge` | `aws_s3_bucket_policy.content` | 이 배포만 `public/`을 읽게 합니다 |
| `edge` | `aws_s3_bucket.logs` | CloudFront 요청 로그. 보존 기간이 지나면 지웁니다 |
| `chat` | `aws_dynamodb_table.chat` | 온디맨드 테이블. 파티션 키는 `pk`이고 `expiresAt`으로 만료됩니다 |
| `chat` | `aws_iam_role.web` | 웹 Pod의 역할. Haiku 5.5 호출, 테이블 사용, `public/` 읽기와 나열을 허용합니다 |
| `chat` | `aws_eks_pod_identity_association.web` | 역할을 네임스페이스 `reinvent`의 서비스 계정 `web`에 연결합니다 |
| `chat` | `random_password.hash` | 방문자 주소의 해시에 섞는 비밀 값 |
| `pipeline` | `aws_ecr_repository.pipeline` | 갱신 이미지 저장소. 태그를 바꿀 수 없고 최신 이미지 열 개를 남깁니다 |
| `pipeline` | `aws_secretsmanager_secret.pipeline` | YouTube 키와 카탈로그 접근 값. 값이 Terraform 상태에 들어가지 않도록 값 없이 만듭니다 |
| `pipeline` | `aws_iam_role.pipeline` | 갱신 작업의 역할. Sonnet 5.6 호출, 비공개 경로 읽기, 행사 연도의 정해진 객체만 쓰기와 지우기를 허용합니다 |
| `pipeline` | `aws_eks_pod_identity_association.pipeline` | 역할을 네임스페이스 `reinvent`의 서비스 계정 `pipeline`에 연결합니다 |

배포의 캐시 동작입니다.

| 경로 | origin | 캐시 |
|---|---|---|
| 기본 | 웹 Pod | 하지 않습니다 |
| `/_next/static/*` | 웹 Pod | 캐시합니다. 빌드 자산의 이름에 해시가 들어 있습니다 |
| `/api/*` | 웹 Pod | 캐시도 압축도 하지 않습니다. 스트림으로 보내는 답이 중간에 쌓이지 않게 합니다 |
| `/data/*`, `/downloads/*`, `/img/*` | 버킷의 `public/` 경로 | 올릴 때 정한 `Cache-Control` 헤더만큼 캐시합니다 |

쿠버네티스 객체입니다. 노드 객체 둘을 빼면 모두 네임스페이스 `reinvent`에 있습니다.

| 파일 | 객체 |
|---|---|
| `k8s/web/nodepool.yaml` | EC2NodeClass와 NodePool `reinvent`. arm64, 온디맨드, c와 m 계열의 vCPU 두 개 인스턴스이고 taint로 다른 워크로드와 나눕니다 |
| `k8s/web/web.yaml` | Namespace, ServiceAccount `web`, Deployment, Service, PodDisruptionBudget, HorizontalPodAutoscaler(복제본 2개에서 6개), 내부 ALB를 만드는 Ingress |
| `k8s/pipeline/pipeline.yaml` | ServiceAccount `pipeline`과 CronJob `refresh` |

### 배포된 리소스
- 사이트 주소는 스택 `edge`의 출력 `site_domain`입니다. 저장소에는 적지 않으며 `terraform -chdir=infra/terraform/edge output -raw site_domain`으로 읽습니다.
- 클러스터는 다른 작업과 함께 씁니다. 이 프로젝트의 것은 네임스페이스 `reinvent`, 같은 이름의 NodePool과 EC2NodeClass, Pod Identity 연결 둘이며 클러스터의 다른 것은 건드리지 않습니다.
- 이미지 참조와 버킷, 테이블, 비밀의 이름은 매니페스트에 없습니다. `k8s/web/install.sh`와 `k8s/pipeline/install.sh`가 Terraform 출력과 git이 추적하지 않는 파일에서 읽어 채웁니다.
- 두 컨테이너 모두 루트가 아닌 사용자로 돌고 루트 파일 시스템은 읽기 전용이며 capability를 모두 뺐습니다.

## 주요 설계 결정

- 콘텐츠를 미리 만들어 S3에 저장하고 페이지는 그 파일만 읽습니다. 페이지 조회에는 모델 호출이 없고 그 순간 YouTube나 카탈로그가 답하지 않아도 화면이 열립니다. 요청 시점에 모델을 부르는 기능은 AI 도우미 하나입니다.
- AI 도우미는 Haiku 5.5를, 그 밖의 생성은 모두 Sonnet 5.6을 씁니다. 소유자가 정한 규칙이고 역할이 이를 강제합니다. 웹 Pod의 역할은 Haiku 5.5만, 갱신 작업의 역할은 Sonnet 5.6만 부를 수 있습니다. AI 도우미는 사용액을 Haiku 5.5 가격으로 계산하므로 다른 모델 id도 받지 않습니다.
- 들어오는 길은 CloudFront에서 VPC origin, 내부 ALB, 사설 서브넷의 Pod로 이어지는 하나뿐입니다. ALB의 보안 그룹은 CloudFront가 VPC origin용으로 만든 보안 그룹만 받으므로 방화벽과 헤더를 돌아서 Pod에 닿는 길이 없습니다.
- 자막은 PC에서 받습니다. YouTube가 서버 주소에서 보내는 영상 단위 요청에 봇 확인으로 답하기 때문입니다. 이 확인은 우회하지 않습니다. 목록과 메타데이터는 YouTube Data API로 계속 받습니다.
- 갱신 작업은 게시할 내용을 스스로 지킵니다. 원본이 지난 정상 실행의 90%보다 적게 돌려주면 아무것도 쓰기 전에 그 단계를 실패로 처리합니다. 공개 파일은 항목의 4분의 3 이상에 한국어 글이 있을 때만 올립니다. 한 번에 만드는 수에는 상한이 있습니다. 공지 정리가 연속 열 번 실패하면 새 항목을 시작하지 않습니다. 상태 파일은 마지막에 씁니다. 일부만 수집한 상태에서 삭제를 포함해 동기화하면 사이트에서 콘텐츠가 사라지기 때문입니다.
- 갱신 작업의 역할은 행사 연도의 정해진 객체만 쓰고 지울 수 있고 테스트가 그 목록을 작업이 올리는 것과 비교합니다. 작업에 실수가 있어도 다른 연도나 이전 작업의 비공개 데이터에는 닿지 못합니다.
- What's New는 연도 태그 없이 받고 페이지 크기 100과 73으로 두 번 훑습니다. 새 게시 경로로 올라온 글에는 연도 태그가 없어 필터가 놓쳤고 같은 분에 올라온 글의 순서가 요청마다 달라 한 번만 훑으면 페이지 경계에서 항목 하나를 건너뛸 수 있기 때문입니다.
- 세션 제목은 번역하지 않습니다. 모든 언어에서 원제목을 보여 주고 한국어로 만드는 글은 한 줄 소개, 요약, 정리입니다.
- 생성한 글은 저장하기 전에 검사합니다. 숫자는 원문에 있어야 하고 길이에는 한도가 있습니다. 공지 정리에는 웹 주소를 넣지 못합니다. 검증 단계에서 30% 넘게 깎인 세션 정리는 쓰지 않습니다. 기록에 입력의 해시를 남기므로 원문이 바뀐 항목만 다시 만듭니다.
- AI 도우미의 한도는 네 겹입니다. 방화벽의 `/api/chat` 속도 규칙, 방문자와 시간 창별 요청 수, 하루 예산, 첫 질문의 캐시입니다. 방문자는 하루 동안 주소의 키 있는 해시로 세고 주소 자체는 저장하지 않습니다.
- 클러스터를 함께 쓰므로 이 프로젝트는 `reinvent` 네임스페이스와 NodePool 안에 머뭅니다. Terraform이 클러스터에 정의하는 것은 Pod Identity 연결 둘뿐이고 노드에는 taint가 있어 다른 워크로드가 올라오지 않습니다.
- 작업용 장비에서 게시할 때는 이미지를 먼저, 목록이 가리키는 파일을 다음에, 목록을 마지막에 올려 목록이 아직 없는 파일을 가리키는 일이 없게 합니다. 올리기 전에 버킷의 상태 파일과 로컬의 것을 비교해 클러스터가 더 새로운 내용을 게시했으면 멈춥니다.
- 환경 값은 저장소에 두지 않습니다. 매니페스트에는 자리표시자만 있고 설치 스크립트가 Terraform 출력으로 채우며 이미지 참조는 git이 추적하지 않는 파일에 있습니다.

## 운영
- 모든 배포(데이터 게시, 이미지, 매니페스트, Terraform 변경)는 그 배포에 소유자의 명시적 승인을 먼저 받습니다.
- 처음 배포, 다시 배포, AI 도우미와 갱신 작업 켜기, 사이트 내리기의 순서는 [docs/runbooks/deploy.md](runbooks/deploy.md)에 있습니다.
- 카탈로그가 수집기를 거절하기 시작하면 [docs/runbooks/catalog-access-values.md](runbooks/catalog-access-values.md)를 따릅니다.
- 갱신 작업이 켜져 있는 동안에는 행사 연도의 데이터를 다루거나 작업용 장비에서 게시하기 전에 `scripts/pull-data.sh --cluster`를 실행하고 작업이 도는 중에는 게시하지 않습니다.
- 배포한 뒤에는 `scripts/verify-site.sh`로 사이트를 바깥에서 점검합니다.
- 새로 참여하는 사람의 첫 순서는 [docs/onboarding.md](onboarding.md)에 있습니다.
- 경로, 데이터 파일, 명령은 [docs/api-reference.md](api-reference.md)에, 계층별 안내는 [docs/reference/INDEX.md](reference/INDEX.md)에 있습니다.
- 규칙은 `CLAUDE.md`와 설계 문서 `docs/superpowers/specs/2026-11-18-my-reinvent-design.md`에 있습니다. `docs/superpowers/plans/` 아래의 계획 문서에는 단계마다 만든 것과 검토로 바뀐 것이 적혀 있습니다.
