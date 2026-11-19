# 2026 자막 수집을 6시간마다 실행하도록 Windows 작업 스케줄러에 등록하고 뺀다.
#
# 사용법 (PowerShell):
#   powershell -ExecutionPolicy Bypass -File .\schedule.ps1 -Action install   예약을 켠다
#   powershell -ExecutionPolicy Bypass -File .\schedule.ps1 -Action remove    예약을 끈다
#   powershell -ExecutionPolicy Bypass -File .\schedule.ps1 -Action status    예약 상태를 본다
param(
  [Parameter(Mandatory = $true)]
  [ValidateSet("install", "remove", "status")]
  [string]$Action
)
$ErrorActionPreference = "Stop"
$TaskName = "my-reinvent-captions"
$Script = Join-Path $PSScriptRoot "collect.ps1"

switch ($Action) {
  "install" {
    $run = "powershell -ExecutionPolicy Bypass -File `"$Script`" -Year 2026"
    schtasks /Create /TN $TaskName /SC HOURLY /MO 6 /TR $run /F
    if ($LASTEXITCODE -ne 0) { Write-Host "예약하지 못했습니다."; exit 1 }
    Write-Host "예약했습니다. 6시간마다 실행합니다."
  }
  "remove" {
    schtasks /Delete /TN $TaskName /F
    if ($LASTEXITCODE -ne 0) { Write-Host "예약이 없거나 끄지 못했습니다."; exit 1 }
    Write-Host "예약을 껐습니다."
  }
  "status" {
    schtasks /Query /TN $TaskName
    if ($LASTEXITCODE -ne 0) { Write-Host "예약이 없습니다." }
  }
}
