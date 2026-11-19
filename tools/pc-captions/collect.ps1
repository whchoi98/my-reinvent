# re:Invent 세션 영상의 영어 자막만 받는다. 영상 파일은 받지 않는다.
#
# 사용법 (PowerShell):
#   powershell -ExecutionPolicy Bypass -File .\collect.ps1            아직 받지 않은 영상 전부
#   powershell -ExecutionPolicy Bypass -File .\collect.ps1 -Limit 3   앞에서 3개만 (시험용)
#   powershell -ExecutionPolicy Bypass -File .\collect.ps1 -Year 2026 2026 영상. 목록을 사이트에서 받고, 자막을 올린다.
#
# 인자(선택):
#   -Year     2025(기본) 또는 2026
#   -List     영상 주소 목록 파일 (기본 video-urls-2025.txt, 2026은 video-urls-2026.txt)
#   -Out      자막을 쓸 폴더 (기본 captions, 2026은 captions-2026)
#   -Zip      결과 압축 파일 이름 (기본 captions-2025.zip, 2026은 captions-2026.zip)
#   -Cookies  YouTube 로그인 쿠키 파일. 봇 확인에 막힐 때만 쓴다.
#   -Site     2026: 사이트 주소(https://로 시작). 없으면 site.txt의 첫 줄
#   -Bucket   2026: 자막을 올릴 버킷 이름. 없으면 bucket.txt의 첫 줄
#
# collect.sh와 줄 단위로 대응한다. 차이는 다음뿐이다.
#   - 환경 변수 대신 인자를 쓴다(YEAR, SITE, BUCKET 은 -Year, -Site, -Bucket).
#   - 목록은 curl 대신 Invoke-WebRequest -UseBasicParsing -TimeoutSec 30 으로 받는다.
#   - 압축은 zip 명령 대신 Compress-Archive 만 쓴다(tar.gz 대체 없음).
#   - 올린 뒤 폴더의 자막 파일 수는 Get-ChildItem 으로 센다.
param(
  [int]$Limit = 0,
  [string]$Year = "2025",
  [string]$List = "",
  [string]$Out = "",
  [string]$Zip = "",
  [string]$Cookies = "",
  [string]$Site = "",
  [string]$Bucket = ""
)
$ErrorActionPreference = "Stop"
Set-Location -LiteralPath $PSScriptRoot

if ($Year -eq "2025") {
  if ($List -eq "") { $List = "video-urls-2025.txt" }
  if ($Out -eq "") { $Out = "captions" }
  if ($Zip -eq "") { $Zip = "captions-2025.zip" }
} elseif ($Year -eq "2026") {
  if ($List -eq "") { $List = "video-urls-2026.txt" }
  if ($Out -eq "") { $Out = "captions-2026" }
  if ($Zip -eq "") { $Zip = "captions-2026.zip" }
} else {
  Write-Host "Year는 2025 또는 2026이어야 합니다."
  exit 1
}

# 파일의 첫 줄에서 앞뒤 공백을 뺀 값을 돌려준다.
function Get-FirstLine([string]$Path) {
  if (-not (Test-Path -LiteralPath $Path)) { return "" }
  $line = Get-Content -LiteralPath $Path -TotalCount 1
  if ($null -eq $line) { return "" }
  return ([string]$line).Trim()
}

# 2026: 받은 자막을 버킷의 받는 곳에 올린다. 성공하면 $true, 올리지 못하면 $false.
# aws의 오류 문구에는 버킷 이름이 들어갈 수 있어 출력하지 않는다.
function Send-Captions {
  if ($script:Bucket -eq "") { $script:Bucket = Get-FirstLine "bucket.txt" }
  if (-not (Get-Command aws -ErrorAction SilentlyContinue) -or $script:Bucket -eq "") {
    Write-Host "aws 명령이나 버킷 이름이 없어 올리지 않습니다."
    return $false
  }
  $ErrorActionPreference = "Continue"
  & aws s3 sync "$Out/" "s3://$($script:Bucket)/inbox/captions/2026/" --exclude "*" --include "*.json3" --only-show-errors *> $null
  $ok = ($LASTEXITCODE -eq 0)
  $ErrorActionPreference = "Stop"
  if ($ok) {
    Write-Host "자막을 올렸습니다. 폴더의 자막 파일: $(@(Get-ChildItem -LiteralPath $Out -Filter '*.json3').Count)개"
    return $true
  }
  Write-Host "올리지 못했습니다. 자격 증명과 네트워크를 확인하세요."
  return $false
}

# 2026: 목록이 비었거나 받지 못했어도 이전에 올리지 못한 자막이 폴더에 있으면 다시 올려 본다.
function Retry-Upload {
  if ((Test-Path -LiteralPath $Out) -and
      @(Get-ChildItem -LiteralPath $Out -Filter "*.json3" -ErrorAction SilentlyContinue).Count -gt 0 -and
      (Get-Command aws -ErrorAction SilentlyContinue) -and
      ($Bucket -ne "" -or (Get-FirstLine "bucket.txt") -ne "")) {
    [void](Send-Captions)
  }
}

if (Test-Path -LiteralPath ".\yt-dlp.exe") {
  $YtDlp = ".\yt-dlp.exe"
} elseif (Get-Command yt-dlp -ErrorAction SilentlyContinue) {
  $YtDlp = "yt-dlp"
} else {
  Write-Host "yt-dlp를 찾지 못했습니다. README.md의 '준비'를 따라 설치한 뒤 다시 실행하세요."
  exit 1
}
if ($Year -eq "2026") {
  if ($Site -eq "") { $Site = Get-FirstLine "site.txt" }
  if ($Site -eq "") {
    Write-Host "사이트 주소가 없습니다. -Site 인자에 주소를 주거나 이 폴더의 site.txt 첫 줄에 적으세요."
    exit 1
  }
  if ($Site.EndsWith("/")) { $Site = $Site.Substring(0, $Site.Length - 1) }
  if ($Site -cnotmatch '^(https://.|http://(127\.0\.0\.1|localhost)(:[0-9]+)?(/.*)?$)') {
    Write-Host "사이트 주소는 https://로 시작해야 합니다."
    exit 1
  }
  # 서버가 정한 자막 대기 목록을 매번 새로 받는다.
  try {
    Invoke-WebRequest -UseBasicParsing -TimeoutSec 30 -Uri "$Site/data/2026/captions-needed.txt" -OutFile "$List.tmp"
  } catch {
    Remove-Item -LiteralPath "$List.tmp" -ErrorAction SilentlyContinue
    Write-Host "목록을 받지 못했습니다. 영상이 아직 없거나 주소가 틀렸습니다."
    Retry-Upload
    exit 0
  }
  # 네트워크에서 받은 목록은 YouTube 영상 주소만 남긴다.
  $lines = @(Get-Content -LiteralPath "$List.tmp" | ForEach-Object { $_.Trim() } | Where-Object { $_ -ne "" })
  $kept = @($lines | Where-Object { $_ -cmatch '^https://www\.youtube\.com/watch\?v=[A-Za-z0-9_-]{11}$' })
  Set-Content -LiteralPath $List -Value $kept -Encoding ascii
  Remove-Item -LiteralPath "$List.tmp" -ErrorAction SilentlyContinue
  $dropped = $lines.Count - $kept.Count
  if ($dropped -gt 0) {
    Write-Host "목록에서 영상 주소가 아닌 줄 ${dropped}개를 뺐습니다."
  }
}
if (-not (Test-Path -LiteralPath $List)) {
  Write-Host "$List 파일이 없습니다."
  exit 1
}
New-Item -ItemType Directory -Force -Path $Out | Out-Null

# 영상 ID에 해당하는 자막 파일(<ID>.<언어>.json3)이 하나라도 있으면 받은 것으로 본다.
function Test-Caption([string]$Id) {
  return @(Get-ChildItem -LiteralPath $Out -Filter "$Id.*.json3" -ErrorAction SilentlyContinue).Count -gt 0
}
function Get-VideoId([string]$Url) {
  return ($Url -split "v=")[-1]
}

$urls = @(Get-Content -LiteralPath $List | ForEach-Object { $_.Trim() } | Where-Object { $_ -ne "" })
$todo = New-Object System.Collections.Generic.List[string]
foreach ($u in $urls) {
  if (Test-Caption (Get-VideoId $u)) { continue }
  if ($Limit -eq 0 -or $todo.Count -lt $Limit) { $todo.Add($u) }
}

$todoFile = Join-Path $Out ".todo.txt"
if ($todo.Count -eq 0) {
  Write-Host "새로 받을 영상이 없습니다."
} else {
  Write-Host "자막을 받을 영상: $($todo.Count)개 (전체 $($urls.Count)개)"
  Set-Content -LiteralPath $todoFile -Value $todo -Encoding ascii
  $ytArgs = @(
    "--skip-download",
    "--write-subs", "--write-auto-subs",
    "--sub-langs", "en.*", "--sub-format", "json3",
    "--ignore-no-formats-error", "--ignore-errors", "--no-overwrites",
    "--sleep-requests", "1", "--sleep-subtitles", "1",
    "--extractor-retries", "3",
    "-o", "$Out/%(id)s.%(ext)s",
    "-a", $todoFile
  )
  # deno가 없고 node가 있으면 node를 JavaScript 실행 환경으로 쓴다.
  $help = (& $YtDlp --help) -join "`n"
  if ($help -match "--js-runtimes" -and
      -not (Get-Command deno -ErrorAction SilentlyContinue) -and
      (Get-Command node -ErrorAction SilentlyContinue)) {
    $ytArgs += @("--js-runtimes", "node")
  }
  if ($Cookies -ne "") { $ytArgs += @("--cookies", $Cookies) }
  # 일부 영상이 실패해도 요약과 압축까지 진행한다.
  $ErrorActionPreference = "Continue"
  & $YtDlp @ytArgs
  $ErrorActionPreference = "Stop"
  Remove-Item -LiteralPath $todoFile -ErrorAction SilentlyContinue
}

if ($Year -eq "2026" -and $urls.Count -eq 0) {
  Retry-Upload
  exit 0
}

$got = @($urls | Where-Object { Test-Caption (Get-VideoId $_) }).Count
Write-Host "자막을 받은 영상: $got / $($urls.Count)"

$uploaded = $false
if ($Year -eq "2026" -and $got -gt 0) {
  if (Send-Captions) {
    $uploaded = $true
  } else {
    Write-Host "압축 파일을 만듭니다."
  }
}

if ($got -gt 0 -and -not $uploaded) {
  if (Test-Path -LiteralPath $Zip) { Remove-Item -LiteralPath $Zip }
  Compress-Archive -Path (Join-Path $Out "*.json3") -DestinationPath $Zip
  Write-Host "결과 파일: $(Join-Path (Get-Location) $Zip)"
}
if ($got -lt $urls.Count) {
  Write-Host "아직 못 받은 영상이 있습니다. 같은 명령을 다시 실행하면 남은 것만 받습니다."
}
