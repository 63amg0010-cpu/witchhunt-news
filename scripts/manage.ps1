# 뉴스 작업만 점검한다. 전역 Codex나 작업 계정은 바꾸지 않는다.
param(
  [Parameter(Mandatory=$true)]
  [ValidateSet('Setup','RestoreSchedule','Check','Verify','Update','Rollback','Inspect','RetryDeploy')]
  [string]$Mode
)
$ErrorActionPreference = 'Stop'
$project = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $project
$env:PATH = "$env:ProgramFiles\nodejs;$env:APPDATA\npm;$env:ProgramFiles\Git\cmd;$env:PATH"
$state = Join-Path $project '.pipeline'
New-Item -ItemType Directory -Force -Path $state | Out-Null
$tasks = @(Get-ScheduledTask -TaskName 'WitchHunt뉴스갱신')
if ($tasks.Count -ne 1) { throw '동일한 이름의 작업이 없거나 여러 개입니다.' }
$task = $tasks[0]
if ($Mode -in @('Inspect','Verify','Update','Rollback','RetryDeploy')) {
  # 사용자별로 로그인 상태가 다르므로 예약 계정과 같은 환경에서만 확인한다.
  $principal = $task.Principal.UserId
  try {
    if ($principal -match '^S-1-') {
      $taskSid = [System.Security.Principal.SecurityIdentifier]::new($principal)
    } else {
      $taskSid = [System.Security.Principal.NTAccount]::new($principal).Translate([System.Security.Principal.SecurityIdentifier])
    }
  } catch { throw '예약 작업의 Windows 계정을 확인하지 못했습니다. 계정 변경 없이 확인하세요.' }
  if ($taskSid.Value -ne [System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value) {
    throw '예약 작업과 Windows 계정이 다릅니다. 예약 작업과 같은 사용자로 점검하세요.'
  }
  Write-Output '예약 작업과 Windows 계정 일치'
}
$action = @($task.Actions)
$scriptFile = Join-Path $PSScriptRoot 'run-pipeline.ps1'
if ($action.Count -ne 1 -or $action[0].Arguments -notlike '*run-pipeline.ps1*') {
  throw '기존 뉴스 작업의 실행 파일을 확인하세요.'
}
if (($action[0].Arguments -notlike "*$scriptFile*") -and ($action[0].WorkingDirectory -ne $project)) {
  throw '예약 작업의 프로젝트 경로가 다릅니다.'
}
if ($task.State -eq 'Running' -or $task.State -eq 'Queued') { throw '뉴스 작업이 진행 중입니다. 종료 후 다시 시도하세요.' }
$lock = [System.IO.File]::Open((Join-Path $state 'running.lock'), 'OpenOrCreate', 'ReadWrite', 'None')
$result = 0
try {
  $info = Get-ScheduledTaskInfo -InputObject $task
  if ($info.NextRunTime -and $info.NextRunTime -gt (Get-Date) -and $info.NextRunTime -lt (Get-Date).AddMinutes(18)) {
    throw '다음 예약까지 18분 미만입니다. 예약 작업 종료 후 점검하세요.'
  }
  if ($Mode -in @('Setup','RestoreSchedule')) {
    $backup = Join-Path $state 'original-time-limit.txt'
    $old = $task.Settings.ExecutionTimeLimit
    if ($Mode -eq 'Setup') {
      $target = 'PT1H15M'
      if ([System.Xml.XmlConvert]::ToTimeSpan($old).TotalMinutes -ne 75) {
        if (-not (Test-Path -LiteralPath $backup)) {
          Set-Content -LiteralPath $backup -Value $old -Encoding Ascii
        }
      }
    } else {
      $target = (Get-Content -LiteralPath $backup -Raw).Trim()
    }
    $minutes = [System.Xml.XmlConvert]::ToTimeSpan($target).TotalMinutes
    if ([System.Xml.XmlConvert]::ToTimeSpan($old).TotalMinutes -ne $minutes) {
      $settings = $task.Settings
      $settings.ExecutionTimeLimit = $target
      Set-ScheduledTask -TaskName $task.TaskName -TaskPath $task.TaskPath -Settings $settings | Out-Null
    }
    $updated = Get-ScheduledTask -TaskName $task.TaskName -TaskPath $task.TaskPath
    if ([System.Xml.XmlConvert]::ToTimeSpan($updated.Settings.ExecutionTimeLimit).TotalMinutes -ne $minutes) {
      throw '예약 제한시간 변경을 확인하지 못했습니다.'
    }
    Write-Output "뉴스 작업 제한시간 확인 완료 ($minutes 분)"
  } else {
    $env:WITCHHUNT_MAINTENANCE = 'locked'
    & node.exe scripts/cli-maintenance.mjs ($Mode.ToLowerInvariant())
    $result = $LASTEXITCODE
  }
} finally {
  $lock.Dispose()
}
exit $result
