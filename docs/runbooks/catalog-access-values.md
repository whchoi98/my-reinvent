# 카탈로그 접근 값이 바뀌었을 때

## 증상

`reinvent collect-catalog`가 `catalog answered 401` 또는 `403`으로 끝난다.

## 원인

공개 카탈로그 페이지는 세션을 조회할 때 헤더 두 개(`rfapiprofileid`, `rfwidgetid`)를 보낸다. 수집기는 이 값을 `~/.config/my-reinvent/catalog.json`이나 환경 변수 `CATALOG_API_PROFILE_ID`, `CATALOG_WIDGET_ID`에서 읽는다. 행사 사이트가 값을 바꾸면 수집이 거절된다.

## 조치

1. 헤드리스 브라우저를 준비한다.

   ```bash
   npm install --no-save playwright
   npx playwright install chromium-headless-shell
   ```

2. 값을 다시 찾아 저장한다. 값은 화면에 출력하지 않는다.

   ```bash
   node tools/discover-catalog-ids.mjs 2026
   ```

3. 수집을 다시 실행한다.

   ```bash
   uv run reinvent collect-catalog --year 2026
   ```

## 주의

- 값을 저장소, 문서, 로그에 적지 않는다.
- 카탈로그는 하루 한 번만 받는다. 이 도구는 페이지를 한 번만 연다.
