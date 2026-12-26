# my-reinvent

![Version](https://img.shields.io/badge/version-0.1.0-blue.svg)
![License](https://img.shields.io/badge/license-not%20chosen-lightgrey.svg)
<a href="#english"><img src="https://img.shields.io/badge/lang-English-blue.svg" alt="English"></a>
<a href="#korean"><img src="https://img.shields.io/badge/lang-한국어-red.svg" alt="한국어"></a>

A site and its content pipeline for finding and reading the sessions, videos and What's New of AWS re:Invent 2025 and 2026 in one place | AWS re:Invent 2025와 2026의 세션, 영상, What's New를 한곳에서 찾고 읽는 사이트와 콘텐츠 파이프라인

---

<a id="english"></a>

# English

## Overview

my-reinvent builds a public site, "re:Invent Session Guide", where a visitor finds re:Invent sessions without logging in, watches their videos, reads what a session covered in Korean and English, and sees the What's New announcements of the same period next to them. It covers the 2026 session catalog (schedule, titles, abstracts, venues, speakers), the 2025 session videos, and What's New for all of 2025 and for October to December 2026.

The repository has two halves. A Python command, `reinvent`, collects the sources, normalizes them into one session model, writes the Korean and English text with Sonnet 5.6 on Amazon Bedrock, and publishes everything as JSON files to an S3 bucket. A Next.js app in `web/` reads those files and adds search, filters, personal picks, an agenda, a venue map and a chat window. The site is served by CloudFront in front of an internal ALB and pods on Amazon EKS, and the content bucket is served by the same distribution.

The design is recorded in the [design spec](docs/superpowers/specs/2026-11-18-my-reinvent-design.md). The [architecture document](docs/architecture.md), the [implementation references](docs/reference/INDEX.md), the [onboarding guide](docs/onboarding.md) and the [deploy runbook](docs/runbooks/deploy.md) describe how it is built and operated.

## Features

- **Sessions and videos in one model** — The 2026 catalog and the 2025 videos become one list with search, filters, sorting and a table view. A session page shows the video, summary tabs, chapters with time links and related items. Session titles stay in their original language.
- **Text written ahead of time** — Sonnet 5.6 writes Korean one-liners and summaries from the abstracts, and a summary and a write-up of a session from its captions. A write-up is checked against the transcript before it is stored, and nothing is generated while a visitor waits.
- **What's New with a write-up per announcement** — Announcements are grouped by category, searched, and filtered by period, loaded month by month. Each announcement has its own page with a Korean and an English write-up and the link to the original at the end.
- **Personal picks, agenda and calendar export** — A visitor's position, role, industry, topics and interests stay in the browser and rank the sessions. Pinned and recommended sessions form an agenda that exports to a calendar file.
- **Venue map and day route** — A schematic map shows the venues and the travel times between them. The route of one agenda day is drawn on it, and a leg that leaves too little time is marked.
- **AI Chatbot window** — A floating window answers with Haiku 5.5 and four tools: session search, one session, What's New search and the AWS Knowledge MCP server. Requests are limited per address, a daily budget caps the spend, and answers are cached.
- **Installable and usable offline** — A web app manifest, icons and a service worker make the site installable. Pages and data files a visitor has opened stay readable without a network.
- **Refresh four times a day** — One command runs three independent steps (What's New, catalog, videos) and writes a status file. A CronJob on the cluster runs it on a schedule, and the footer shows when the data was last refreshed.
- **Korean and English, light and dark** — Every screen exists under `/ko` and `/en`, with a theme switch.

## Prerequisites

- Python 3.12 and `uv`
- Node.js 24 or newer with npm
- `jq`, `git` and Bash 4 or newer
- To collect: a YouTube Data API key in `~/.config/my-reinvent/youtube_api_key` and the catalog access values in `~/.config/my-reinvent/catalog.json`. When the values are missing or have changed, follow `docs/runbooks/catalog-access-values.md`.
- To generate text: AWS credentials that may call Sonnet 5.6 (`global.anthropic.claude-sonnet-5-6`) through Amazon Bedrock
- To deploy: Terraform 1.14 or newer, the AWS CLI, Docker, `kubectl` and an EKS cluster. See `docs/runbooks/deploy.md`.

Keys and access values never go into the repository.

## Installation

```bash
# 0. Clone
git clone https://github.com/whchoi98/my-reinvent.git
cd my-reinvent

# 1. Check the tools, install the Python and web dependencies, install the git hooks
bash scripts/setup.sh

# 2. Confirm that the tests run
uv run pytest -q
```

`scripts/setup.sh` runs `uv sync` and `npm ci` in `web/` and calls nothing in AWS.

## Usage

### Collect and build

```bash
uv run reinvent collect-youtube --year 2025     # video list and descriptions
uv run reinvent collect-catalog --year 2026     # session catalog, once a day; --refresh collects again on the same day
uv run reinvent collect-whatsnew --year 2026    # What's New inside the window of the year
uv run reinvent collect-thumbnails --year 2025  # video thumbnails
uv run reinvent build --year 2026               # session index and one detail file per session
uv run reinvent build-whatsnew --year 2026      # What's New index, month files and one file per announcement
```

The commands write to `data/`, a local folder with the layout of the bucket. Choose another folder with `--data-dir`.

### Generate the Korean and English text

```bash
uv run reinvent generate-abstracts --year 2026  # Korean one-liners and summaries from the abstracts
uv run reinvent generate-whatsnew --year 2026   # Korean titles and summaries of What's New
uv run reinvent generate-insights --year 2026   # a Korean and an English write-up per announcement
uv run reinvent generate-sessions --year 2025   # summary and write-up of a session from its captions
```

Every command calls Sonnet 5.6 and is billed. `--limit` caps how many items one run writes, and a run continues where the last one stopped. Run `build` and `build-whatsnew` again afterwards to merge the text into the public files.

### Bring captions from a PC

YouTube blocks caption requests from the server, so captions are collected on a PC. Follow `tools/pc-captions/README.md`, then import the bundle.

```bash
uv run reinvent pending-captions --year 2026    # videos that still need captions
uv run reinvent import-captions --year 2025 data/inbox/captions-2025.zip
scripts/push-captions.sh captions-2026.zip 2026 # or upload the bundle to the inbox of the bucket
```

### Refresh in one command

```bash
CONTENT_BUCKET=<bucket> uv run reinvent refresh --year 2026 --no-push
```

`refresh` runs the steps `whatsnew`, `catalog` and `videos` (choose with `--steps`), each one on its own, and records the result in a status file. Without `--no-push` it uploads what it built. On the cluster the same command runs as the CronJob in `k8s/pipeline`.

### Preview the site

```bash
scripts/preview-web.sh                          # builds the app and serves it on port 3210
```

The preview serves `data/public` behind the same paths and response headers as the deployed site, so the build commands have to run first. Set `CHAT_CONTENT_DIR` to the `data/public` folder to let the chat window read the local files.

### Deploy

The site consists of CloudFront, an internal ALB, the `reinvent` namespace of an EKS cluster and an S3 bucket. The order and the commands are in `docs/runbooks/deploy.md`. A deployment runs only after the owner approves it, and the deployed address and account values are not written in the repository.

| Location | Contents |
|---|---|
| `infra/terraform/base` | Image repository, content bucket, security group of the internal ALB |
| `infra/terraform/edge` | CloudFront distribution, VPC origin, web ACL, bucket policy, security response headers |
| `infra/terraform/chat` | Table of the chat window and the role of the web pods |
| `infra/terraform/pipeline` | Image repository, secret and role of the refresh job |
| `k8s/web` | Node pool, web workload and the Ingress that creates the internal ALB |
| `k8s/pipeline` | CronJob `refresh` and its service account |

## Configuration

Values are never committed. `.env.example` lists the same names without values.

| Variable | Description | Default |
|---|---|---|
| `REINVENT_CONFIG_DIR` | Folder of the YouTube key file and `catalog.json` | `~/.config/my-reinvent` |
| `YOUTUBE_API_KEY` | YouTube Data API key; replaces the key file | none |
| `CATALOG_API_PROFILE_ID` | First catalog access value; with the next one it replaces `catalog.json` | none |
| `CATALOG_WIDGET_ID` | Second catalog access value | none |
| `AWS_REGION` | Region of the Bedrock calls and of the web app's AWS clients | `ap-northeast-2` |
| `CONTENT_BUCKET` | Content bucket: `reinvent refresh` uploads to it and the chat window reads the public files from it | none |
| `REFRESH_MAX_TITLES` | What's New titles one refresh run may write | `300` |
| `REFRESH_MAX_INSIGHTS` | What's New write-ups one refresh run may write | `150` |
| `REFRESH_MAX_ABSTRACTS` | Session summaries one refresh run may write | `400` |
| `REFRESH_YEAR` | Year the refresh image works on | `2026` |
| `PIPELINE_SECRET` | Name of the secret the refresh image reads its access values from | none (required in the image) |
| `DATA_DIR` | Local mirror used by `scripts/pull-data.sh` and `scripts/publish-data.sh` | `data/` in the repository |
| `CHAT_TABLE` | DynamoDB table for limits, spend and cached answers; without it they are kept per process | none |
| `CHAT_CONTENT_DIR` | Local folder the chat window reads when no bucket is set | none |
| `CHAT_HASH_SECRET` | Key of the visitor hash | empty |
| `CHAT_MODEL` | Model of the chat window; only a Haiku 5.5 model id is accepted | `global.anthropic.claude-haiku-5-5` |
| `CHAT_IP_LIMIT` | Requests one address may send in a window | `20` |
| `CHAT_IP_WINDOW_SEC` | Length of that window in seconds | `600` |
| `CHAT_DAILY_BUDGET_USD` | Daily spend of the chat window in US dollars | `10` |
| `CHAT_CACHE_TTL_SEC` | Seconds a cached answer is kept | `86400` |
| `PORT` | Port of `scripts/preview-web.sh` | `3210` |
| `SKIP_BUILD` | `1` lets the preview reuse the last build | `0` |
| `SITE_DOMAIN` | Domain `scripts/verify-site.sh` checks | the output of the `edge` stack |
| `CLUSTER_NAME` | Cluster the install scripts in `k8s/` accept as the kubectl context | `ow-on-gpu` |
| `KUBECONFIG` | kubeconfig file of the install scripts | `.kubeconfig` in the repository |
| `ALLOW_STALE` | `1` lets `scripts/publish-data.sh` publish a mirror older than the bucket | unset |
| `ALLOW_SHRINK` | `1` lets it publish a smaller What's New | unset |
| `ALLOW_ENGLISH_ONLY` | `1` lets it publish without Korean text | unset |
| `FORCE` | `1` lets `k8s/pipeline/install.sh run-now` start close to a scheduled run | unset |

## Project Structure

```text
my-reinvent/
  src/reinvent/            # Python package behind the reinvent command
    collectors/            # YouTube metadata, session catalog, What's New, thumbnails
    normalize/             # raw data to the session model and the public JSON
    generate/              # Sonnet 5.6 text: abstracts, session write-ups, What's New titles and write-ups
    captions.py            # import of caption bundles collected on a PC
    refresh.py             # the steps of one refresh run and the status file
    mirror.py              # sync between the local mirror and the bucket
    cli.py                 # command line
  web/                     # Next.js app (App Router)
    app/                   # pages under /[lang]/[year], /api/chat, /healthz
    components/            # screens: home, sessions, detail, agenda, map, whatsnew, chat
    lib/                   # search, filters, recommendation, agenda, route, chat service
    public/                # service worker, offline page, icons
  infra/terraform/         # four stacks: base, edge, chat, pipeline
  k8s/web/                 # node pool, web workload, internal ALB ingress
  k8s/pipeline/            # CronJob of the refresh job
  scripts/                 # build, publish, pull, preview, verify, setup, hooks
  tools/pc-captions/       # caption collection kit for a PC
  tools/fonts/             # subset builder of the mono fonts
  tests/                   # pytest suites and the harness tests
  docs/                    # architecture, references, runbooks, specs and plans
  data/                    # local mirror of the bucket, not tracked by git
```

| Path | Contents |
|---|---|
| `data/raw/` | Sources as received. Not published |
| `data/work/` | Intermediate results of generation. Not published |
| `data/public/` | JSON files the site reads |
| `data/inbox/` | Caption bundles brought from a PC |

## Testing

```bash
# Python: collectors, normalization, generation, refresh and the scripts
uv run pytest -q

# Web: the logic and the components (vitest), then the types
cd web && npm test
cd web && npm run typecheck

# Harness tests: the Claude Code hooks and settings, the secret scan, the structure of the documents
bash tests/run-all.sh
```

## API Documentation

The site has two server routes. Everything else a page needs is a static JSON file under `/data/`, served from the content bucket.

| Route | Purpose |
|---|---|
| `POST /api/chat` | Chat request; the answer comes back as an event stream (`text/event-stream`) |
| `GET /healthz` | Health check of the web pods |

The request and response formats, the error codes and the data files are in the [API reference](docs/api-reference.md).

## Contributing

1. Fork the repository
2. Create your branch (`git checkout -b feat/session-filter`)
3. Commit your changes (`git commit -m 'feat: filter sessions by venue'`)
4. Push to the branch (`git push origin feat/session-filter`)
5. Open a Pull Request

- Write commit messages in English as Conventional Commits (`feat:`, `fix:`, `docs:`, `test:`, `chore:`).
- Run `bash scripts/install-hooks.sh` once. One hook removes Co-Authored-By lines from commit messages, and one runs the secret and identifier scan (`scripts/secret-scan.sh`) on what is staged.
- Never commit account ids, ARNs, deployed addresses, bucket names or keys.
- Code and comments are English. Session titles are never translated.

## License

This repository does not include a LICENSE file yet. No license has been chosen.

The two mono fonts in `web/app/fonts/` are a subset of D2Coding (SIL Open Font License 1.1) built by `tools/fonts/subset_d2coding.py`. They carry another family name because D2Coding is a reserved font name, and the license is in `web/app/fonts/OFL-D2Coding.txt`. The body face, Pretendard, comes from the npm package `pretendard`.

## Contact

- Maintainer: [WooHyung Choi (whchoi98)](https://github.com/whchoi98)
- Issues: [github.com/whchoi98/my-reinvent/issues](https://github.com/whchoi98/my-reinvent/issues)

---

<a id="korean"></a>

# 한국어

## 개요

my-reinvent는 공개 사이트 "re:Invent 세션 안내"를 만듭니다. 방문자는 로그인 없이 re:Invent 세션을 찾고, 영상을 보고, 세션 내용을 한국어와 영어로 읽고, 같은 시기의 What's New 공지를 함께 봅니다. 2026년 세션 카탈로그(일정, 제목, 초록, 장소, 발표자), 2025년 세션 영상, 2025년 전체와 2026년 10월부터 12월까지의 What's New를 다룹니다.

저장소는 두 부분으로 이루어집니다. Python 명령 `reinvent`가 원본을 수집하고, 하나의 세션 모델로 정규화하고, Amazon Bedrock의 Sonnet 5.6으로 한국어와 영어 글을 쓰고, 전부를 JSON 파일로 S3 버킷에 올립니다. `web/`의 Next.js 앱은 그 파일을 읽어 검색, 필터, 맞춤 추천, 일정, 행사장 지도, 대화 창을 더합니다. 사이트는 CloudFront 뒤의 내부 ALB와 Amazon EKS의 Pod가 제공하고, 콘텐츠 버킷도 같은 배포가 제공합니다.

설계는 [설계 문서](docs/superpowers/specs/2026-11-18-my-reinvent-design.md)에 있습니다. 만들고 운영하는 방법은 [아키텍처 문서](docs/architecture.md), [구현 참조 문서](docs/reference/INDEX.md), [온보딩 안내](docs/onboarding.md), [배포 절차](docs/runbooks/deploy.md)에 있습니다.

## 주요 기능

- **세션과 영상을 하나의 모델로** — 2026년 카탈로그와 2025년 영상이 하나의 목록이 되고, 검색, 필터, 정렬, 표 보기를 제공합니다. 세션 화면은 영상, 요약 탭, 시간 링크가 있는 챕터, 관련 항목을 보여 줍니다. 세션 제목은 원문 그대로 둡니다.
- **미리 써 두는 글** — Sonnet 5.6이 초록으로 한국어 한 줄 소개와 요약을 쓰고, 자막으로 세션 요약과 정리를 씁니다. 정리는 대본과 대조해 확인한 뒤 저장하고, 방문자가 기다리는 동안 생성하는 글은 없습니다.
- **공지마다 정리가 있는 What's New** — 공지를 카테고리로 묶고, 검색하고, 기간으로 걸러 월 단위로 불러옵니다. 공지마다 화면이 있고, 한국어와 영어 정리와 함께 원문 링크를 끝에 둡니다.
- **맞춤 추천, 일정, 캘린더 내보내기** — 방문자의 직책, 직군, 산업, 주제, 관심사는 브라우저에만 남고 세션 순위를 정합니다. 저장한 세션과 추천 세션으로 일정을 만들고 캘린더 파일로 내보냅니다.
- **행사장 지도와 하루 동선** — 약도에 행사장과 행사장 사이 이동 시간을 표시합니다. 일정 하루의 동선을 지도에 그리고, 시간이 빠듯한 구간을 표시합니다.
- **AI Chatbot 창** — 떠 있는 창이 Haiku 5.5와 도구 네 개(세션 검색, 세션 한 건, What's New 검색, AWS Knowledge MCP 서버)로 답합니다. 주소마다 요청 수를 제한하고, 하루 예산으로 비용을 막고, 답을 캐시합니다.
- **설치와 오프라인 사용** — 웹 앱 매니페스트, 아이콘, 서비스 워커가 있어 사이트를 설치할 수 있습니다. 방문자가 연 화면과 데이터 파일은 네트워크 없이도 읽힙니다.
- **하루 네 번 갱신** — 명령 하나가 서로 독립된 세 단계(What's New, 카탈로그, 영상)를 실행하고 상태 파일을 씁니다. 클러스터의 CronJob이 예약 시각에 실행하고, 바닥글이 마지막 갱신 시각을 보여 줍니다.
- **한국어와 영어, 라이트와 다크** — 모든 화면이 `/ko`와 `/en` 아래에 있고 테마 전환을 제공합니다.

## 사전 요구 사항

- Python 3.12와 `uv`
- Node.js 24 이상과 npm
- `jq`, `git`, Bash 4 이상
- 수집할 때: `~/.config/my-reinvent/youtube_api_key`의 YouTube Data API 키와 `~/.config/my-reinvent/catalog.json`의 카탈로그 접근 값. 값이 없거나 바뀌었으면 `docs/runbooks/catalog-access-values.md`를 따릅니다.
- 글을 생성할 때: Amazon Bedrock으로 Sonnet 5.6(`global.anthropic.claude-sonnet-5-6`)을 호출할 수 있는 AWS 자격 증명
- 배포할 때: Terraform 1.14 이상, AWS CLI, Docker, `kubectl`, EKS 클러스터. `docs/runbooks/deploy.md`를 참고합니다.

키와 접근 값은 저장소에 넣지 않습니다.

## 설치 방법

```bash
# 0. 복제
git clone https://github.com/whchoi98/my-reinvent.git
cd my-reinvent

# 1. 도구 확인, Python과 웹 의존성 설치, git 훅 설치
bash scripts/setup.sh

# 2. 테스트가 도는지 확인
uv run pytest -q
```

`scripts/setup.sh`는 `uv sync`와 `web/`의 `npm ci`를 실행하고 AWS에는 아무것도 호출하지 않습니다.

## 사용법

### 수집과 빌드

```bash
uv run reinvent collect-youtube --year 2025     # 영상 목록과 설명문
uv run reinvent collect-catalog --year 2026     # 세션 카탈로그, 하루 한 번. --refresh를 붙이면 같은 날 다시 받는다
uv run reinvent collect-whatsnew --year 2026    # 그 해 수집 기간 안의 What's New
uv run reinvent collect-thumbnails --year 2025  # 영상 썸네일
uv run reinvent build --year 2026               # 세션 목록과 세션별 상세 파일
uv run reinvent build-whatsnew --year 2026      # What's New 목록, 월별 파일, 공지별 파일
```

명령은 버킷 구조를 본뜬 로컬 폴더 `data/`에 씁니다. 다른 폴더를 쓰려면 `--data-dir`를 붙입니다.

### 한국어와 영어 글 생성

```bash
uv run reinvent generate-abstracts --year 2026  # 초록으로 쓰는 한국어 한 줄 소개와 요약
uv run reinvent generate-whatsnew --year 2026   # What's New의 한국어 제목과 요약
uv run reinvent generate-insights --year 2026   # 공지마다 한국어와 영어 정리
uv run reinvent generate-sessions --year 2025   # 자막으로 쓰는 세션 요약과 정리
```

모든 명령이 Sonnet 5.6을 호출하고 비용이 듭니다. `--limit`는 한 번에 쓰는 건수를 제한하고, 다시 실행하면 지난번에 멈춘 곳부터 이어집니다. 끝난 뒤 `build`와 `build-whatsnew`를 다시 실행해 글을 공개 파일에 합칩니다.

### PC에서 자막 가져오기

서버에서는 YouTube가 자막 요청을 막으므로 자막은 PC에서 받습니다. `tools/pc-captions/README.md`를 따라 받은 뒤 묶음을 가져옵니다.

```bash
uv run reinvent pending-captions --year 2026    # 아직 자막이 필요한 영상
uv run reinvent import-captions --year 2025 data/inbox/captions-2025.zip
scripts/push-captions.sh captions-2026.zip 2026 # 또는 묶음을 버킷의 inbox에 올린다
```

### 명령 하나로 갱신

```bash
CONTENT_BUCKET=<bucket> uv run reinvent refresh --year 2026 --no-push
```

`refresh`는 `whatsnew`, `catalog`, `videos` 단계를 서로 독립해서 실행하고(`--steps`로 고릅니다) 결과를 상태 파일에 적습니다. `--no-push`를 빼면 만든 파일을 올립니다. 클러스터에서는 같은 명령이 `k8s/pipeline`의 CronJob으로 실행됩니다.

### 사이트 미리 보기

```bash
scripts/preview-web.sh                          # 앱을 빌드해 3210번 포트로 제공한다
```

미리 보기는 배포한 사이트와 같은 경로와 응답 헤더로 `data/public`을 제공하므로 빌드 명령을 먼저 실행해야 합니다. 대화 창이 로컬 파일을 읽게 하려면 `CHAT_CONTENT_DIR`에 `data/public` 폴더를 지정합니다.

### 배포

사이트는 CloudFront, 내부 ALB, EKS 클러스터의 `reinvent` 네임스페이스, S3 버킷으로 이루어집니다. 순서와 명령은 `docs/runbooks/deploy.md`에 있습니다. 배포는 소유자가 승인한 뒤에만 실행하고, 배포 주소와 계정 값은 저장소에 적지 않습니다.

| 위치 | 내용 |
|---|---|
| `infra/terraform/base` | 이미지 저장소, 콘텐츠 버킷, 내부 ALB의 보안 그룹 |
| `infra/terraform/edge` | CloudFront 배포, VPC origin, 웹 ACL, 버킷 정책, 보안 응답 헤더 |
| `infra/terraform/chat` | 대화 창의 테이블과 웹 Pod의 역할 |
| `infra/terraform/pipeline` | 갱신 작업의 이미지 저장소, 비밀, 역할 |
| `k8s/web` | NodePool, 웹 워크로드, 내부 ALB를 만드는 Ingress |
| `k8s/pipeline` | CronJob `refresh`와 서비스 계정 |

## 환경 설정

값은 커밋하지 않습니다. `.env.example`에 같은 이름이 값 없이 있습니다.

| 변수 | 설명 | 기본값 |
|---|---|---|
| `REINVENT_CONFIG_DIR` | YouTube 키 파일과 `catalog.json`이 있는 폴더 | `~/.config/my-reinvent` |
| `YOUTUBE_API_KEY` | YouTube Data API 키. 키 파일 대신 씁니다 | 없음 |
| `CATALOG_API_PROFILE_ID` | 카탈로그 접근 값 첫째. 다음 값과 함께 `catalog.json` 대신 씁니다 | 없음 |
| `CATALOG_WIDGET_ID` | 카탈로그 접근 값 둘째 | 없음 |
| `AWS_REGION` | Bedrock 호출과 웹 앱 AWS 클라이언트의 리전 | `ap-northeast-2` |
| `CONTENT_BUCKET` | 콘텐츠 버킷. `reinvent refresh`가 여기에 올리고 대화 창이 여기서 공개 파일을 읽습니다 | 없음 |
| `REFRESH_MAX_TITLES` | 갱신 한 번에 쓰는 What's New 제목 수 | `300` |
| `REFRESH_MAX_INSIGHTS` | 갱신 한 번에 쓰는 What's New 정리 수 | `150` |
| `REFRESH_MAX_ABSTRACTS` | 갱신 한 번에 쓰는 세션 요약 수 | `400` |
| `REFRESH_YEAR` | 갱신 이미지가 다루는 연도 | `2026` |
| `PIPELINE_SECRET` | 갱신 이미지가 접근 값을 읽는 비밀의 이름 | 없음(이미지에서 필수) |
| `DATA_DIR` | `scripts/pull-data.sh`와 `scripts/publish-data.sh`가 쓰는 로컬 폴더 | 저장소의 `data/` |
| `CHAT_TABLE` | 한도, 비용, 캐시한 답을 두는 DynamoDB 테이블. 없으면 프로세스 안에 둡니다 | 없음 |
| `CHAT_CONTENT_DIR` | 버킷을 지정하지 않았을 때 대화 창이 읽는 로컬 폴더 | 없음 |
| `CHAT_HASH_SECRET` | 방문자 해시의 키 | 빈 값 |
| `CHAT_MODEL` | 대화 창의 모델. Haiku 5.5 모델 ID만 받습니다 | `global.anthropic.claude-haiku-5-5` |
| `CHAT_IP_LIMIT` | 한 주소가 한 구간에 보낼 수 있는 요청 수 | `20` |
| `CHAT_IP_WINDOW_SEC` | 그 구간의 길이(초) | `600` |
| `CHAT_DAILY_BUDGET_USD` | 대화 창의 하루 비용 한도(미국 달러) | `10` |
| `CHAT_CACHE_TTL_SEC` | 캐시한 답을 두는 시간(초) | `86400` |
| `PORT` | `scripts/preview-web.sh`의 포트 | `3210` |
| `SKIP_BUILD` | `1`이면 미리 보기가 지난 빌드를 다시 씁니다 | `0` |
| `SITE_DOMAIN` | `scripts/verify-site.sh`가 확인하는 도메인 | `edge` 스택의 출력 |
| `CLUSTER_NAME` | `k8s/`의 설치 스크립트가 kubectl 컨텍스트로 받아들이는 클러스터 | `ow-on-gpu` |
| `KUBECONFIG` | 설치 스크립트의 kubeconfig 파일 | 저장소의 `.kubeconfig` |
| `ALLOW_STALE` | `1`이면 `scripts/publish-data.sh`가 버킷보다 오래된 폴더도 올립니다 | 설정 안 함 |
| `ALLOW_SHRINK` | `1`이면 줄어든 What's New도 올립니다 | 설정 안 함 |
| `ALLOW_ENGLISH_ONLY` | `1`이면 한국어 글 없이도 올립니다 | 설정 안 함 |
| `FORCE` | `1`이면 `k8s/pipeline/install.sh run-now`가 예약 실행 가까이에서도 시작합니다 | 설정 안 함 |

## 프로젝트 구조

```text
my-reinvent/
  src/reinvent/            # reinvent 명령의 Python 패키지
    collectors/            # YouTube 메타데이터, 세션 카탈로그, What's New, 썸네일
    normalize/             # 원본을 세션 모델과 공개 JSON으로 바꾼다
    generate/              # Sonnet 5.6 글: 초록 요약, 세션 정리, What's New 제목과 정리
    captions.py            # PC에서 받은 자막 묶음 가져오기
    refresh.py             # 갱신 한 번의 단계와 상태 파일
    mirror.py              # 로컬 폴더와 버킷 사이의 동기화
    cli.py                 # 명령줄
  web/                     # Next.js 앱(App Router)
    app/                   # /[lang]/[year] 아래의 화면, /api/chat, /healthz
    components/            # 화면: home, sessions, detail, agenda, map, whatsnew, chat
    lib/                   # 검색, 필터, 추천, 일정, 동선, 대화 서비스
    public/                # 서비스 워커, 오프라인 화면, 아이콘
  infra/terraform/         # 스택 네 개: base, edge, chat, pipeline
  k8s/web/                 # NodePool, 웹 워크로드, 내부 ALB Ingress
  k8s/pipeline/            # 갱신 작업의 CronJob
  scripts/                 # 빌드, 올리기, 받기, 미리 보기, 확인, 준비, 훅
  tools/pc-captions/       # PC용 자막 수집 도구
  tools/fonts/             # 고정폭 글꼴의 서브셋 빌더
  tests/                   # pytest 테스트와 하니스 테스트
  docs/                    # 아키텍처, 참조 문서, 운영 절차, 설계와 계획
  data/                    # 버킷 구조를 본뜬 로컬 폴더. git이 추적하지 않는다
```

| 경로 | 내용 |
|---|---|
| `data/raw/` | 받은 원본. 공개하지 않습니다 |
| `data/work/` | 생성 중간 산출물. 공개하지 않습니다 |
| `data/public/` | 사이트가 읽는 JSON 파일 |
| `data/inbox/` | PC에서 받은 자막 묶음 |

## 테스트

```bash
# Python: 수집기, 정규화, 생성, 갱신, 스크립트
uv run pytest -q

# 웹: 로직과 컴포넌트(vitest), 그다음 타입
cd web && npm test
cd web && npm run typecheck

# 하니스 테스트: Claude Code 훅과 설정, 비밀 값 검사, 문서 구조
bash tests/run-all.sh
```

## API 문서

사이트의 서버 경로는 두 개입니다. 화면에 필요한 나머지는 모두 `/data/` 아래의 정적 JSON 파일이고 콘텐츠 버킷에서 제공합니다.

| 경로 | 용도 |
|---|---|
| `POST /api/chat` | 대화 요청. 답은 이벤트 스트림(`text/event-stream`)으로 돌아옵니다 |
| `GET /healthz` | 웹 Pod의 상태 확인 |

요청과 응답 형식, 오류 코드, 데이터 파일은 [API 참조 문서](docs/api-reference.md)에 있습니다.

## 기여 방법

1. 저장소를 Fork합니다
2. 브랜치를 만듭니다 (`git checkout -b feat/session-filter`)
3. 변경 사항을 커밋합니다 (`git commit -m 'feat: filter sessions by venue'`)
4. 브랜치에 Push합니다 (`git push origin feat/session-filter`)
5. Pull Request를 엽니다

- 커밋 메시지는 영어 Conventional Commits로 씁니다(`feat:`, `fix:`, `docs:`, `test:`, `chore:`).
- `bash scripts/install-hooks.sh`를 한 번 실행합니다. 훅 하나는 커밋 메시지에서 Co-Authored-By 줄을 지우고, 다른 하나는 스테이징한 내용에 비밀 값과 식별자 검사(`scripts/secret-scan.sh`)를 실행합니다.
- 계정 ID, ARN, 배포 주소, 버킷 이름, 키는 커밋하지 않습니다.
- 코드와 주석은 영어로 씁니다. 세션 제목은 번역하지 않습니다.

## 라이선스

이 저장소에는 아직 LICENSE 파일이 없습니다. 라이선스를 정하지 않았습니다.

`web/app/fonts/`의 고정폭 글꼴 두 개는 D2Coding(SIL Open Font License 1.1)의 서브셋이고 `tools/fonts/subset_d2coding.py`로 만들었습니다. D2Coding이 예약된 글꼴 이름이라 다른 패밀리 이름을 쓰며, 라이선스는 `web/app/fonts/OFL-D2Coding.txt`에 있습니다. 본문 글꼴 Pretendard는 npm 패키지 `pretendard`에서 가져옵니다.

## 연락처

- 관리자: [WooHyung Choi (whchoi98)](https://github.com/whchoi98)
- 이슈: [github.com/whchoi98/my-reinvent/issues](https://github.com/whchoi98/my-reinvent/issues)
