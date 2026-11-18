# my-reinvent

AWS re:Invent 2025와 2026의 세션, 영상, What's New를 한곳에서 찾고 읽는 사이트를 만드는 저장소다. 설계는 `docs/superpowers/specs/2026-11-18-my-reinvent-design.md`에 있다.

## 구성

| 경로 | 내용 |
|---|---|
| `src/reinvent/collectors/` | YouTube 메타데이터, 세션 카탈로그, What's New 수집기 |
| `src/reinvent/captions.py` | PC에서 받은 자막 묶음 가져오기 |
| `src/reinvent/normalize/` | 원본을 세션 모델로 바꾸고 공개 JSON을 쓴다 |
| `tools/pc-captions/` | PC에서 자막을 받는 스크립트와 안내문 |
| `docs/runbooks/` | 운영 절차 |
| `data/` | 버킷 구조를 본뜬 로컬 폴더. git이 추적하지 않는다 |
| `web/` | Next.js 앱 |
| `infra/terraform/` | AWS 자원 (`base`, `edge`) |
| `k8s/web/` | 클러스터에 올리는 매니페스트 |

## 준비

- Python 3.12와 `uv`
- `~/.config/my-reinvent/youtube_api_key`: YouTube Data API 키
- `~/.config/my-reinvent/catalog.json`: 카탈로그 접근 값. 없거나 바뀌었으면 `docs/runbooks/catalog-access-values.md`를 따른다.

키와 접근 값은 저장소에 넣지 않는다.

```bash
uv sync
uv run pytest -q
```

## 명령

```bash
uv run reinvent collect-youtube --year 2025     # 영상 목록과 설명문
uv run reinvent collect-catalog --year 2026     # 세션 카탈로그. 하루 한 번만 받고, 같은 날 다시 실행하면 건너뛴다
uv run reinvent collect-whatsnew --year 2026    # 11월 1일부터 행사 종료일까지의 What's New
uv run reinvent import-captions --year 2025 data/inbox/captions-2025.zip
uv run reinvent build --year 2026               # 목록 JSON과 세션 상세 JSON
uv run reinvent build-whatsnew --year 2026      # What's New JSON
```

## 데이터 위치

| 경로 | 내용 |
|---|---|
| `data/raw/` | 받은 원본. 공개하지 않는다 |
| `data/work/` | 생성 중간 산출물. 공개하지 않는다 |
| `data/public/` | 사이트가 읽는 JSON |
| `data/inbox/` | PC에서 받은 자막 묶음을 올리는 곳 |

## 배포

사이트는 CloudFront, 내부 ALB, EKS의 `reinvent` 네임스페이스, S3 버킷으로 이루어진다. 순서와 명령은 `docs/runbooks/deploy.md`에 있다. 배포 주소와 계정 값은 저장소에 적지 않는다.

## 자막

이 서버에서는 YouTube가 자막 요청을 막는다. `tools/pc-captions/README.md`의 순서대로 PC에서 받아 `data/inbox/`에 올린 뒤 `import-captions`를 실행한다.
