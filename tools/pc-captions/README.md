# PC용 자막 수집 도구

re:Invent 2025 세션 영상 1,027개의 영어 자막을 내 PC에서 받아 압축 파일 하나로 만든다. 영상 파일은 받지 않는다.

서버(EC2)에서는 YouTube가 IP 대역을 봇으로 막아 자막을 받을 수 없어서, 이 단계만 PC에서 실행한다.

## 들어 있는 파일

| 파일 | 설명 |
|---|---|
| `video-urls-2025.txt` | 영상 주소 1,027개. 키노트, Innovation Talk, 브레이크아웃 순으로 앞에 있다. |
| `collect.sh` | macOS와 Linux용 실행 스크립트 |
| `collect.ps1` | Windows용 실행 스크립트 |

## 준비

`yt-dlp` 최신판이 필요하다. 아래 중 하나로 설치한다.

| 환경 | 명령 |
|---|---|
| macOS (Homebrew) | `brew install yt-dlp` |
| Python이 있는 PC | `python3 -m pip install -U "yt-dlp[default]"` |
| Windows (winget) | `winget install yt-dlp` |

설치할 수 없는 Windows PC에서는 [yt-dlp 릴리스 페이지](https://github.com/yt-dlp/yt-dlp/releases/latest)에서 `yt-dlp.exe`를 받아 이 폴더에 넣으면 스크립트가 그 파일을 쓴다.

## 실행

먼저 3개만 받아 동작을 확인한다.

macOS, Linux:

```bash
chmod +x collect.sh
./collect.sh 3
```

Windows (PowerShell):

```powershell
powershell -ExecutionPolicy Bypass -File .\collect.ps1 -Limit 3
```

`자막을 받은 영상: 3 / 1027`이 나오면 전체를 받는다. 1시간 반 정도 걸린다.

```bash
./collect.sh
```

```powershell
powershell -ExecutionPolicy Bypass -File .\collect.ps1
```

- 중간에 멈춰도 된다. 같은 명령을 다시 실행하면 남은 영상만 받는다.
- 끝나면 이 폴더에 `captions-2025.zip`이 생긴다.

## 결과 전달

`captions-2025.zip`을 VS Code 탐색기의 `my-reinvent/data/inbox/` 폴더에 끌어다 놓는다. 폴더가 없으면 만든다. 일부만 받은 상태로 올려도 되고, 나중에 다시 올리면 새로 받은 것만 더해진다.

## 문제가 생기면

| 증상 | 조치 |
|---|---|
| 경고 `Sign in to confirm you're not a bot`와 함께 `There are no subtitles for the requested languages`가 영상마다 반복됨 | YouTube가 요청을 막은 것이다. 한 시간쯤 뒤에 같은 명령을 다시 실행한다. 계속 막히면 다른 네트워크에서 실행한다. |
| 일부 영상만 실패 | 같은 명령을 다시 실행한다. 받은 영상은 건너뛴다. |
| `yt-dlp를 찾지 못했습니다` | 위 "준비"의 설치 명령을 실행한 뒤 터미널을 새로 연다. |
| Windows에서 스크립트 실행이 차단됨 | 위 예시처럼 `-ExecutionPolicy Bypass`를 붙여 실행한다. |

## 받는 데이터

영상마다 `captions/<영상 ID>.<언어>.json3` 파일이 생긴다. 영어 자막(직접 올린 자막과 자동 자막)의 문장과 시각 정보다. 서버는 이 파일로 세션의 간단한 요약과 상세 정리를 만들고, 자막 전문은 공개하지 않는다.
