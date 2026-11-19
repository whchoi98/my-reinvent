# 2026 자막 수집을 6시간마다 실행하도록 Windows 작업 스케줄러에 등록하고 뺀다.
#
# 사용법 (PowerShell):
#   powershell -ExecutionPolicy Bypass -File .\schedule.ps1 -Action install   예약을 켠다(이미 있으면 바꾼다)
#   powershell -ExecutionPolicy Bypass -File .\schedule.ps1 -Action remove    예약을 끈다
#   powershell -ExecutionPolicy Bypass -File .\schedule.ps1 -Action status    다음 실행 시각을 본다
#
# 실행 기록은 이 폴더의 collect.log에 쌓인다. PC가 꺼져 있어 놓친 실행은 켜졌을 때 시작한다.
param(
  [Parameter(Mandatory = $true)]
  [ValidateSet("install", "remove", "status")]
  [string]$Action
)
$ErrorActionPreference = "Stop"
$TaskName = "my-reinvent-captions"
$Script = Join-Path $PSScriptRoot "collect.ps1"
$Log = Join-Path $PSScriptRoot "collect.log"

switch ($Action) {
  "install" {
    if ($PSScriptRoot.Contains("'")) {
      Write-Host "폴더 경로에 작은따옴표가 있어 예약할 수 없습니다. 다른 폴더로 옮긴 뒤 다시 실행하세요."
      exit 1
    }
    $command = "& '$Script' -Year 2026 *>> '$Log'"
    $arguments = "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -Command `"$command`""
    $taskAction = New-ScheduledTaskAction -Execute "powershell.exe" -Argument $arguments
    $trigger = New-ScheduledTaskTrigger -Once -At (Get-Date) -RepetitionInterval (New-TimeSpan -Hours 6)
    $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
    Register-ScheduledTask -TaskName $TaskName -Action $taskAction -Trigger $trigger -Settings $settings -Force | Out-Null
    Write-Host "예약했습니다. 6시간마다 실행하고 기록은 $Log 에 쌓습니다."
  }
  "remove" {
    if (-not (Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue)) {
      Write-Host "예약이 없습니다."
      exit 0
    }
    Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
    Write-Host "예약을 껐습니다."
  }
  "status" {
    if (-not (Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue)) {
      Write-Host "예약이 없습니다."
      exit 0
    }
    $info = Get-ScheduledTaskInfo -TaskName $TaskName
    Write-Host "다음 실행: $($info.NextRunTime)"
    Write-Host "마지막 실행: $($info.LastRunTime) (결과 $($info.LastTaskResult))"
  }
}
