# re:Invent 세션 영상의 영어 자막만 받는다. 영상 파일은 받지 않는다.
#
# 사용법 (PowerShell):
#   powershell -ExecutionPolicy Bypass -File .\collect.ps1            아직 받지 않은 영상 전부
#   powershell -ExecutionPolicy Bypass -File .\collect.ps1 -Limit 3   앞에서 3개만 (시험용)
#
# 인자(선택):
#   -List     영상 주소 목록 파일 (기본 video-urls-2025.txt)
#   -Out      자막을 쓸 폴더 (기본 captions)
#   -Zip      결과 압축 파일 이름 (기본 captions-2025.zip)
#   -Cookies  YouTube 로그인 쿠키 파일. 봇 확인에 막힐 때만 쓴다.
param(
  [int]$Limit = 0,
  [string]$List = "video-urls-2025.txt",
  [string]$Out = "captions",
  [string]$Zip = "captions-2025.zip",
  [string]$Cookies = ""
)
$ErrorActionPreference = "Stop"
Set-Location -LiteralPath $PSScriptRoot

if (Test-Path -LiteralPath ".\yt-dlp.exe") {
  $YtDlp = ".\yt-dlp.exe"
} elseif (Get-Command yt-dlp -ErrorAction SilentlyContinue) {
  $YtDlp = "yt-dlp"
} else {
  Write-Host "yt-dlp를 찾지 못했습니다. README.md의 '준비'를 따라 설치한 뒤 다시 실행하세요."
  exit 1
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

$got = @($urls | Where-Object { Test-Caption (Get-VideoId $_) }).Count
Write-Host "자막을 받은 영상: $got / $($urls.Count)"

if ($got -gt 0) {
  if (Test-Path -LiteralPath $Zip) { Remove-Item -LiteralPath $Zip }
  Compress-Archive -Path (Join-Path $Out "*.json3") -DestinationPath $Zip
  Write-Host "결과 파일: $(Join-Path (Get-Location) $Zip)"
}
if ($got -lt $urls.Count) {
  Write-Host "아직 못 받은 영상이 있습니다. 같은 명령을 다시 실행하면 남은 것만 받습니다."
}
