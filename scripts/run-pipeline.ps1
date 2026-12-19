# =====================================================================
# WitchHunt 뉴스 자동 갱신 — 윈도우 작업 스케줄러가 지정한 시간에 실행
#   Codex 앱에 의존하지 않고, 노트북만 켜져 있으면 돈다.
#   순서: 수집 → 본문·논조자료 → AI요약/논조(codex gpt-6.1-sol medium) → 합치기 → 배포
#   로그: logs/pipeline-YYYYMMDD.log 에 남는다.
# =====================================================================
$ErrorActionPreference = 'Continue'
$proj = 'C:\Users\UserK\Desktop\클로드\뉴스플랫폼'
Set-Location $proj

# 실행에 필요한 도구들이 스케줄러 환경에서도 잡히도록 PATH 보강
$env:PATH = "C:\Program Files\nodejs;C:\Users\UserK\AppData\Roaming\npm;C:\Program Files\Git\cmd;$env:PATH"
$node  = 'C:\Program Files\nodejs\node.exe'
$codex = 'C:\Users\UserK\AppData\Roaming\npm\codex.cmd'

$logDir = Join-Path $proj 'logs'
if (-not (Test-Path $logDir)) { New-Item -ItemType Directory -Path $logDir | Out-Null }
$log = Join-Path $logDir ("pipeline-" + (Get-Date -Format 'yyyyMMdd') + ".log")
function Log($m) { $line = (Get-Date -Format 'HH:mm:ss') + "  $m"; Write-Output $line; Add-Content -LiteralPath $log -Value $line -Encoding utf8 }
function Warn-PreviousDeployFailure {
  $marker = Join-Path $proj '_deploy_failed.json'
  if (-not (Test-Path $marker)) { return }
  $failedAt = $null
  try { $failedAt = (Get-Content -LiteralPath $marker -Raw | ConvertFrom-Json).failedAt } catch { }
  $when = if ($failedAt) { " (실패 시각: $failedAt)" } else { '' }
  Log "🚨 이전 회차 배포 실패 상태 — 라이브가 낡았을 수 있음(vercel login 필요)$when"
}

# 개발용 노트북에서 고친 코드를 자동 반영하기 위한 단계다.
# 동기화에 실패해도 기존 코드로 나머지 파이프라인을 계속 진행한다.
# 이 파일(run-pipeline.ps1) 자체가 갱신된 경우에는 다음 회차부터 반영된다.
function Sync-LatestCode {
  Log "[0/6] 최신 코드 확인"
  try {
    $beforeOutput = & git rev-parse HEAD 2>&1
    $beforeExitCode = $LASTEXITCODE
    $beforeOutput | ForEach-Object { Add-Content -LiteralPath $log -Value $_ -Encoding utf8 }
    $beforeHead = [string]($beforeOutput | Select-Object -Last 1)

    & git pull --rebase --autostash origin master 2>&1 | ForEach-Object { Add-Content -LiteralPath $log -Value $_ -Encoding utf8 }
    $pullExitCode = $LASTEXITCODE
    if ($pullExitCode -ne 0) {
      & git rebase --abort 2>&1 | ForEach-Object { Add-Content -LiteralPath $log -Value $_ -Encoding utf8 }
      Log "  ⚠️ 최신 코드 동기화 실패(exit $pullExitCode) — 기존 코드로 계속 진행"
      return
    }

    $afterOutput = & git rev-parse HEAD 2>&1
    $afterExitCode = $LASTEXITCODE
    $afterOutput | ForEach-Object { Add-Content -LiteralPath $log -Value $_ -Encoding utf8 }
    $afterHead = [string]($afterOutput | Select-Object -Last 1)
    if (($beforeExitCode -ne 0) -or ($afterExitCode -ne 0)) {
      Log "  ⚠️ 커밋 확인 오류 — 기존 코드로 계속 진행"
    } elseif ($beforeHead -eq $afterHead) {
      Log "  이미 최신 상태"
    } else {
      Log "  최신 코드 반영: $beforeHead → $afterHead"
    }
  } catch {
    Log "  ⚠️ 최신 코드 동기화 예외: $($_.Exception.Message) — 기존 코드로 계속 진행"
  }
}

Log "===== 파이프라인 시작 ====="
Warn-PreviousDeployFailure

# 0) 최신 코드 받아오기
Sync-LatestCode

# 1) 뉴스 수집 (AI 아님, 토큰 0)
Log "[1/6] 뉴스 수집 build-feed"
& $node scripts/build-feed.mjs 2>&1 | ForEach-Object { Add-Content -LiteralPath $log -Value $_ -Encoding utf8 }

if ($LASTEXITCODE -ne 0) {
  Log "뉴스 수집 실패 — 기존 자료를 최신으로 잘못 배포하지 않도록 이번 회차를 중단합니다."
  exit 1
}

# 2) 대표기사 본문 + 진영별 논조 자료 (AI 아님, 토큰 0)
Log "[2/6] 본문·논조자료 dump-articles"
& $node scripts/dump-articles.mjs 2>&1 | ForEach-Object { Add-Content -LiteralPath $log -Value $_ -Encoding utf8 }

# 3) (제거됨 2026-07-27) 네티즌 반응 — 정해진 몇 문구만 반복돼 정보값이 없어 기능 삭제.
#    scripts/fetch-reactions.mjs 파일은 되살릴 수 있게 보존만 해둠.

# 4) AI 요약·논조 (codex gpt-6.1-sol medium) — 여기만 토큰을 쓴다
#    오래된 요약이 섞이지 않게 먼저 지운다(병합 방지). codex가 _summaries.json을 새로 만든다.
#    ⚠️ codex는 작업을 다 마쳐도 프로세스가 안 죽고 매달리는 버릇이 있다.
#    → _summaries.json을 다 쓴 뒤이므로, 시간(최대 20분) 주고 안 끝나면 트리째 죽이고(좀비 방지) 넘어간다.
Log "[4/6] AI 요약·논조 codex(gpt-6.1-sol medium)"
$sumFile = Join-Path $proj '_summaries.json'
Remove-Item -LiteralPath $sumFile -ErrorAction SilentlyContinue
$codexLog = Join-Path $logDir 'codex-last.log'
# cmd 경유로 프롬프트를 stdin에 흘려넣고 출력을 파일로 (트리 종료를 위해 PID 확보)
$cmdLine = "type `"$proj\scripts\summarize-prompt.md`" | `"$codex`" exec -C `"$proj`" -m gpt-6.1-sol -c model_reasoning_effort=medium > `"$codexLog`" 2>&1"
$proc = Start-Process -FilePath 'cmd.exe' -ArgumentList '/c', $cmdLine -PassThru -WindowStyle Hidden
if (-not $proc.WaitForExit(20 * 60 * 1000)) {
  Log "  codex 20분 초과 — 트리 종료(요약은 이미 파일에 있음)"
  & taskkill /PID $proc.Id /T /F 2>&1 | Out-Null
}
# codex가 남긴 자식 프로세스(좀비) 한 번 더 정리
Get-CimInstance Win32_Process -Filter "Name='codex.exe' OR Name='node.exe'" -ErrorAction SilentlyContinue |
  Where-Object { $_.CommandLine -match 'summarize-prompt|codex exec' } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
if (Test-Path $sumFile) { Log "  _summaries.json 생성됨 ($([math]::Round((Get-Item $sumFile).Length/1KB,1))KB)" }
else { Log "  ⚠️ _summaries.json 없음 — 이번 회차 요약 실패(기존 요약 유지됨)" }

# 5) 요약·논조를 feed.json에 합치기 (링크 자동 치유 포함, AI 아님)
Log "[5/6] 합치기 apply-summaries"
& $node scripts/apply-summaries.mjs 2>&1 | ForEach-Object { Add-Content -LiteralPath $log -Value $_ -Encoding utf8 }

# 5.5) 이슈 해설 — 아직 해설 없는 '큰 이슈'만 1~2건 새로 씀 (없으면 codex 건너뜀)
Log "[5.5] 이슈 해설 대상 고르기 build-issues"
& $node scripts/build-issues.mjs 2>&1 | ForEach-Object { Add-Content -LiteralPath $log -Value $_ -Encoding utf8 }
$issueIn = Join-Path $proj '_issue_in.json'
$needIssue = $false
if (Test-Path $issueIn) {
  # ⚠️ PowerShell 5.1의 ConvertFrom-Json은 UTF-8 한글 파일을 깨뜨려 파싱에 실패한다(=0건 오판).
  #    그래서 개수 세기는 node에 맡긴다. (이 버그로 이슈 해설이 일주일간 생성되지 않았음)
  try {
    $cnt = & $node -e "const a=JSON.parse(require('fs').readFileSync(process.argv[1],'utf8'));console.log(Array.isArray(a)?a.length:0)" $issueIn
    $needIssue = ([int]$cnt) -gt 0
  } catch { $needIssue = $false }
}
if ($needIssue) {
  Log "  새 이슈 있음 → codex로 해설 작성(gpt-6.1-sol medium)"
  Remove-Item -LiteralPath (Join-Path $proj '_issue_out.json') -ErrorAction SilentlyContinue
  $issueLog = Join-Path $logDir 'codex-issue.log'
  $cmd2 = "type `"$proj\scripts\issue-prompt.md`" | `"$codex`" exec -C `"$proj`" -m gpt-6.1-sol -c model_reasoning_effort=medium > `"$issueLog`" 2>&1"
  $p2 = Start-Process -FilePath 'cmd.exe' -ArgumentList '/c', $cmd2 -PassThru -WindowStyle Hidden
  if (-not $p2.WaitForExit(12 * 60 * 1000)) {
    Log "  codex(이슈) 12분 초과 — 트리 종료"
    & taskkill /PID $p2.Id /T /F 2>&1 | Out-Null
  }
  & $node scripts/apply-issues.mjs 2>&1 | ForEach-Object { Add-Content -LiteralPath $log -Value $_ -Encoding utf8 }
} else {
  Log "  새로 해설할 이슈 없음 — 건너뜀(기존 해설 유지)"
}

# 6) 배포 (GitHub + Vercel, AI 아님)
Log "[6/6] 배포 push-feed"
& $node scripts/push-feed.mjs 2>&1 | ForEach-Object { Add-Content -LiteralPath $log -Value $_ -Encoding utf8 }

Warn-PreviousDeployFailure
Log "===== 파이프라인 끝 ====="
