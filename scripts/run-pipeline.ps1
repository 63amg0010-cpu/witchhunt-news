# Windows 작업 스케줄러의 기존 진입점. 잠금은 프로세스 종료 시 자동 해제된다.
$ErrorActionPreference = 'Stop'
$proj = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $proj
$env:PATH = "$env:ProgramFiles\nodejs;$env:APPDATA\npm;$env:ProgramFiles\Git\cmd;$env:PATH"
$state = Join-Path $proj '.pipeline'
$logs = Join-Path $proj 'logs'
New-Item -ItemType Directory -Force -Path $state, $logs | Out-Null
$log = Join-Path $logs ("pipeline-" + (Get-Date -Format 'yyyyMMdd') + ".log")
try {
  $lock = [System.IO.File]::Open((Join-Path $state 'running.lock'), 'OpenOrCreate', 'ReadWrite', 'None')
} catch {
  if (($_.Exception.GetBaseException().HResult -band 65535) -ne 32) { throw }
  Write-Output '이미 뉴스 자동화가 실행 중입니다.'
  exit 0
}
try {
  [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
  $ErrorActionPreference = 'Continue'
  $env:WITCHHUNT_LIMIT_MINUTES = '40'
  try {
    $task = Get-ScheduledTask -TaskName 'WitchHunt뉴스갱신' -ErrorAction Stop
    $limit = [System.Xml.XmlConvert]::ToTimeSpan($task.Settings.ExecutionTimeLimit)
    if ($limit.TotalMinutes -gt 0) {
      $env:WITCHHUNT_LIMIT_MINUTES = [string][math]::Floor($limit.TotalMinutes)
    }
  } catch { Write-Output '예약 제한시간 확인 불가. 기본 40분 기준으로 동작합니다.' }
  & node.exe scripts/start.mjs 2>&1 | ForEach-Object {
    $line = (Get-Date -Format 'HH:mm:ss') + '  ' + $_
    Write-Output $line
    Add-Content -LiteralPath $log -Value $line -Encoding UTF8
  }
  $result = $LASTEXITCODE
} finally {
  $lock.Dispose()
}
if ($null -eq $result) { exit 1 }
exit $result
