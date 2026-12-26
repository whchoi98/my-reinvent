# Changelog

<a href="#english"><img src="https://img.shields.io/badge/lang-English-blue.svg" alt="English"></a>
<a href="#korean"><img src="https://img.shields.io/badge/lang-한국어-red.svg" alt="한국어"></a>

---

<a id="english"></a>

# English

All notable changes to this project will be documented in this file.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Add the `reinvent` command with collectors for the re:Invent videos (YouTube Data API), the session catalog and the What's New posts of the event period
- Add normalization of catalog sessions and videos into one session model that groups repeats under one code, with a session index, one detail file per session and Korean display names for the catalog vocabulary
- Add the PC caption collection kit in `tools/pc-captions/` and the import of caption bundles, because the server cannot fetch captions from YouTube
- Add Korean one-liners and summaries written by Sonnet 5.5 from the 2026 abstracts, and Korean titles and summaries for What's New
- Add `generate-sessions`: captions become timed paragraphs, the facts and tags of a session are extracted from its transcript, and a summary and a write-up are written, verified against the transcript and style-checked
- Add `generate-insights`: a Korean and an English write-up for every What's New announcement
- Add `collect-thumbnails`, which stores the video thumbnails the site shows
- Add the Terraform stacks `base` (image repository, content bucket, security group of the internal ALB) and `edge` (CloudFront, VPC origin, web ACL, bucket policy), the manifests of the web workload with its node pool and internal ALB ingress, and the build, publish and verify scripts with a deploy runbook
- Add the site: a home screen with the week ruler, picks, topics and news, a session list with search, filters, sorting and a table view, and a session page with the video, summary tabs, chapters and related items
- Add personal picks from a visitor's position, role, industry, topics and interests, and an agenda of pinned and recommended sessions with calendar export
- Add the What's New screen with search, categories and grouping, a period filter that loads month by month, and one page per announcement that shows the stored write-up with the original link at the end
- Add Korean and English versions of every screen and a light and dark theme switch
- Add security response headers, request logs and a local preview that serves the data mirror behind the paths and headers of the deployed site
- Add installation as a web app and offline use: manifest, icons, a service worker and an offline page
- Add the AI Chatbot window: answers by Haiku 5.5 with tools for sessions, What's New and the AWS Knowledge MCP server, a limit per address, a daily budget, cached answers and a floating window that can be moved, resized and enlarged
- Add the Terraform stack `chat` with the table for limits, spend and cached answers and the role of the web pods
- Add `reinvent refresh`, which runs the What's New, catalog and video steps independently and writes a status file, and a CronJob that runs it four times a day with its own image, role and secret (stack `pipeline`, `k8s/pipeline`)
- Add the time of the last refresh to the footer
- Add `pending-captions` and a schedule for the PC kit, so that 2026 captions are collected from the site's pending list and uploaded with `scripts/push-captions.sh`
- Add a schematic map of the venues with travel times between them, the route of an agenda day on that map, and answers to travel questions in the chat window
- Add `scripts/pull-data.sh --cluster`, which brings only the files the refresh job writes before a publish

### Changed

- Move every generation job from Sonnet 5.5 to Sonnet 5.6, in the code and in the role of the refresh job; texts already written are kept
- Publish What's New as an index, month files and one file per announcement instead of one file per year
- Collect What's New for all of 2025 and for October to December 2026 instead of November 1 to the end of the event
- Link announcements in the list and in chat answers to the site's own page instead of the original post
- Give the page of one announcement the wide layout of the session page, with a side column for its facts and the latest announcements
- Label the chat launcher "AI Chatbot" and make it stand out on dark and light areas
- Raise the limit of the chat window on the deployed site to 60 requests per address in ten minutes
- Use the Korean word for an AWS Region in the Korean write-ups of What's New
- Collect the catalog again within a day on request (`collect-catalog --refresh`) and report a missing playlist as "not there yet" instead of a failure

### Fixed

- Publish session titles in the original language only
- Show newly published data to a returning visitor without a reload: the service worker names a data file whose stored copy is out of date, and an open page reads it again, also when it comes back to the front after five minutes or when a deploy replaces the worker
- Reject malformed caption files instead of aborting the import, and choose the hand-made caption track by its structure
- Collect What's New posts that carry no year tag, and walk the list twice so that posts published in the same minute are not skipped
- Publish an announcement whose feed id has capital letters under the lower-case id
- Accept a write-up of an announcement that names HTTP, lists many Regions or writes spelled-out numbers in digits
- Publish only the speakers the source names, remove only the sentences the verifier still calls unsupported, and reject a session write-up that lacks its closing section
- Keep pages and framework payloads apart in the service worker, bound its caches and prefer a stored page to a server error
- Count the tokens of an interrupted chat turn, never cache a degraded answer and key cached answers by day
- Refuse a publish from an incomplete or stale data mirror, an empty publish and a publish that shrinks What's New
- Pull a file from the bucket when it changed but kept its size
- Keep a refresh going past one failed item, keep generated records when a step fails, and keep a manual run away from a scheduled one
- Keep the venue map a sensible size on every width and correct the narrow-screen layout of the session page
- Hide What's New categories that have nothing in the chosen period and show a refresh time only for a full timestamp

### Security

- Keep the YouTube key out of request addresses
- Key the visitor hash of the chat window with a secret and close gaps in the validation of chat requests
- Render only time links from generated write-ups and check an announcement id before it goes into an address
- Keep account identifiers and the bucket name out of the public status file and the logs of the refresh job
- Narrow the write access of the refresh job to the 2026 paths of the content bucket
- Read the content security policy of the site from one file that the distribution and the local preview share

[Unreleased]: https://github.com/whchoi98/my-reinvent/commits/main

---

<a id="korean"></a>

# 한국어

이 프로젝트의 모든 주요 변경 사항은 이 파일에 기록됩니다.
이 문서는 [Keep a Changelog](https://keepachangelog.com/en/1.1.0/)를 기반으로 하며,
[Semantic Versioning](https://semver.org/spec/v2.0.0.html)을 따릅니다.

## [Unreleased]

### Added

- re:Invent 영상(YouTube Data API), 세션 카탈로그, 행사 기간의 What's New 공지를 받는 수집기와 `reinvent` 명령 추가
- 카탈로그 세션과 영상을 하나의 세션 모델로 정규화하고 반복 세션을 한 코드로 묶는 기능, 세션 목록, 세션별 상세 파일, 카탈로그 용어의 한국어 표시 이름 추가
- 서버에서는 YouTube 자막을 받을 수 없어 `tools/pc-captions/`의 PC용 자막 수집 도구와 자막 묶음 가져오기 추가
- Sonnet 5.5가 2026년 초록으로 쓰는 한국어 한 줄 소개와 요약, What's New의 한국어 제목과 요약 추가
- 자막을 시간이 붙은 문단으로 바꾸고, 대본에서 세션의 사실과 태그를 뽑고, 요약과 정리를 써서 대본과 대조하고 문체를 검사하는 `generate-sessions` 추가
- What's New 공지마다 한국어와 영어 정리를 쓰는 `generate-insights` 추가
- 사이트가 보여 주는 영상 썸네일을 저장하는 `collect-thumbnails` 추가
- Terraform 스택 `base`(이미지 저장소, 콘텐츠 버킷, 내부 ALB의 보안 그룹)와 `edge`(CloudFront, VPC origin, 웹 ACL, 버킷 정책), NodePool과 내부 ALB Ingress를 포함한 웹 워크로드 매니페스트, 빌드와 올리기와 확인 스크립트, 배포 절차 문서 추가
- 주간 눈금과 추천, 주제, 소식이 있는 홈 화면, 검색과 필터와 정렬과 표 보기가 있는 세션 목록, 영상과 요약 탭과 챕터와 관련 항목이 있는 세션 화면으로 이루어진 사이트 추가
- 방문자의 직책, 직군, 산업, 주제, 관심사에 따른 맞춤 추천과, 저장한 세션과 추천 세션으로 만드는 일정 및 캘린더 내보내기 추가
- 검색, 카테고리, 묶어 보기가 있는 What's New 화면, 월 단위로 불러오는 기간 필터, 저장된 정리와 끝의 원문 링크를 보여 주는 공지별 화면 추가
- 모든 화면의 한국어와 영어 판, 라이트와 다크 테마 전환 추가
- 보안 응답 헤더, 요청 로그, 배포한 사이트와 같은 경로와 헤더로 로컬 데이터를 제공하는 미리 보기 추가
- 매니페스트, 아이콘, 서비스 워커, 오프라인 화면으로 웹 앱 설치와 오프라인 사용 추가
- 세션, What's New, AWS Knowledge MCP 서버 도구를 쓰는 Haiku 5.5의 답, 주소별 한도, 하루 예산, 답 캐시를 갖추고 옮기고 크기를 바꾸고 넓힐 수 있는 AI Chatbot 창 추가
- 한도, 비용, 캐시한 답을 두는 테이블과 웹 Pod의 역할을 만드는 Terraform 스택 `chat` 추가
- What's New, 카탈로그, 영상 단계를 서로 독립해서 실행하고 상태 파일을 쓰는 `reinvent refresh`와, 전용 이미지와 역할과 비밀로 하루 네 번 실행하는 CronJob(스택 `pipeline`, `k8s/pipeline`) 추가
- 바닥글에 마지막 갱신 시각 추가
- 2026년 자막을 사이트의 대기 목록에서 받아 `scripts/push-captions.sh`로 올릴 수 있도록 `pending-captions`와 PC 도구의 예약 실행 추가
- 행사장과 행사장 사이 이동 시간을 보여 주는 약도, 그 지도에 그리는 일정 하루의 동선, 대화 창의 이동 질문 답변 추가
- 올리기 전에 갱신 작업이 쓰는 파일만 받는 `scripts/pull-data.sh --cluster` 추가

### Changed

- 모든 글 생성을 Sonnet 5.5에서 Sonnet 5.6으로 바꾸고 갱신 작업의 역할도 같이 변경. 이미 만든 글은 유지
- What's New를 연도별 파일 하나 대신 목록, 월별 파일, 공지별 파일로 공개하도록 변경
- What's New 수집 기간을 11월 1일부터 행사 종료일까지에서 2025년 전체와 2026년 10월부터 12월까지로 변경
- 목록과 대화 답변의 공지 링크를 원문 대신 사이트 안의 화면으로 변경
- 공지 화면을 세션 화면과 같은 넓은 배치로 바꾸고 공지 정보와 최근 공지를 옆 칸에 표시
- 대화 창 버튼에 "AI Chatbot" 문구를 넣고 어두운 영역과 밝은 영역에서 잘 보이도록 변경
- 배포한 사이트의 대화 창 한도를 주소마다 10분에 60회로 상향
- What's New 한국어 정리에서 AWS Region을 리전으로 표기하도록 변경
- 요청하면 같은 날에도 카탈로그를 다시 받고(`collect-catalog --refresh`), 재생목록이 아직 없는 경우를 실패가 아닌 "아직 없음"으로 알리도록 변경

### Fixed

- 세션 제목을 원문으로만 공개하도록 수정
- 다시 방문한 사람에게 새로 게시된 자료가 새로 고침 없이 보이도록 수정: 서비스 워커가 저장본이 오래된 데이터 파일을 알리고 열려 있는 페이지가 그 파일을 다시 읽으며, 5분 넘게 뒤에 있다가 앞으로 돌아올 때와 배포로 워커가 바뀔 때도 다시 읽음
- 형식이 잘못된 자막 파일이 가져오기를 중단시키지 않도록 거부하고, 사람이 만든 자막 트랙을 구조로 고르도록 수정
- 연도 태그가 없는 What's New 공지를 수집하고, 같은 분에 올라온 공지가 빠지지 않도록 목록을 두 번 훑도록 수정
- 대문자가 섞인 피드 ID의 공지를 소문자 ID로 공개하도록 수정
- HTTP를 언급하거나, 리전을 많이 나열하거나, 영어로 쓴 숫자를 숫자로 옮긴 공지 정리가 거부되던 문제 수정
- 원본에 이름이 있는 발표자만 공개하고, 검증기가 근거 없다고 판단한 문장만 지우고, 마무리 부분이 없는 세션 정리를 거부하도록 수정
- 서비스 워커가 화면과 프레임워크 응답을 따로 저장하고, 캐시 크기를 제한하고, 서버 오류보다 저장된 화면을 먼저 쓰도록 수정
- 중단된 대화의 토큰을 세고, 품질이 낮아진 답을 캐시하지 않고, 캐시한 답을 날짜별로 구분하도록 수정
- 불완전하거나 오래된 로컬 데이터, 빈 데이터, What's New가 줄어드는 데이터를 올리지 않도록 수정
- 내용이 바뀌었지만 크기가 같은 파일을 버킷에서 받지 못하던 문제 수정
- 항목 하나가 실패해도 갱신을 계속하고, 단계가 실패해도 생성한 기록을 남기고, 수동 실행이 예약 실행과 겹치지 않도록 수정
- 행사장 지도가 모든 폭에서 알맞은 크기를 유지하도록 하고 세션 화면의 좁은 화면 배치 수정
- 고른 기간에 공지가 없는 What's New 카테고리를 숨기고, 완전한 시각일 때만 갱신 시각을 표시하도록 수정

### Security

- YouTube 키가 요청 주소에 남지 않도록 수정
- 대화 창의 방문자 해시에 비밀 키를 쓰고 대화 요청 검증의 빈틈 보완
- 생성한 정리에서 시간 링크만 그리고, 공지 ID를 주소에 넣기 전에 검사하도록 수정
- 공개 상태 파일과 갱신 작업의 로그에 계정 식별자와 버킷 이름이 남지 않도록 수정
- 갱신 작업의 쓰기 권한을 콘텐츠 버킷의 2026년 경로로 축소
- 사이트의 콘텐츠 보안 정책을 배포와 로컬 미리 보기가 함께 쓰는 파일 하나에서 읽도록 변경

[Unreleased]: https://github.com/whchoi98/my-reinvent/commits/main
