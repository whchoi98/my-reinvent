# tools 모듈

## Role

파이프라인 밖에서 사람이 직접 돌리는 도구다. 사용자의 PC에서 자막을 받는 도구, 사이트의 숫자용 글꼴을 만드는 스크립트, 카탈로그 접근 값을 찾는 스크립트가 있다.

## Key Files

| 파일 | 내용 |
|---|---|
| `pc-captions/collect.sh`, `pc-captions/collect.ps1` | PC에서 영상 자막을 받아 묶음으로 만든다(macOS와 Linux, Windows) |
| `pc-captions/schedule.sh`, `pc-captions/schedule.ps1` | 받기를 정해진 시각에 돌리도록 등록한다 |
| `pc-captions/README.md` | 사용자가 따라 하는 순서(한국어) |
| `pc-captions/video-urls-2025.txt` | 2025년 영상 주소 목록 |
| `fonts/subset_d2coding.py` | D2Coding에서 숫자와 영문만 남긴 글꼴 둘을 만든다. 결과는 `web/app/fonts/`에 있다 |
| `discover-catalog-ids.mjs` | 공개 카탈로그 화면이 보내는 접근 값을 찾아 `~/.config/my-reinvent/catalog.json`에 쓴다. 값은 출력하지 않는다 |

## Rules

- 자막은 사용자의 PC에서만 받는다. 이 서버에서 YouTube의 봇 확인을 우회하는 코드를 넣지 않는다
- `pc-captions/`를 바꾸면 사용자가 새 묶음을 받아야 한다. 바꾼 사실과 다시 받는 방법을 알린다
- 글꼴의 이름은 `RI Mono`다. D2Coding은 예약된 글꼴 이름이라 바꾼 파일에 쓸 수 없다. 라이선스는 `web/app/fonts/OFL-D2Coding.txt`에 있다
- 카탈로그 접근 값은 저장소, 로그, 보고에 쓰지 않는다. 값이 바뀌었을 때의 순서는 `docs/runbooks/catalog-access-values.md`에 있다
- `tools/prompts/`는 프롬프트를 둘 자리다. 지금 쓰는 프롬프트는 `src/reinvent/generate/`와 `web/lib/chat/`의 코드 안에 있다
