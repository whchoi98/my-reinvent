# my-reinvent 2단계 구현 계획: 인프라와 빈 화면 배포

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 사이트의 공개 주소를 만든다. CloudFront 뒤에 내부 ALB와 EKS의 웹 Pod, 그리고 콘텐츠 버킷을 두고, 1단계가 만든 JSON을 그 주소로 내보낸다.

**Architecture:** Terraform을 두 묶음으로 나눈다. `base`는 워크로드보다 먼저 있어야 하는 자원(ECR, 버킷, ALB 보안 그룹)이고, `edge`는 Ingress가 ALB를 만든 뒤에 적용하는 공개 경로(CloudFront VPC origin, WAF, 버킷 정책)다. 웹은 Next.js standalone 서버를 arm64 이미지로 만들어 전용 Karpenter NodePool에 올린다. 화면은 주소와 데이터 경로를 증명하는 빈 화면이고, 실제 화면은 3단계에서 만든다.

**Tech Stack:** Terraform 1.14 (AWS provider 6.73 이상 6.x), Next.js 16.4.6, React 19.3.0, TypeScript 5, vitest 5, Node 24, Docker, kubectl, Karpenter 1.15, AWS Load Balancer Controller

**Spec:** `docs/superpowers/specs/2026-11-18-my-reinvent-design.md` (10절 인프라, 13절의 2단계)

## Global Constraints

- **실제 AWS 자원과 클러스터 변경은 Task 7에서만 한다.** Task 7은 사용자가 "배포 승인"이라고 답한 뒤에만 시작한다. Task 1~6은 `terraform validate`, 드라이런, 로컬 컨테이너까지만 한다. `terraform apply`, `kubectl apply`, `docker push`, `aws s3 sync`를 Task 1~6에서 실행하지 않는다.
- 클러스터 `ow-on-gpu`는 다른 실습과 함께 쓴다. `reinvent` 네임스페이스와 `reinvent` NodePool, `reinvent` EC2NodeClass 밖의 자원을 만들거나 바꾸거나 지우지 않는다. `/home/ec2-user/my-project/ow-on-gpu`의 파일과 Terraform 상태를 건드리지 않는다.
- 환경 식별자(계정 ID, ARN, CloudFront 주소, 이미지 주소, 버킷 이름)를 저장소, 커밋 메시지, 문서, 보고서에 적지 않는다. `terraform.tfstate`, `.kubeconfig`, `k8s/web/.image`는 git이 추적하지 않는다. 커밋 전에 `git status --short`로 확인한다.
- YouTube 키와 카탈로그 접근 값을 출력하거나 `~/.config/my-reinvent/`의 파일을 열지 않는다.
- 이미지는 arm64로 만든다. 이 서버가 arm64이므로 플랫폼 옵션 없이 빌드한다.
- 패키지 버전은 이 계획에 적힌 값을 쓴다: `next` 16.4.6, `react`와 `react-dom` 19.3.0, `typescript` ^5, `@types/node` ^24, `vitest` ^5.1.0. 다른 패키지를 더하지 않는다.
- Python 쪽 의존성은 그대로다(`httpx`, `pytest`).
- 코드와 주석, 커밋 메시지는 영어로 쓴다. 사용자용 문서는 한국어로 쓴다.
- 커밋 메시지는 `feat:`, `fix:`, `test:`, `docs:`, `chore:` 접두어의 한 줄 제목이고, 마지막 줄에 `Claude-Session: <session-url>`를 붙인다. 푸시하지 않는다.
- 코드가 있는 과업은 테스트를 먼저 쓰고 실패를 확인한 뒤 구현한다.

## 현재 상태

- `main`에 1단계가 병합돼 있다(테스트 154개 통과). `data/public/`에 두 해의 목록과 세션 상세, What's New JSON이 있다.
- 같은 클러스터의 `ow-on-gpu` 프로젝트가 같은 구성(CloudFront VPC origin, 내부 ALB, Pod가 arm64 NodePool)을 이미 쓰고 있고, 이 계획은 그 방식을 따른다.
- VPC `eks-vpc`의 사설 서브넷 4개에 `kubernetes.io/role/internal-elb` 태그가 있고, IngressClass는 `alb` 하나다. CloudFront가 만든 보안 그룹 `CloudFront-VPCOrigins-Service-SG`가 이미 이 VPC에 있다.
- 이 계획의 파일은 2026-11-18에 임시 폴더에서 검증했다: 웹 앱은 빌드와 컨테이너 실행(읽기 전용 파일 시스템, uid 1000), Terraform 두 묶음은 `validate`와 `fmt`, 매니페스트는 드라이런(Karpenter 자원은 서버 드라이런), Python 변경은 전체 테스트(157개).

## 파일 구조

| 파일 | 책임 |
|---|---|
| `src/reinvent/store.py`, `src/reinvent/normalize/publish.py` | 사라진 세션의 상세 파일 정리(수정) |
| `web/` | Next.js 앱. `lib/site.ts`(언어, 연도, 데이터 경로, 문구), `app/[lang]/`(화면), `app/healthz/route.ts`(상태 확인), `Dockerfile` |
| `infra/terraform/base/` | ECR, 콘텐츠 버킷, ALB 보안 그룹 |
| `infra/terraform/edge/` | CloudFront, VPC origin, WAF, 버킷 정책 |
| `k8s/web/` | NodePool과 EC2NodeClass, 웹 워크로드, Ingress, `install.sh` |
| `scripts/build-web.sh`, `scripts/publish-data.sh`, `scripts/verify-site.sh` | 이미지 빌드와 푸시, 데이터 올리기, 배포 확인 |
| `docs/runbooks/deploy.md` | 배포 절차 |

---

### Task 1: 사라진 세션의 상세 파일 정리

**Files:**
- Modify: `src/reinvent/store.py`, `src/reinvent/normalize/publish.py`
- Test: `tests/test_store.py`, `tests/test_publish.py`

**Interfaces:**
- Consumes: `reinvent.errors.ReinventError`, `LocalStore.list`, `LocalStore.path`
- Produces: `LocalStore.delete(key: str) -> None`. `publish_sessions`는 목록에 없는 `public/data/<연도>/sessions/*.json`을 지우고, 세션이 0개면 `ReinventError`를 낸다.

배경: `scripts/publish-data.sh`가 `data/public/`을 `--delete`로 버킷에 맞춘다. 카탈로그에서 사라진 세션의 상세 파일이 로컬에 남아 있으면 계속 공개되므로 `build`가 지워야 한다. 세션이 0개인 목록으로 실행되면 그 해의 파일을 전부 지우게 되므로 거절한다.

- [ ] **Step 1: 실패하는 테스트를 쓴다**

아래 diff대로 두 테스트 파일에 더한다.

```diff
diff --git a/tests/test_publish.py b/tests/test_publish.py
index 980d12e..0967825 100644
--- a/tests/test_publish.py
+++ b/tests/test_publish.py
@@ -1,5 +1,8 @@
 from datetime import datetime, timezone
 
+import pytest
+
+from reinvent.errors import ReinventError
 from reinvent.normalize.model import Normalized, Session, SessionTime, Speaker, Video
 from reinvent.normalize.publish import build_facets, index_entry, pick, publish_sessions, session_detail
 from reinvent.store import LocalStore
@@ -167,3 +170,20 @@ def test_publish_writes_both_indexes_and_one_file_per_session(tmp_path):
         "public/data/2025/sessions/2025-CMP307.json",
         "public/data/2025/sessions/2025-yt-vidNOCAP000.json",
     ]
+
+
+def test_publish_removes_detail_files_of_sessions_that_are_gone(tmp_path):
+    store = LocalStore(tmp_path)
+    store.write_json("public/data/2025/sessions/2025-OLD999.json", {"key": "2025-OLD999"})
+    store.write_json("public/data/2026/sessions/2026-KEEP01.json", {"key": "2026-KEEP01"})
+    publish_sessions(store, Normalized(2025, [video_session()], {}), now=NOW)
+    assert store.list("public/data/2025/sessions") == ["public/data/2025/sessions/2025-CMP307.json"]
+    assert store.exists("public/data/2026/sessions/2026-KEEP01.json")
+
+
+def test_publish_refuses_an_empty_session_list(tmp_path):
+    store = LocalStore(tmp_path)
+    store.write_json("public/data/2025/sessions/2025-OLD999.json", {"key": "2025-OLD999"})
+    with pytest.raises(ReinventError, match="no sessions to publish for 2025"):
+        publish_sessions(store, Normalized(2025, [], {}), now=NOW)
+    assert store.exists("public/data/2025/sessions/2025-OLD999.json")
diff --git a/tests/test_store.py b/tests/test_store.py
index 6b22c7b..3c42fb5 100644
--- a/tests/test_store.py
+++ b/tests/test_store.py
@@ -36,3 +36,11 @@ def test_exists_and_overwrite_leave_no_temporary_files(tmp_path):
 def test_rejects_keys_that_escape_the_root(tmp_path, key):
     with pytest.raises(ValueError):
         LocalStore(tmp_path).path(key)
+
+
+def test_delete_removes_a_file_and_ignores_a_missing_one(tmp_path):
+    store = LocalStore(tmp_path)
+    store.write_json("a/b.json", [1])
+    store.delete("a/b.json")
+    assert not store.exists("a/b.json")
+    store.delete("a/b.json")
```

- [ ] **Step 2: 테스트가 실패하는지 확인한다**

Run: `uv run pytest tests/test_store.py tests/test_publish.py -q`
Expected: FAIL. 새 테스트 3개가 실패한다(`LocalStore`에 `delete`가 없고, 남은 파일이 지워지지 않고, 빈 목록에 오류가 나지 않는다).

- [ ] **Step 3: 구현한다**

아래 diff대로 바꾼다.

```diff
diff --git a/src/reinvent/normalize/publish.py b/src/reinvent/normalize/publish.py
index 8db42af..3e48daa 100644
--- a/src/reinvent/normalize/publish.py
+++ b/src/reinvent/normalize/publish.py
@@ -3,6 +3,7 @@ from __future__ import annotations
 from dataclasses import asdict
 from datetime import datetime, timezone
 
+from reinvent.errors import ReinventError
 from reinvent.normalize.labels import LEVEL_LABELS, day_label, label
 from reinvent.normalize.model import Normalized, Session, SessionTime
 from reinvent.store import LocalStore
@@ -119,8 +120,14 @@ def session_detail(session: Session, has_transcript: bool) -> dict:
 
 
 def publish_sessions(store: LocalStore, normalized: Normalized, *, now: datetime | None = None) -> None:
-    """Write the two index files and one detail file per session under public/data/<year>/."""
+    """Write the two index files and one detail file per session under public/data/<year>/.
+
+    Detail files of sessions that are no longer in the list are removed, so the folder can be
+    synced to the bucket as it is. An empty list is refused: it would wipe the published year.
+    """
     year = normalized.year
+    if not normalized.sessions:
+        raise ReinventError(f"no sessions to publish for {year}")
     generated_at = (now or datetime.now(timezone.utc)).isoformat(timespec="seconds")
     caption_index = f"raw/youtube/{year}/captions/_index.json"
     captioned = set(store.read_json(caption_index)) if store.exists(caption_index) else set()
@@ -133,6 +140,14 @@ def publish_sessions(store: LocalStore, normalized: Normalized, *, now: datetime
             "facets": build_facets(normalized, lang),
             "sessions": [index_entry(session, lang) for session in normalized.sessions],
         })
+
+    prefix = f"public/data/{year}/sessions"
+    current: set[str] = set()
     for session in normalized.sessions:
         has_transcript = session.video is not None and session.video.id in captioned
-        store.write_json(f"public/data/{year}/sessions/{session.key}.json", session_detail(session, has_transcript))
+        key = f"{prefix}/{session.key}.json"
+        store.write_json(key, session_detail(session, has_transcript))
+        current.add(key)
+    for key in store.list(prefix):
+        if key not in current:
+            store.delete(key)
diff --git a/src/reinvent/store.py b/src/reinvent/store.py
index 54f96b0..ad50134 100644
--- a/src/reinvent/store.py
+++ b/src/reinvent/store.py
@@ -48,6 +48,10 @@ class LocalStore:
         text = json.dumps(obj, ensure_ascii=False, separators=(",", ":"))
         self.write_bytes(key, text.encode("utf-8"))
 
+    def delete(self, key: str) -> None:
+        """Remove a file. A key that does not exist is not an error."""
+        self.path(key).unlink(missing_ok=True)
+
     def list(self, prefix: str) -> list[str]:
         base = self.path(prefix)
         if not base.is_dir():
```

- [ ] **Step 4: 테스트가 통과하는지 확인한다**

Run: `uv run pytest -q`
Expected: PASS. 전체 `157 passed`.

- [ ] **Step 5: 커밋한다**

```bash
git add src/reinvent/store.py src/reinvent/normalize/publish.py tests/test_store.py tests/test_publish.py
git status --short
git commit -m "feat: remove detail files of sessions that are gone and refuse an empty publish" \
  -m "Claude-Session: <session-url>"
```

---

### Task 2: 웹 뼈대 앱

**Files:**
- Create: `web/package.json`, `web/tsconfig.json`, `web/next.config.ts`, `web/lib/site.ts`, `web/lib/site.test.ts`, `web/app/[lang]/layout.tsx`, `web/app/[lang]/page.tsx`, `web/app/[lang]/session-count.tsx`, `web/app/healthz/route.ts`, `web/public/robots.txt`, `web/Dockerfile`, `web/.dockerignore`, `web/package-lock.json`(설치로 생김)
- Modify: `.gitignore`

**Interfaces:**
- Consumes: 1단계가 만든 `/data/<연도>/index.<언어>.json` (형태: `{"sessions": [...]}`)
- Produces:
  - `web/lib/site.ts`: `LANGS`, `Lang`, `YEARS`, `Year`, `isLang(value: string): value is Lang`, `indexUrl(year: Year, lang: Lang): string`, `TEXT`
  - 경로: `/`는 `/ko`로 307, `/ko`와 `/en`은 화면, 다른 언어는 404, `/healthz`는 본문 `ok`
  - 컨테이너: 포트 3000, 사용자 `node`(uid 1000), 시작 명령 `node server.js`

배경: Next.js 16에서는 동적 경로의 `params`가 Promise다. `app/[lang]/layout.tsx`가 루트 레이아웃이고 `/`에는 화면이 없으므로 `next.config.ts`의 `redirects`로 보낸다. `output: "standalone"`으로 빌드하면 `.next/standalone/server.js`가 생긴다. 화면은 브라우저에서 같은 주소의 `/data/...`를 읽어 세션 수를 보여 준다. 로컬에서는 그 경로가 없으므로 "불러오지 못했습니다"가 나오는 것이 정상이다.

- [ ] **Step 1: 프로젝트 설정 파일을 쓰고 패키지를 설치한다**

`web/package.json`:

```json
{
  "name": "my-reinvent-web",
  "version": "0.1.0",
  "private": true,
  "scripts": {
    "dev": "next dev",
    "build": "next build",
    "start": "next start",
    "test": "vitest run",
    "typecheck": "tsc --noEmit"
  },
  "dependencies": {
    "next": "16.4.6",
    "react": "19.3.0",
    "react-dom": "19.3.0"
  },
  "devDependencies": {
    "@types/node": "^24",
    "@types/react": "^19",
    "@types/react-dom": "^19",
    "typescript": "^5",
    "vitest": "^5.1.0"
  }
}
```

`web/tsconfig.json`:

```json
{
  "compilerOptions": {
    "target": "ES2017",
    "lib": ["dom", "dom.iterable", "esnext"],
    "allowJs": true,
    "skipLibCheck": true,
    "strict": true,
    "noEmit": true,
    "esModuleInterop": true,
    "module": "esnext",
    "moduleResolution": "bundler",
    "resolveJsonModule": true,
    "isolatedModules": true,
    "jsx": "react-jsx",
    "incremental": true,
    "plugins": [
      {
        "name": "next"
      }
    ],
    "paths": {
      "@/*": ["./*"]
    }
  },
  "include": [
    "next-env.d.ts",
    "**/*.ts",
    "**/*.tsx",
    ".next/types/**/*.ts",
    ".next/dev/types/**/*.ts",
    "**/*.mts"
  ],
  "exclude": ["node_modules"]
}
```

`web/next.config.ts`:

```typescript
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The container runs the traced server from .next/standalone.
  output: "standalone",
  poweredByHeader: false,
  async redirects() {
    return [{ source: "/", destination: "/ko", permanent: false }];
  },
};

export default nextConfig;
```

`web/public/robots.txt`:

```
User-agent: *
Allow: /
```

`.gitignore` 끝에 더한다:

```
# web build output
web/.next/
web/next-env.d.ts

# deployment values that must not be committed
.kubeconfig
k8s/web/.image
```

Run: `cd web && npm install --no-audit --no-fund`
Expected: `web/package-lock.json`과 `web/node_modules/`가 생긴다. 오류가 없다.

- [ ] **Step 2: 실패하는 테스트를 쓴다**

`web/lib/site.test.ts`:

```typescript
import { describe, expect, it } from "vitest";

import { LANGS, TEXT, YEARS, indexUrl, isLang } from "./site";

describe("site", () => {
  it("accepts only the two site languages", () => {
    expect(isLang("ko")).toBe(true);
    expect(isLang("en")).toBe(true);
    expect(isLang("ja")).toBe(false);
    expect(isLang("")).toBe(false);
  });

  it("builds the published index path", () => {
    expect(indexUrl(2026, "ko")).toBe("/data/2026/index.ko.json");
    expect(indexUrl(2025, "en")).toBe("/data/2025/index.en.json");
  });

  it("lists the newest year first and has text for every language", () => {
    expect([...YEARS]).toEqual([2026, 2025]);
    for (const lang of LANGS) {
      expect(TEXT[lang].title.length).toBeGreaterThan(0);
      expect(TEXT[lang].notice.length).toBeGreaterThan(0);
    }
  });
});
```

- [ ] **Step 3: 테스트가 실패하는지 확인한다**

Run: `cd web && npm test`
Expected: FAIL. `./site`를 찾지 못한다.

- [ ] **Step 4: 구현한다**

`web/lib/site.ts`:

```typescript
export const LANGS = ["ko", "en"] as const;
export type Lang = (typeof LANGS)[number];

export const YEARS = [2026, 2025] as const;
export type Year = (typeof YEARS)[number];

export function isLang(value: string): value is Lang {
  return (LANGS as readonly string[]).includes(value);
}

/** Path of the session index that the pipeline publishes for one year and language. */
export function indexUrl(year: Year, lang: Lang): string {
  return `/data/${year}/index.${lang}.json`;
}

export const TEXT: Record<Lang, { title: string; notice: string; sessions: string; loading: string; failed: string }> = {
  ko: {
    title: "re:Invent 세션 안내",
    notice: "AWS 공식 사이트가 아닌 비공식 정리 사이트입니다.",
    sessions: "세션",
    loading: "불러오는 중",
    failed: "데이터를 불러오지 못했습니다",
  },
  en: {
    title: "re:Invent Session Guide",
    notice: "An unofficial guide. This is not an AWS site.",
    sessions: "sessions",
    loading: "Loading",
    failed: "Could not load the data",
  },
};
```

`web/app/[lang]/layout.tsx`:

```tsx
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { LANGS, TEXT, isLang } from "@/lib/site";

export const dynamicParams = false;

export function generateStaticParams() {
  return LANGS.map((lang) => ({ lang }));
}

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang } = await params;
  return { title: isLang(lang) ? TEXT[lang].title : "re:Invent" };
}

export default async function RootLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  if (!isLang(lang)) notFound();
  return (
    <html lang={lang}>
      <body style={{ margin: 0, fontFamily: "system-ui, sans-serif" }}>{children}</body>
    </html>
  );
}
```

`web/app/[lang]/page.tsx`:

```tsx
import { notFound } from "next/navigation";

import { TEXT, YEARS, isLang } from "@/lib/site";

import { SessionCount } from "./session-count";

export default async function Home({ params }: { params: Promise<{ lang: string }> }) {
  const { lang } = await params;
  if (!isLang(lang)) notFound();
  const text = TEXT[lang];
  return (
    <main style={{ maxWidth: 960, margin: "0 auto", padding: "48px 16px" }}>
      <h1>{text.title}</h1>
      <p>{text.notice}</p>
      <ul>
        {YEARS.map((year) => (
          <li key={year}>
            re:Invent {year}: <SessionCount year={year} lang={lang} />
          </li>
        ))}
      </ul>
    </main>
  );
}
```

`web/app/[lang]/session-count.tsx`:

```tsx
"use client";

import { useEffect, useState } from "react";

import { TEXT, indexUrl, type Lang, type Year } from "@/lib/site";

type State = { status: "loading" } | { status: "ready"; count: number } | { status: "failed" };

/** Reads the published index through the same origin, which proves the data path of the deployment. */
export function SessionCount({ year, lang }: { year: Year; lang: Lang }) {
  const [state, setState] = useState<State>({ status: "loading" });

  useEffect(() => {
    let cancelled = false;
    fetch(indexUrl(year, lang))
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error(String(response.status)))))
      .then((index: { sessions: unknown[] }) => {
        if (!cancelled) setState({ status: "ready", count: index.sessions.length });
      })
      .catch(() => {
        if (!cancelled) setState({ status: "failed" });
      });
    return () => {
      cancelled = true;
    };
  }, [year, lang]);

  const text = TEXT[lang];
  if (state.status === "loading") return <span>{text.loading}</span>;
  if (state.status === "failed") return <span>{text.failed}</span>;
  return (
    <span>
      {state.count.toLocaleString(lang)} {text.sessions}
    </span>
  );
}
```

`web/app/healthz/route.ts`:

```typescript
// Health check for the load balancer and the kubelet probes.
export function GET() {
  return new Response("ok", { headers: { "content-type": "text/plain", "cache-control": "no-store" } });
}
```

- [ ] **Step 5: 테스트, 타입 검사, 빌드를 확인한다**

Run: `cd web && npm test && npm run typecheck && npm run build`
Expected: 테스트 `3 passed`. 타입 오류 없음. 빌드 결과의 경로 표에 `/ko`와 `/en`(SSG), `/healthz`(Dynamic)가 있고 `web/.next/standalone/server.js`가 생긴다.

- [ ] **Step 6: 컨테이너 이미지를 만든다**

`web/Dockerfile`:

```dockerfile
# Next.js standalone server for the my-reinvent site. Built on the same architecture it runs on (arm64).
ARG NODE_IMAGE=public.ecr.aws/docker/library/node:24-slim

FROM ${NODE_IMAGE} AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

FROM ${NODE_IMAGE} AS builder
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

FROM ${NODE_IMAGE} AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
ENV HOSTNAME=0.0.0.0
COPY --from=builder --chown=node:node /app/public ./public
RUN mkdir .next && chown node:node .next
COPY --from=builder --chown=node:node /app/.next/standalone ./
COPY --from=builder --chown=node:node /app/.next/static ./.next/static
USER node
EXPOSE 3000
CMD ["node", "server.js"]
```

`web/.dockerignore`:

```
node_modules
.next
npm-debug.log*
Dockerfile
.dockerignore
```

- [ ] **Step 7: 컨테이너를 읽기 전용 파일 시스템으로 실행해 확인한다**

```bash
docker build -q -t my-reinvent-web:local web
docker run -d --name my-reinvent-web-check --read-only --tmpfs /tmp --tmpfs /app/.next/cache -u 1000 \
  -p 127.0.0.1:13000:3000 my-reinvent-web:local
sleep 4
curl -s http://127.0.0.1:13000/healthz; echo
curl -s -o /dev/null -D - http://127.0.0.1:13000/ | tr -d '\r' | grep -iE '^(HTTP|location)'
curl -s http://127.0.0.1:13000/ko | grep -o '<title>[^<]*</title>'
curl -s http://127.0.0.1:13000/en | grep -o '<title>[^<]*</title>'
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:13000/ja
docker image inspect my-reinvent-web:local --format '{{.Architecture}}'
docker rm -f my-reinvent-web-check
```

Expected, 순서대로:

```
ok
HTTP/1.1 307 Temporary Redirect
location: /ko
<title>re:Invent 세션 안내</title>
<title>re:Invent Session Guide</title>
404
arm64
```

- [ ] **Step 8: 커밋한다**

```bash
git add .gitignore web
git status --short
git commit -m "feat: add the web skeleton with a health check and a container image" \
  -m "Claude-Session: <session-url>"
```

`git status --short`에 `web/node_modules`나 `web/.next`가 보이면 커밋하지 말고 `.gitignore`를 확인한다.

---

### Task 3: 기반 자원 Terraform

**Files:**
- Create: `infra/terraform/base/versions.tf`, `infra/terraform/base/variables.tf`, `infra/terraform/base/main.tf`, `infra/terraform/base/outputs.tf`, `infra/terraform/base/.terraform.lock.hcl`(init으로 생김)

**Interfaces:**
- Consumes: VPC(Name 태그 `eks-vpc`), EKS 클러스터 `ow-on-gpu`의 클러스터 보안 그룹
- Produces: 출력 `repository_url`, `content_bucket`, `alb_security_group_id`, `alb_security_group_name`. 보안 그룹 이름은 `my-reinvent-web-alb`이고 Task 4의 Ingress가 이 이름을 쓴다.

배경: 보안 그룹은 나가는 규칙(Pod의 3000번 포트)만 여기서 정한다. 들어오는 규칙은 CloudFront VPC origin의 보안 그룹을 가리켜야 해서 Task 5에서 더한다. 버킷 이름은 `bucket_prefix`로 만들어 고정하지 않는다. 버킷에는 생성한 콘텐츠가 들어가므로 `force_destroy`를 켜지 않는다.

- [ ] **Step 1: 파일을 쓴다**

`infra/terraform/base/versions.tf`:

```hcl
terraform {
  required_version = ">= 1.14.0"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.73"
    }
  }
}

provider "aws" {
  region = var.region

  default_tags {
    tags = { Project = var.project }
  }
}
```

`infra/terraform/base/variables.tf`:

```hcl
variable "region" {
  description = "Region of the cluster and the content bucket"
  type        = string
  default     = "ap-northeast-2"
}

variable "project" {
  description = "Prefix of every resource name"
  type        = string
  default     = "my-reinvent"
}

variable "cluster_name" {
  description = "EKS cluster the site runs on"
  type        = string
  default     = "ow-on-gpu"
}

variable "vpc_name" {
  description = "Name tag of the VPC that holds the cluster"
  type        = string
  default     = "eks-vpc"
}

variable "web_port" {
  description = "Port the web container listens on"
  type        = number
  default     = 3000
}
```

`infra/terraform/base/main.tf`:

```hcl
# Resources that must exist before the workload is applied to the cluster:
# the image repository, the content bucket and the security group of the internal ALB.

data "aws_vpc" "this" {
  tags = { Name = var.vpc_name }
}

data "aws_eks_cluster" "this" {
  name = var.cluster_name
}

resource "aws_ecr_repository" "web" {
  name         = "${var.project}/web"
  force_delete = true

  image_scanning_configuration {
    scan_on_push = true
  }
}

# raw/ and work/ stay private; CloudFront may read public/ only (see ../edge).
resource "aws_s3_bucket" "content" {
  bucket_prefix = "${var.project}-content-"
}

resource "aws_s3_bucket_public_access_block" "content" {
  bucket                  = aws_s3_bucket.content.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

# Front-end security group of the internal ALB. The Ingress names it in an annotation and the
# AWS Load Balancer Controller finds it by its Name tag. The ingress rule is added in ../edge,
# once CloudFront has created its VPC-origin security group.
resource "aws_security_group" "alb" {
  name        = "${var.project}-web-alb"
  description = "Internal ALB of the my-reinvent site: only the CloudFront VPC origin may reach it"
  vpc_id      = data.aws_vpc.this.id
  tags        = { Name = "${var.project}-web-alb" }

  egress {
    description     = "To the web pods"
    from_port       = var.web_port
    to_port         = var.web_port
    protocol        = "tcp"
    security_groups = [data.aws_eks_cluster.this.vpc_config[0].cluster_security_group_id]
  }
}
```

`infra/terraform/base/outputs.tf`:

```hcl
output "repository_url" {
  description = "ECR repository of the web image"
  value       = aws_ecr_repository.web.repository_url
}

output "content_bucket" {
  description = "Bucket that holds raw/, work/ and public/"
  value       = aws_s3_bucket.content.bucket
}

output "alb_security_group_id" {
  value = aws_security_group.alb.id
}

output "alb_security_group_name" {
  value = aws_security_group.alb.name
}
```

- [ ] **Step 2: 검증한다 (자원을 만들지 않는다)**

Run: `terraform -chdir=infra/terraform/base init -backend=false -input=false && terraform -chdir=infra/terraform/base validate && terraform -chdir=infra/terraform/base fmt -check`
Expected: `Success! The configuration is valid.` `fmt -check`는 출력이 없다. `plan`과 `apply`는 실행하지 않는다.

- [ ] **Step 3: 커밋한다**

```bash
git add infra/terraform/base
git status --short
git commit -m "feat: define the image repository, the content bucket and the ALB security group" \
  -m "Claude-Session: <session-url>"
```

`git status --short`에 `.terraform/`이나 `terraform.tfstate`가 보이면 커밋하지 않는다. `.terraform.lock.hcl`은 커밋한다.

---

### Task 4: 쿠버네티스 매니페스트

**Files:**
- Create: `k8s/web/nodepool.yaml`, `k8s/web/web.yaml`, `k8s/web/kustomization.yaml`, `k8s/web/install.sh`

**Interfaces:**
- Consumes: Task 2의 이미지(포트 3000, uid 1000, `/healthz`), Task 3의 보안 그룹 이름 `my-reinvent-web-alb`, `k8s/web/.image`(Task 6의 스크립트가 쓴다)
- Produces: 네임스페이스 `reinvent`, NodePool과 EC2NodeClass `reinvent`, Deployment와 Service와 Ingress `web`. Ingress가 만드는 ALB에는 `ingress.k8s.aws/stack=reinvent/web` 태그가 붙고 Task 5가 그 태그로 찾는다. `install.sh render|diff|apply`.

배경: 노드는 arm64 온디맨드 2 vCPU이고 `my-reinvent/web` 테인트로 다른 워크로드와 분리한다. EC2NodeClass는 기존 `system`과 같은 노드 역할, 서브넷, 보안 그룹 선택을 쓴다. 매니페스트의 `${WEB_IMAGE}`와 `${CLUSTER_NAME}`은 `install.sh`가 채운다. 루트 파일 시스템이 읽기 전용이라 `/tmp`와 `/app/.next/cache`에 빈 볼륨을 붙인다.

- [ ] **Step 1: 파일을 쓴다**

`k8s/web/nodepool.yaml`:

```yaml
# Nodes for the my-reinvent site: arm64 (Graviton), kept apart from other workloads by a taint.
apiVersion: karpenter.k8s.aws/v1
kind: EC2NodeClass
metadata:
  name: reinvent
spec:
  role: KarpenterNodeRole-${CLUSTER_NAME}
  amiSelectorTerms:
    - alias: al2023@v20261107
  subnetSelectorTerms:
    - tags:
        karpenter.sh/discovery: ${CLUSTER_NAME}
  securityGroupSelectorTerms:
    - tags:
        karpenter.sh/discovery: ${CLUSTER_NAME}
---
apiVersion: karpenter.sh/v1
kind: NodePool
metadata:
  name: reinvent
spec:
  template:
    spec:
      nodeClassRef:
        group: karpenter.k8s.aws
        kind: EC2NodeClass
        name: reinvent
      requirements:
        - key: kubernetes.io/arch
          operator: In
          values: ["arm64"]
        - key: karpenter.sh/capacity-type
          operator: In
          values: ["on-demand"]
        - key: karpenter.k8s.aws/instance-category
          operator: In
          values: ["c", "m"]
        - key: karpenter.k8s.aws/instance-generation
          operator: Gt
          values: ["6"]
        - key: karpenter.k8s.aws/instance-cpu
          operator: In
          values: ["2"]
      taints:
        - key: my-reinvent/web
          value: "true"
          effect: NoSchedule
  limits:
    cpu: "8"
  disruption:
    consolidationPolicy: WhenEmpty
    consolidateAfter: 30m
```

`k8s/web/web.yaml`:

```yaml
apiVersion: v1
kind: Namespace
metadata:
  name: reinvent
  labels:
    # The load balancer controller holds a pod out of rotation until the ALB target is healthy.
    elbv2.k8s.aws/pod-readiness-gate-inject: enabled
---
apiVersion: v1
kind: ServiceAccount
metadata:
  name: web
  namespace: reinvent
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: web
  namespace: reinvent
spec:
  replicas: 2
  strategy:
    rollingUpdate:
      maxUnavailable: 0
      maxSurge: 1
  selector:
    matchLabels:
      app.kubernetes.io/name: web
  template:
    metadata:
      labels:
        app.kubernetes.io/name: web
      annotations:
        # The CloudWatch observability add-on must not inject its auto-instrumentation.
        instrumentation.opentelemetry.io/inject-python: "false"
        instrumentation.opentelemetry.io/inject-java: "false"
        instrumentation.opentelemetry.io/inject-nodejs: "false"
        instrumentation.opentelemetry.io/inject-dotnet: "false"
    spec:
      serviceAccountName: web
      nodeSelector:
        karpenter.sh/nodepool: reinvent
      tolerations:
        - key: my-reinvent/web
          operator: Exists
          effect: NoSchedule
      topologySpreadConstraints:
        - maxSkew: 1
          minDomains: 2
          topologyKey: topology.kubernetes.io/zone
          whenUnsatisfiable: DoNotSchedule
          labelSelector:
            matchLabels:
              app.kubernetes.io/name: web
          matchLabelKeys: ["pod-template-hash"]
      terminationGracePeriodSeconds: 60
      securityContext:
        runAsNonRoot: true
        runAsUser: 1000
        seccompProfile:
          type: RuntimeDefault
      containers:
        - name: web
          image: ${WEB_IMAGE}
          ports:
            - name: http
              containerPort: 3000
          resources:
            requests:
              cpu: 250m
              memory: 384Mi
            limits:
              memory: 768Mi
          readinessProbe:
            httpGet:
              path: /healthz
              port: http
            periodSeconds: 5
          livenessProbe:
            httpGet:
              path: /healthz
              port: http
            periodSeconds: 10
            failureThreshold: 3
          lifecycle:
            preStop:
              sleep:
                seconds: 15
          securityContext:
            allowPrivilegeEscalation: false
            readOnlyRootFilesystem: true
            capabilities:
              drop: ["ALL"]
          volumeMounts:
            - name: tmp
              mountPath: /tmp
            - name: next-cache
              mountPath: /app/.next/cache
      volumes:
        - name: tmp
          emptyDir: {}
        - name: next-cache
          emptyDir: {}
---
apiVersion: v1
kind: Service
metadata:
  name: web
  namespace: reinvent
spec:
  selector:
    app.kubernetes.io/name: web
  ports:
    - name: http
      port: 3000
      targetPort: http
---
apiVersion: policy/v1
kind: PodDisruptionBudget
metadata:
  name: web
  namespace: reinvent
spec:
  minAvailable: 1
  selector:
    matchLabels:
      app.kubernetes.io/name: web
---
apiVersion: autoscaling/v2
kind: HorizontalPodAutoscaler
metadata:
  name: web
  namespace: reinvent
spec:
  scaleTargetRef:
    apiVersion: apps/v1
    kind: Deployment
    name: web
  minReplicas: 2
  maxReplicas: 6
  metrics:
    - type: Resource
      resource:
        name: cpu
        target:
          type: Utilization
          averageUtilization: 70
---
apiVersion: networking.k8s.io/v1
kind: Ingress
metadata:
  name: web
  namespace: reinvent
  annotations:
    alb.ingress.kubernetes.io/load-balancer-name: my-reinvent-web
    alb.ingress.kubernetes.io/scheme: internal
    alb.ingress.kubernetes.io/target-type: ip
    alb.ingress.kubernetes.io/listen-ports: '[{"HTTP": 80}]'
    # Created by infra/terraform/base; the controller finds it by its Name tag.
    alb.ingress.kubernetes.io/security-groups: my-reinvent-web-alb
    alb.ingress.kubernetes.io/manage-backend-security-group-rules: "true"
    alb.ingress.kubernetes.io/healthcheck-path: /healthz
    alb.ingress.kubernetes.io/load-balancer-attributes: idle_timeout.timeout_seconds=120
    alb.ingress.kubernetes.io/target-group-attributes: deregistration_delay.timeout_seconds=30
spec:
  ingressClassName: alb
  rules:
    - http:
        paths:
          - path: /
            pathType: Prefix
            backend:
              service:
                name: web
                port:
                  number: 3000
```

`k8s/web/kustomization.yaml`:

```yaml
apiVersion: kustomize.config.k8s.io/v1beta1
kind: Kustomization
resources:
  - nodepool.yaml
  - web.yaml
```

`k8s/web/install.sh`:

```bash
#!/usr/bin/env bash
# Renders the manifests with the values that are not committed, then shows, diffs or applies them.
#   k8s/web/install.sh render | diff | apply
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
MODE="${1:-render}"

export CLUSTER_NAME="${CLUSTER_NAME:-ow-on-gpu}"
export KUBECONFIG="${KUBECONFIG:-$ROOT/.kubeconfig}"

if [ ! -s "$HERE/.image" ]; then
  echo "k8s/web/.image is missing: run scripts/build-web.sh first" >&2
  exit 1
fi
WEB_IMAGE="$(cat "$HERE/.image")"
export WEB_IMAGE

render() {
  kubectl kustomize "$HERE" | envsubst '$WEB_IMAGE $CLUSTER_NAME'
}

case "$MODE" in
  render)
    render
    ;;
  diff)
    # kubectl diff exits with 1 when it finds differences.
    render | kubectl diff -f - || true
    ;;
  apply)
    render | kubectl apply -f -
    kubectl -n reinvent rollout status deploy/web --timeout=600s
    ;;
  *)
    echo "usage: $0 render|diff|apply" >&2
    exit 2
    ;;
esac
```

Run: `chmod +x k8s/web/install.sh`

- [ ] **Step 2: 렌더링과 드라이런으로 검증한다 (클러스터에 저장하지 않는다)**

```bash
aws eks update-kubeconfig --region ap-northeast-2 --name ow-on-gpu --kubeconfig .kubeconfig >/dev/null
printf 'example.invalid/my-reinvent/web:test\n' > k8s/web/.image
bash -n k8s/web/install.sh
k8s/web/install.sh render | grep -c '^kind:'
k8s/web/install.sh render | grep -nE 'role:|image:'
CLUSTER_NAME=ow-on-gpu envsubst '$CLUSTER_NAME' < k8s/web/nodepool.yaml | kubectl --kubeconfig .kubeconfig apply --dry-run=server -f -
WEB_IMAGE=example.invalid/my-reinvent/web:test envsubst '$WEB_IMAGE' < k8s/web/web.yaml | kubectl --kubeconfig .kubeconfig apply --dry-run=client -f -
rm k8s/web/.image
kubectl --kubeconfig .kubeconfig get namespace reinvent
```

Expected:
- `9`
- `image: example.invalid/my-reinvent/web:test`와 `role: KarpenterNodeRole-ow-on-gpu`
- `ec2nodeclass.karpenter.k8s.aws/reinvent created (server dry run)`, `nodepool.karpenter.sh/reinvent created (server dry run)`
- 나머지 7개가 `created (dry run)`
- 마지막 명령은 `NotFound`다. 드라이런이 아무것도 만들지 않았다는 뜻이다.

`install.sh diff`와 `install.sh apply`는 실행하지 않는다.

- [ ] **Step 3: 커밋한다**

```bash
git add k8s/web
git status --short
git commit -m "feat: add the node pool, the web workload and the internal ALB ingress" \
  -m "Claude-Session: <session-url>"
```

`git status --short`에 `.kubeconfig`나 `k8s/web/.image`가 보이면 커밋하지 않는다.

---

### Task 5: 공개 경로 Terraform

**Files:**
- Create: `infra/terraform/edge/versions.tf`, `infra/terraform/edge/variables.tf`, `infra/terraform/edge/main.tf`, `infra/terraform/edge/outputs.tf`, `infra/terraform/edge/.terraform.lock.hcl`(init으로 생김)

**Interfaces:**
- Consumes: `../base/terraform.tfstate`의 출력 `content_bucket`, `alb_security_group_id`. Ingress가 만든 ALB(태그 `ingress.k8s.aws/stack=reinvent/web`, `elbv2.k8s.aws/cluster=ow-on-gpu`). VPC의 `CloudFront-VPCOrigins-Service-SG`.
- Produces: 출력 `site_domain`, `distribution_id`.

배경: CloudFront의 원본은 둘이다. `content`는 버킷의 `public/` 아래만 읽고(`origin_path = "/public"`, 버킷 정책도 `public/*`만 허용), `web`은 VPC origin으로 내부 ALB에 간다. `/data/*`, `/downloads/*`, `/img/*`는 버킷으로, `/_next/static/*`은 캐시해서 웹으로, `/api/*`는 캐시와 압축 없이 웹으로, 나머지는 캐시 없이 웹으로 보낸다. 버킷 쪽 캐시 시간은 올릴 때 붙이는 `Cache-Control`(5분)을 따른다. WAF는 AWS 관리형 공통 규칙과 IP별 요청 수 제한을 둔다. CloudFront용 WAF는 us-east-1에만 만들 수 있다.

- [ ] **Step 1: 파일을 쓴다**

`infra/terraform/edge/versions.tf`:

```hcl
terraform {
  required_version = ">= 1.14.0"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.73"
    }
  }
}

provider "aws" {
  region = var.region

  default_tags {
    tags = { Project = var.project }
  }
}

# A web ACL for CloudFront can only be created in us-east-1.
provider "aws" {
  alias  = "virginia"
  region = "us-east-1"

  default_tags {
    tags = { Project = var.project }
  }
}
```

`infra/terraform/edge/variables.tf`:

```hcl
variable "region" {
  description = "Region of the cluster and the content bucket"
  type        = string
  default     = "ap-northeast-2"
}

variable "project" {
  description = "Prefix of every resource name"
  type        = string
  default     = "my-reinvent"
}

variable "cluster_name" {
  description = "EKS cluster the site runs on"
  type        = string
  default     = "ow-on-gpu"
}

variable "vpc_name" {
  description = "Name tag of the VPC that holds the cluster"
  type        = string
  default     = "eks-vpc"
}

variable "ingress_stack" {
  description = "<namespace>/<ingress name> of the web Ingress; the load balancer controller tags the ALB with it"
  type        = string
  default     = "reinvent/web"
}

variable "waf_rate_limit" {
  description = "Requests one IP address may send in five minutes"
  type        = number
  default     = 600
}
```

`infra/terraform/edge/main.tf`:

```hcl
# The public edge: CloudFront in front of the internal ALB (through a VPC origin) and of the
# content bucket. Apply this after the web Ingress exists, because the ALB is looked up by tag.

data "terraform_remote_state" "base" {
  backend = "local"

  config = {
    path = "${path.module}/../base/terraform.tfstate"
  }
}

locals {
  content_bucket        = data.terraform_remote_state.base.outputs.content_bucket
  alb_security_group_id = data.terraform_remote_state.base.outputs.alb_security_group_id
  content_paths         = ["/data/*", "/downloads/*", "/img/*"]
}

data "aws_vpc" "this" {
  tags = { Name = var.vpc_name }
}

# The AWS Load Balancer Controller creates the ALB from the Ingress and tags it.
data "aws_lb" "web" {
  tags = {
    "ingress.k8s.aws/stack" = var.ingress_stack
    "elbv2.k8s.aws/cluster" = var.cluster_name
  }
}

data "aws_s3_bucket" "content" {
  bucket = local.content_bucket
}

resource "aws_cloudfront_vpc_origin" "web" {
  vpc_origin_endpoint_config {
    name                   = "${var.project}-web-alb"
    arn                    = data.aws_lb.web.arn
    http_port              = 80
    https_port             = 443
    origin_protocol_policy = "http-only"

    origin_ssl_protocols {
      items    = ["TLSv1.2"]
      quantity = 1
    }
  }
}

# CloudFront creates this security group in the VPC when the first VPC origin is made.
data "aws_security_group" "cloudfront_vpc_origin" {
  name   = "CloudFront-VPCOrigins-Service-SG"
  vpc_id = data.aws_vpc.this.id

  depends_on = [aws_cloudfront_vpc_origin.web]
}

resource "aws_vpc_security_group_ingress_rule" "alb_from_cloudfront" {
  security_group_id            = local.alb_security_group_id
  referenced_security_group_id = data.aws_security_group.cloudfront_vpc_origin.id
  description                  = "CloudFront VPC origin"
  ip_protocol                  = "tcp"
  from_port                    = 80
  to_port                      = 80
}

resource "aws_cloudfront_origin_access_control" "content" {
  name                              = "${var.project}-content"
  origin_access_control_origin_type = "s3"
  signing_behavior                  = "always"
  signing_protocol                  = "sigv4"
}

data "aws_cloudfront_cache_policy" "optimized" {
  name = "Managed-CachingOptimized"
}

data "aws_cloudfront_cache_policy" "disabled" {
  name = "Managed-CachingDisabled"
}

data "aws_cloudfront_origin_request_policy" "all_viewer_except_host" {
  name = "Managed-AllViewerExceptHostHeader"
}

resource "aws_wafv2_web_acl" "site" {
  provider = aws.virginia
  name     = "${var.project}-site"
  scope    = "CLOUDFRONT"

  default_action {
    allow {}
  }

  rule {
    name     = "aws-common"
    priority = 1

    override_action {
      none {}
    }

    statement {
      managed_rule_group_statement {
        vendor_name = "AWS"
        name        = "AWSManagedRulesCommonRuleSet"
      }
    }

    visibility_config {
      cloudwatch_metrics_enabled = true
      metric_name                = "${var.project}-aws-common"
      sampled_requests_enabled   = true
    }
  }

  rule {
    name     = "rate-limit-per-ip"
    priority = 2

    action {
      block {}
    }

    statement {
      rate_based_statement {
        limit              = var.waf_rate_limit
        aggregate_key_type = "IP"
      }
    }

    visibility_config {
      cloudwatch_metrics_enabled = true
      metric_name                = "${var.project}-rate-limit"
      sampled_requests_enabled   = true
    }
  }

  visibility_config {
    cloudwatch_metrics_enabled = true
    metric_name                = "${var.project}-site"
    sampled_requests_enabled   = true
  }
}

resource "aws_cloudfront_distribution" "site" {
  enabled         = true
  comment         = "${var.project} site"
  is_ipv6_enabled = true
  http_version    = "http2and3"
  price_class     = "PriceClass_200"
  web_acl_id      = aws_wafv2_web_acl.site.arn

  # Pre-built content. Only the public/ prefix of the bucket is reachable.
  origin {
    origin_id                = "content"
    domain_name              = data.aws_s3_bucket.content.bucket_regional_domain_name
    origin_path              = "/public"
    origin_access_control_id = aws_cloudfront_origin_access_control.content.id
  }

  # The web pods, through the internal ALB.
  origin {
    origin_id   = "web"
    domain_name = data.aws_lb.web.dns_name

    vpc_origin_config {
      vpc_origin_id            = aws_cloudfront_vpc_origin.web.id
      origin_read_timeout      = 60
      origin_keepalive_timeout = 60
    }
  }

  default_cache_behavior {
    target_origin_id         = "web"
    viewer_protocol_policy   = "redirect-to-https"
    allowed_methods          = ["GET", "HEAD", "OPTIONS", "PUT", "POST", "PATCH", "DELETE"]
    cached_methods           = ["GET", "HEAD"]
    cache_policy_id          = data.aws_cloudfront_cache_policy.disabled.id
    origin_request_policy_id = data.aws_cloudfront_origin_request_policy.all_viewer_except_host.id
    compress                 = true
  }

  # Hashed build assets never change.
  ordered_cache_behavior {
    path_pattern           = "/_next/static/*"
    target_origin_id       = "web"
    viewer_protocol_policy = "redirect-to-https"
    allowed_methods        = ["GET", "HEAD"]
    cached_methods         = ["GET", "HEAD"]
    cache_policy_id        = data.aws_cloudfront_cache_policy.optimized.id
    compress               = true
  }

  # API answers are streamed. Compression would make CloudFront buffer them.
  ordered_cache_behavior {
    path_pattern             = "/api/*"
    target_origin_id         = "web"
    viewer_protocol_policy   = "redirect-to-https"
    allowed_methods          = ["GET", "HEAD", "OPTIONS", "PUT", "POST", "PATCH", "DELETE"]
    cached_methods           = ["GET", "HEAD"]
    cache_policy_id          = data.aws_cloudfront_cache_policy.disabled.id
    origin_request_policy_id = data.aws_cloudfront_origin_request_policy.all_viewer_except_host.id
    compress                 = false
  }

  # Pre-built JSON, downloads and images come straight from the bucket. How long they are
  # cached follows the Cache-Control header set at upload.
  dynamic "ordered_cache_behavior" {
    for_each = local.content_paths

    content {
      path_pattern           = ordered_cache_behavior.value
      target_origin_id       = "content"
      viewer_protocol_policy = "redirect-to-https"
      allowed_methods        = ["GET", "HEAD"]
      cached_methods         = ["GET", "HEAD"]
      cache_policy_id        = data.aws_cloudfront_cache_policy.optimized.id
      compress               = true
    }
  }

  restrictions {
    geo_restriction {
      restriction_type = "none"
    }
  }

  viewer_certificate {
    cloudfront_default_certificate = true
  }
}

resource "aws_s3_bucket_policy" "content" {
  bucket = data.aws_s3_bucket.content.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Sid       = "CloudFrontReadsPublicPrefix"
      Effect    = "Allow"
      Principal = { Service = "cloudfront.amazonaws.com" }
      Action    = "s3:GetObject"
      Resource  = "${data.aws_s3_bucket.content.arn}/public/*"
      Condition = { StringEquals = { "AWS:SourceArn" = aws_cloudfront_distribution.site.arn } }
    }]
  })
}
```

`infra/terraform/edge/outputs.tf`:

```hcl
output "site_domain" {
  description = "Public address of the site"
  value       = aws_cloudfront_distribution.site.domain_name
}

output "distribution_id" {
  value = aws_cloudfront_distribution.site.id
}
```

- [ ] **Step 2: 검증한다 (자원을 만들지 않는다)**

Run: `terraform -chdir=infra/terraform/edge init -backend=false -input=false && terraform -chdir=infra/terraform/edge validate && terraform -chdir=infra/terraform/edge fmt -check`
Expected: `Success! The configuration is valid.` `fmt -check`는 출력이 없다. `plan`은 ALB와 `base` 상태가 있어야 하므로 Task 7에서 실행한다.

- [ ] **Step 3: 커밋한다**

```bash
git add infra/terraform/edge
git status --short
git commit -m "feat: define CloudFront, the VPC origin, the web ACL and the bucket policy" \
  -m "Claude-Session: <session-url>"
```

---

### Task 6: 배포 스크립트와 절차 문서

**Files:**
- Create: `scripts/build-web.sh`, `scripts/publish-data.sh`, `scripts/verify-site.sh`, `docs/runbooks/deploy.md`
- Modify: `README.md`

**Interfaces:**
- Consumes: `terraform output`(`repository_url`, `content_bucket`, `site_domain`), `k8s/web/install.sh`, `data/public/`, `data/raw/`
- Produces: `scripts/build-web.sh`는 이미지를 푸시하고 `k8s/web/.image`를 쓴다. `scripts/publish-data.sh`는 `data/public/`을 버킷의 `public/`에 `--delete`로 맞추고 `data/raw/`를 `raw/`에 올린다. `scripts/verify-site.sh`는 공개 주소를 검사한다.

- [ ] **Step 1: 스크립트를 쓴다**

`scripts/build-web.sh`:

```bash
#!/usr/bin/env bash
# Builds the web image on this machine and pushes it to ECR.
# The machine is arm64, so the image is arm64, like the nodes it runs on.
# The image reference is written to k8s/web/.image, which git does not track.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
REGION="${AWS_REGION:-ap-northeast-2}"

if [ "$(uname -m)" != "aarch64" ] && [ "$(uname -m)" != "arm64" ]; then
  echo "this machine is not arm64: build on an arm64 machine" >&2
  exit 1
fi

REPOSITORY="$(terraform -chdir="$ROOT/infra/terraform/base" output -raw repository_url)"
TAG="$(date -u +%Y%m%d-%H%M%S)"

docker build -t "$REPOSITORY:$TAG" "$ROOT/web"
aws ecr get-login-password --region "$REGION" |
  docker login --username AWS --password-stdin "${REPOSITORY%%/*}" >/dev/null
docker push --quiet "$REPOSITORY:$TAG" >/dev/null
printf '%s\n' "$REPOSITORY:$TAG" >"$ROOT/k8s/web/.image"
echo "pushed image tag $TAG"
```

`scripts/publish-data.sh`:

```bash
#!/usr/bin/env bash
# Uploads the local data mirror to the content bucket.
# public/ is what CloudFront serves; raw/ stays private.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DATA="$ROOT/data"

# A sync with --delete from an empty folder would wipe the published site.
for required in public/data/2026/index.ko.json public/data/2025/index.ko.json; do
  if [ ! -s "$DATA/$required" ]; then
    echo "data/$required is missing: run the build commands first" >&2
    exit 1
  fi
done

BUCKET="$(terraform -chdir="$ROOT/infra/terraform/base" output -raw content_bucket)"

aws s3 sync "$DATA/public/" "s3://$BUCKET/public/" \
  --delete --cache-control "public, max-age=300" --only-show-errors
aws s3 sync "$DATA/raw/" "s3://$BUCKET/raw/" --only-show-errors

echo "published $(find "$DATA/public" -type f | wc -l) public files and $(find "$DATA/raw" -type f | wc -l) raw files"
```

`scripts/verify-site.sh`:

```bash
#!/usr/bin/env bash
# Checks the deployed site from the outside. Prints one line per check and fails on the first miss.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DOMAIN="${SITE_DOMAIN:-$(terraform -chdir="$ROOT/infra/terraform/edge" output -raw site_domain)}"
BASE="https://$DOMAIN"

check() {
  local name="$1" actual="$2" expected="$3"
  if [ "$actual" = "$expected" ]; then
    echo "ok    $name"
  else
    echo "FAIL  $name: expected '$expected', got '$actual'"
    exit 1
  fi
}

check "healthz status" "$(curl -s -o /dev/null -w '%{http_code}' "$BASE/healthz")" "200"
check "healthz body" "$(curl -s "$BASE/healthz")" "ok"
check "root redirects" "$(curl -s -o /dev/null -w '%{http_code}' "$BASE/")" "307"
check "root redirect target" "$(curl -s -o /dev/null -D - "$BASE/" | tr -d '\r' | awk 'tolower($1)=="location:" {print $2}')" "/ko"
check "korean page status" "$(curl -s -o /dev/null -w '%{http_code}' "$BASE/ko")" "200"
check "korean page title" "$(curl -s "$BASE/ko" | grep -o '<title>[^<]*</title>' | head -1)" "<title>re:Invent 세션 안내</title>"
check "english page title" "$(curl -s "$BASE/en" | grep -o '<title>[^<]*</title>' | head -1)" "<title>re:Invent Session Guide</title>"
check "unknown language" "$(curl -s -o /dev/null -w '%{http_code}' "$BASE/ja")" "404"
check "http redirects to https" "$(curl -s -o /dev/null -w '%{http_code}' "http://$DOMAIN/healthz")" "301"

for year in 2026 2025; do
  check "index $year status" "$(curl -s -o /dev/null -w '%{http_code}' "$BASE/data/$year/index.ko.json")" "200"
  check "index $year type" "$(curl -s -o /dev/null -w '%{content_type}' "$BASE/data/$year/index.ko.json")" "application/json"
  count="$(curl -s --compressed "$BASE/data/$year/index.ko.json" | python3 -c 'import json,sys; print(len(json.load(sys.stdin)["sessions"]))')"
  if [ "$count" -gt 1000 ]; then
    echo "ok    index $year has $count sessions"
  else
    echo "FAIL  index $year has only $count sessions"
    exit 1
  fi
done
check "what's new status" "$(curl -s -o /dev/null -w '%{http_code}' "$BASE/data/whatsnew/2026.json")" "200"
check "raw data is not served" "$(curl -s -o /dev/null -w '%{http_code}' "$BASE/raw/youtube/2025/videos.json")" "404"

echo "all checks passed"
```

Run: `chmod +x scripts/build-web.sh scripts/publish-data.sh scripts/verify-site.sh`

- [ ] **Step 2: 문법을 검사하고, 데이터가 없을 때 올리기를 거절하는지 확인한다**

```bash
for f in scripts/build-web.sh scripts/publish-data.sh scripts/verify-site.sh; do bash -n "$f" && echo "syntax ok: $f"; done
tmp="$(mktemp -d)" && mkdir -p "$tmp/scripts" && cp scripts/publish-data.sh "$tmp/scripts/" && "$tmp/scripts/publish-data.sh"; echo "exit=$?"
```

Expected: `syntax ok` 세 줄. 마지막 명령은 `data/public/data/2026/index.ko.json is missing: run the build commands first`를 내고 `exit=1`이다. 세 스크립트를 실제 대상으로 실행하지 않는다.

- [ ] **Step 3: 절차 문서를 쓴다**

`docs/runbooks/deploy.md`:

````markdown
# 배포 절차

사이트는 CloudFront, 내부 ALB, EKS의 `reinvent` 네임스페이스, S3 버킷으로 이루어진다. 배포는 사용자의 승인을 받은 뒤에만 실행한다.

## 구성

| 위치 | 내용 |
|---|---|
| `infra/terraform/base` | 이미지 저장소(ECR), 콘텐츠 버킷(S3), 내부 ALB의 보안 그룹 |
| `k8s/web` | 전용 NodePool, 웹 Deployment와 Service, 내부 ALB를 만드는 Ingress |
| `infra/terraform/edge` | CloudFront 배포, VPC origin, WAF, 버킷 정책 |
| `scripts/` | 이미지 빌드, 데이터 올리기, 배포 확인 |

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

## 다시 배포

| 바뀐 것 | 실행할 것 |
|---|---|
| 웹 코드 | `scripts/build-web.sh`, `k8s/web/install.sh diff`, `k8s/web/install.sh apply` |
| 데이터 | `uv run reinvent build --year <연도>`, `scripts/publish-data.sh` |
| 매니페스트 | `k8s/web/install.sh diff`, `k8s/web/install.sh apply` |
| CloudFront, WAF | `terraform -chdir=infra/terraform/edge apply` |

데이터는 CloudFront가 5분 동안 캐시한다. 올린 뒤 5분 안에 반영된다.

## 내리기

만든 순서의 반대로 지운다. 버킷에는 내용이 있으므로 Terraform이 지우지 못한다. 버킷을 지우려면 먼저 내용을 직접 비운다.

```bash
terraform -chdir=infra/terraform/edge destroy
k8s/web/install.sh render | kubectl --kubeconfig .kubeconfig delete -f -
terraform -chdir=infra/terraform/base destroy
```

## 주의

- 클러스터 `ow-on-gpu`는 다른 실습과 함께 쓴다. `reinvent` 네임스페이스와 `reinvent` NodePool 밖의 자원은 건드리지 않는다.
- `infra/terraform/edge`는 Ingress가 만든 ALB를 태그로 찾는다. Ingress를 지우고 다시 만들면 ALB가 바뀌므로 `edge`를 다시 적용한다.
- WAF는 IP 하나가 5분에 600번 넘게 요청하면 막는다. 값은 `waf_rate_limit` 변수로 바꾼다.
````

`README.md`의 "## 자막" 절 앞에 더한다:

```markdown
## 배포

사이트는 CloudFront, 내부 ALB, EKS의 `reinvent` 네임스페이스, S3 버킷으로 이루어진다. 순서와 명령은 `docs/runbooks/deploy.md`에 있다. 배포 주소와 계정 값은 저장소에 적지 않는다.

```

`README.md`의 "## 구성" 표에 세 줄을 더한다:

```markdown
| `web/` | Next.js 앱 |
| `infra/terraform/` | AWS 자원 (`base`, `edge`) |
| `k8s/web/` | 클러스터에 올리는 매니페스트 |
```

- [ ] **Step 4: 커밋한다**

```bash
git add scripts docs/runbooks/deploy.md README.md
git status --short
git commit -m "feat: add the build, publish and verify scripts and the deploy runbook" \
  -m "Claude-Session: <session-url>"
```

---

### Task 7: 배포 (사용자 승인 뒤에만)

**이 과업은 사용자가 "배포 승인"이라고 답한 뒤에 시작한다.** AWS 자원을 만들고 공개 주소를 연다. 하위 에이전트에 맡기지 않고 이 세션이 직접 실행하며, 단계마다 결과를 확인한다.

**Files:** 저장소 파일은 바꾸지 않는다. 생기는 것은 추적하지 않는 파일(`terraform.tfstate`, `.kubeconfig`, `k8s/web/.image`)뿐이다.

만드는 것: ECR 저장소 1개, S3 버킷 1개, 보안 그룹 1개, EC2NodeClass와 NodePool 1개씩(Graviton 2 vCPU 노드 2대가 뜬다), 내부 ALB 1개, CloudFront 배포 1개와 VPC origin 1개, WAF 웹 ACL 1개.

- [ ] **Step 1: 기반 자원**

```bash
terraform -chdir=infra/terraform/base init -input=false
terraform -chdir=infra/terraform/base plan -out=tfplan
```

Expected: `Plan: 4 to add, 0 to change, 0 to destroy.` (ECR, 버킷, 공개 차단, 보안 그룹). 바꾸거나 지우는 것이 있으면 멈춘다.

```bash
terraform -chdir=infra/terraform/base apply tfplan
```

- [ ] **Step 2: 이미지**

Run: `scripts/build-web.sh`
Expected: `pushed image tag <UTC 시각>`. `k8s/web/.image`가 생긴다.

- [ ] **Step 3: 워크로드**

```bash
aws eks update-kubeconfig --region ap-northeast-2 --name ow-on-gpu --kubeconfig .kubeconfig >/dev/null
k8s/web/install.sh diff
```

Expected: 새로 만드는 9개 자원만 나온다. 기존 자원의 변경이 보이면 멈춘다.

```bash
k8s/web/install.sh apply
kubectl --kubeconfig .kubeconfig -n reinvent get pods -o wide
kubectl --kubeconfig .kubeconfig get nodes -l karpenter.sh/nodepool=reinvent -L kubernetes.io/arch,node.kubernetes.io/instance-type,topology.kubernetes.io/zone
kubectl --kubeconfig .kubeconfig -n reinvent get ingress web
```

Expected: `deployment "web" successfully rolled out`. Pod 2개가 `Running`이고 서로 다른 가용 영역의 `arm64` 노드에 있다. Ingress의 ADDRESS에 `internal-`로 시작하는 주소가 있다. 노드가 뜨는 데 몇 분 걸린다.

- [ ] **Step 4: 공개 경로**

```bash
terraform -chdir=infra/terraform/edge init -input=false
terraform -chdir=infra/terraform/edge plan -out=tfplan
```

Expected: `Plan: 6 to add, 0 to change, 0 to destroy.` (VPC origin, 보안 그룹 규칙, OAC, WAF, 배포, 버킷 정책).

```bash
terraform -chdir=infra/terraform/edge apply tfplan
```

CloudFront 배포에 10분 안팎 걸린다.

- [ ] **Step 5: 데이터**

Run: `scripts/publish-data.sh`
Expected: `published <수> public files and <수> raw files`. public 파일은 3,000개를 넘는다(세션 상세 3,002개와 목록, What's New).

- [ ] **Step 6: 확인**

Run: `scripts/verify-site.sh`
Expected: 모든 줄이 `ok`로 시작하고 마지막 줄이 `all checks passed`다.

추가로 버킷이 직접 열리지 않는지 확인한다.

```bash
BUCKET="$(terraform -chdir=infra/terraform/base output -raw content_bucket)"
curl -s -o /dev/null -w '%{http_code}\n' "https://$BUCKET.s3.ap-northeast-2.amazonaws.com/public/data/2026/index.ko.json"
```

Expected: `403`.

- [ ] **Step 7: 저장소에 식별자가 들어가지 않았는지 확인한다**

```bash
git status --short
git ls-files | grep -E 'tfstate|\.kubeconfig|k8s/web/\.image' || echo "none tracked"
```

Expected: 변경 없음, `none tracked`. 주소는 `terraform -chdir=infra/terraform/edge output -raw site_domain`으로 확인해 사용자에게 알린다. 저장소와 메모에는 적지 않는다.

---

## 2단계가 끝났을 때

- 공개 주소에서 `/ko`와 `/en`이 열리고 두 해의 세션 수가 보인다.
- `/data/...`가 버킷에서 나오고, 버킷은 직접 열리지 않는다.
- 웹 Pod 2개가 전용 Graviton NodePool의 서로 다른 가용 영역에서 돈다.
- `docs/runbooks/deploy.md`의 순서로 다시 배포하고 내릴 수 있다.

## 뒤 단계로 넘기는 것

- 화면, 테마와 언어 전환, 검색, 내 일정(3단계).
- 웹 Pod의 AWS 권한(Pod Identity), 사용량 테이블, `/api/chat`용 WAF 규칙(5단계).
- 수집 CronJob과 무인 실행 보강: 줄어든 응답 검사, 카탈로그 Job 재시도 금지, tzdata 이미지, 실제 응답 표본 테스트(6단계).
- 화면 응답의 캐시. 지금은 화면 요청이 전부 Pod까지 간다.

## 실행 중 검토에서 바뀐 것

과업 1~6을 실행하며 과업별 검토와 배포 전 전체 검토가 고친 내용이다. 위 과업 본문의 파일 내용보다 저장소의 파일이 최신이다.

- WAF의 IP별 요청 제한 기본값을 5분 600회에서 10,000회로 올렸다. 행사장에서는 여러 사람이 같은 IP로 접속한다. 챗봇 전용 제한은 5단계에서 둔다.
- Deployment에서 `replicas: 2`를 지웠다. 복제본 수는 HPA가 정한다(최소 2).
- 웹 컨테이너에 `KEEP_ALIVE_TIMEOUT=125000`을 넣었다. ALB의 유휴 시간(120초)보다 길어야 ALB가 닫힌 연결을 다시 쓰지 않는다.
- `k8s/web/install.sh diff`는 실제 오류를 오류로 끝내고, `diff`와 `apply`는 현재 kubectl 컨텍스트가 대상 클러스터인지 먼저 확인한다.
- `.gitignore`에 `tfplan`, `*.tfplan`, `*.tsbuildinfo`를 더했다.
- 운영 문서에 세 가지를 더했다: 첫 배포에서는 `diff`가 오류로 끝난다, 클러스터를 정리하기 전에 이 사이트를 먼저 내린다, plan 파일은 적용 뒤 지운다.

Task 7은 다음을 바꿔 실행한다.

- Step 3: 첫 배포에서는 네임스페이스가 없어 `install.sh diff`를 쓸 수 없다. `install.sh render`의 출력을 저장소 밖 파일로 받아 9개 자원을 확인한 뒤 적용한다. Pod 수를 세기 전에 `kubectl -n reinvent get hpa web`을 본다.
- Step 4 전에 ALB가 active이고 대상 2개가 healthy인지 확인한다.
- Step 1과 Step 4에서 만든 plan 파일은 적용 뒤 지운다.
- Step 6 뒤에 `/ko`를 헤드리스 브라우저로 열어 세션 수가 화면에 나오는지 본다.
- 끝나면 두 Terraform 상태 파일의 사본을 저장소 밖에 둔다.

## 검토에서 뒤로 넘긴 것

- 공개를 알리기 전: CloudFront, WAF, ALB 중 하나의 요청 로그와 보안 응답 헤더 정책(3단계와 함께).
- 3단계: 요청 헤더로 절대 주소를 만들지 않는다(원본의 Host는 ALB 이름이고 `X-Forwarded-Proto`는 `http`다). 질의 문자열은 2,048바이트를 넘지 않게 한다(WAF 공통 규칙). 버킷에 없는 `/data/*` 경로는 404가 아니라 403으로 온다. 서버에서 S3를 직접 읽게 되면 Pod Identity를 3단계로 당긴다.
- 5단계: WAF 공통 규칙이 큰 요청 본문을 막을 수 있다. 챗봇 요청으로 확인한다.
- 그 밖: `verify-site.sh`의 세션 수 기준(1,000)과 `/raw` 검사 보강, `publish-data.sh`가 `data/raw`가 없을 때 public을 올린 뒤 실패하는 점, 버킷의 TLS 강제와 버전 관리, ECR 태그 불변 설정.
- 공개 주소가 CloudFront 기본 도메인이라 최소 TLS 버전을 올릴 수 없다(기본 인증서는 TLSv1로 고정된다). 자체 도메인과 ACM 인증서를 붙이면 TLS 1.2 이상으로 올린다.

## 배포 결과 (2026-11-18)

Task 7을 조정한 순서대로 실행했다. 주소와 계정 값은 이 저장소에 적지 않는다(`terraform -chdir=infra/terraform/edge output`으로 본다).

- 기반 4개, 워크로드 9개, 공개 경로 6개가 계획대로 생겼고, 적용 뒤 두 묶음 모두 `plan`에 변경이 없다.
- 웹 Pod 2개가 전용 NodePool `reinvent`의 서로 다른 가용 영역 arm64 온디맨드 노드 2대에서 돈다. HPA가 CPU 지표를 읽는다.
- 내부 ALB는 active이고 대상 2개가 healthy다. ALB 보안 그룹의 인바운드는 CloudFront VPC origin 보안 그룹에서 오는 80번 포트 하나다.
- 공개 파일 3,008개와 원본 파일 4개를 버킷에 올렸다.
- `scripts/verify-site.sh`의 검사 17개가 통과했다. 버킷 직접 요청은 403이고 `/raw` 경로는 사이트로 나오지 않는다.
- 헤드리스 브라우저로 `/ko`와 `/en`을 열어 두 해의 세션 수(2026년 1,975개, 2025년 1,027개)를 확인했다. 콘솔 오류와 실패한 요청은 없다.
- 상태 파일 두 개의 사본은 저장소 밖 `~/.config/my-reinvent/tfstate-backup/`에 있다.
