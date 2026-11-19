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

## 2026 영상

2026 영상은 목록이 고정되어 있지 않다. 서버가 사이트에 올린 "자막이 필요한 영상" 목록을 스크립트가 매번 새로 받아, 그 영상의 자막만 받는다. 받은 자막은 AWS CLI가 있으면 자동으로 버킷에 올라가고, 서버가 하루 네 번 가져간다.

### 준비

이 폴더에 파일 두 개를 만든다. 둘 다 저장소에는 올라가지 않는다.

| 파일 | 내용 |
|---|---|
| `site.txt` | 사이트 주소 한 줄. `https://`로 시작하고, 끝의 `/`는 있어도 없어도 된다. |
| `bucket.txt` | 자막을 올릴 버킷 이름 한 줄. AWS CLI로 올리지 않는다면 만들지 않아도 된다. |

환경 변수 `SITE`, `BUCKET`(PowerShell은 `-Site`, `-Bucket`)으로 줄 수도 있다. 값을 주면 파일보다 우선한다. 올리려면 AWS CLI가 설치되어 있고 `aws s3 sync`를 쓸 수 있는 자격 증명이 PC에 설정되어 있어야 한다. `AWS_PROFILE`을 쓰는 PC라면 그 환경 변수를 그대로 둔 채 실행한다.

### 처음 한 번 확인

먼저 직접 한 번 실행해 결과를 본다.

```bash
YEAR=2026 ./collect.sh
```

```powershell
powershell -ExecutionPolicy Bypass -File .\collect.ps1 -Year 2026
```

받은 목록에서 YouTube 영상 주소가 아닌 줄은 버리고, 버린 줄이 있으면 `목록에서 영상 주소가 아닌 줄 N개를 뺐습니다.`라고 알려 준다. 끝에 나오는 문구는 세 가지다.

| 문구 | 뜻 |
|---|---|
| `목록을 받지 못했습니다. 영상이 아직 없거나 주소가 틀렸습니다.` | 사이트에 목록 파일이 없거나 `site.txt`의 주소가 틀렸다. 목록 파일은 서버가 첫 갱신을 하기 전에만 없다. 첫 갱신 뒤에는 영상이 없어도 빈 목록 파일이 있으므로 그 뒤에 이 문구가 나오면 주소와 네트워크를 확인한다. 예약 실행이 실패로 쌓이지 않도록 이 경우에도 정상 종료한다. |
| `새로 받을 영상이 없습니다.` | 목록이 비었거나 목록의 영상을 이미 받았다. 목록은 영상이 아직 없을 때와 모든 영상의 자막이 서버에 있을 때 비어 있다. 폴더에 올리지 못한 자막이 남아 있으면 이때 다시 올려 본다. |
| `자막을 올렸습니다. 폴더의 자막 파일: N개` | 자막 N개가 `captions-2026/`에 있고 버킷에 올라갔다. 압축 파일은 만들지 않는다. |

AWS CLI나 `bucket.txt`가 없거나 올리지 못하면 `captions-2026.zip`을 만들고 `결과 파일:` 줄에 위치를 알려 준다. `zip` 명령이 없는 PC에서는 `captions-2026.tar.gz`를 만든다.

### 자막이 서버에 닿는 두 가지 방법

1. 자동 올리기. AWS CLI와 `bucket.txt`가 있으면 스크립트가 `captions-2026/`의 자막을 버킷의 받는 곳에 직접 올린다. 서버가 하루 네 번 이 받는 곳을 확인해 새 자막을 가져가고, 자막이 생긴 영상은 다음 목록에서 빠진다.
2. 압축 파일 전달. 올리지 못한 경우에는 `captions-2026.zip`을 VS Code 탐색기의 `my-reinvent/data/inbox/` 폴더에 끌어다 놓는다. 그 뒤 서버 쪽 작업 환경에서 `scripts/push-captions.sh data/inbox/captions-2026.zip`을 실행하면 압축 파일 안의 `.json3` 파일만 골라 같은 받는 곳에 올린다. `captions-2026.tar.gz`나 압축을 푼 폴더를 인자로 줘도 된다. 연도를 바꾸려면 `scripts/push-captions.sh <압축 파일 또는 폴더> 2025`처럼 뒤에 붙인다.

### 예약 실행 켜기와 끄기

6시간마다 자동으로 실행하게 만든다. 실행 기록은 이 폴더의 `collect.log`에 쌓인다.

macOS, Linux:

```bash
./schedule.sh install   # 켜기. 이미 켜져 있으면 그 줄을 지금의 PATH로 바꾼다
./schedule.sh status    # 예약된 줄 보기
./schedule.sh remove    # 끄기. 이 도구의 줄만 지운다
```

Windows (PowerShell):

```powershell
powershell -ExecutionPolicy Bypass -File .\schedule.ps1 -Action install
powershell -ExecutionPolicy Bypass -File .\schedule.ps1 -Action status
powershell -ExecutionPolicy Bypass -File .\schedule.ps1 -Action remove
```

macOS와 Linux의 예약 실행은 `install`을 실행한 때의 `PATH`를 쓴다. `yt-dlp`나 `aws`를 새 위치에 설치했다면 `./schedule.sh install`을 다시 실행해 예약 줄을 새 `PATH`로 바꾼다. 폴더 경로나 `PATH`에 큰따옴표, 퍼센트, 달러, 역따옴표, 줄바꿈이 있으면 예약하지 않고 이유를 알려 준다.

Windows에서는 작업 스케줄러에 `my-reinvent-captions`라는 이름으로 등록되고, 기록은 이 폴더의 `collect.log`에 쌓인다. PC가 꺼져 있어 놓친 실행은 PC가 다시 켜졌을 때 시작한다. 폴더를 옮기면 예약을 끄고 새 위치에서 다시 켠다. 폴더 경로에 작은따옴표가 있으면 예약하지 않는다.

### 2026 문제 해결

| 증상 | 조치 |
|---|---|
| `사이트 주소가 없습니다` | 이 폴더에 `site.txt`를 만들거나 `SITE`를 준다. |
| `사이트 주소는 https://로 시작해야 합니다` | 주소 앞에 `https://`를 붙인다. |
| `목록을 받지 못했습니다` | 주소를 브라우저에서 `<사이트 주소>/data/2026/captions-needed.txt`로 열어 본다. 서버가 첫 갱신을 하기 전에는 이 파일이 없어 열리지 않는다. 첫 갱신 뒤에는 영상이 없어도 빈 파일로 열리므로 그때도 열리지 않으면 주소가 틀렸거나 사내망이나 보안 프로그램이 막고 있는 것이다. |
| `올리지 못했습니다` | `aws sts get-caller-identity`로 자격 증명을 확인하고, `bucket.txt`의 이름이 맞는지 본다. 올리지 못해도 `captions-2026.zip`은 만들어지므로 위 두 번째 방법으로 전달한다. |
| `aws 명령이나 버킷 이름이 없어 올리지 않습니다` | AWS CLI를 설치하고 `bucket.txt`를 만든다. 설치하지 않을 거라면 압축 파일을 전달한다. |
| 목록은 받았는데 영상마다 `Sign in to confirm you're not a bot` | 위 2025 표와 같다. 한 시간쯤 뒤에 다시 실행한다. |
| Windows에서 첫 실행에 오류가 남 | 아래 "Windows 첫 실행 확인"을 본다. |
| 예약을 켰는데 `collect.log`가 안 생김 | `./schedule.sh status`로 줄이 있는지 보고, macOS라면 cron에 디스크 접근을 허용해야 할 수 있다. Windows는 `Get-ScheduledTask -TaskName my-reinvent-captions | Get-ScheduledTaskInfo`로 마지막 실행 결과를 본다. |
| 예약 실행에서만 `yt-dlp를 찾지 못했습니다` | 예약은 설치한 때의 `PATH`를 쓴다. `./schedule.sh install`을 다시 실행한다. |

### Windows 첫 실행 확인

Windows 스크립트는 같은 동작을 PowerShell로 옮긴 것이다. 처음 한 번은 `-Year 2026 -Limit 1`로 실행해 아래를 순서대로 확인한다.

1. 한글이 깨져 보이면 PowerShell을 `chcp 65001` 상태로 열거나 Windows Terminal에서 실행한다.
2. `목록을 받지 못했습니다`가 나오면 `Invoke-WebRequest -UseBasicParsing <사이트 주소>/data/2026/captions-needed.txt`를 직접 실행해 오류 문구를 본다. 회사 프록시가 있으면 이 명령도 같은 이유로 막힌다.
3. `yt-dlp`를 찾지 못하면 `winget install yt-dlp`를 한 뒤 PowerShell을 새로 연다.
4. `aws`를 쓰려면 `aws --version`이 나오는지 먼저 본다. 안 나오면 압축 파일 방식으로 전달한다.
5. 예약을 켠 뒤 `Get-ScheduledTask -TaskName my-reinvent-captions | Get-ScheduledTaskInfo`를 실행해 `NextRunTime`이 6시간 안쪽인지 본다. `schedule.ps1 -Action status`도 같은 값을 보여 준다.
