import { articleChecks } from './lib-article-checks.mjs'
import { categories } from './lib-supply.mjs'
import { publicFailures } from './lib-diagnostics.mjs'
import { join } from 'node:path'
import { saveJson, repo, readJson } from './lib-files.mjs'
import { daily, trend, counters } from './lib-daily.mjs'
import { models } from './lib-editor.mjs'
import { git } from './lib-publish.mjs'

// 공개 저장소에는 정해진 상태 코드와 숫자만 기록한다. 예외 메시지와 실행 로그는 제외한다.
export const reasons = {
  worker_exit: '자동화가 완료 기록 전에 종료됨',
  short_schedule: '예약 제한시간이 너무 짧음',
  issue_shortfall: '이슈 해설 목표 미달',
  issues_deferred: '배포 시간을 확보하려고 새 해설 보류',
  ai_output: 'Codex 결과 저장 및 응답 수신 실패',
  vercel_access: 'Vercel 프로젝트 접근 거부',
  vercel_network: 'Vercel 연결 오류',
  vercel_build: 'Vercel 빌드 실패',
  vercel_rate: 'Vercel 요청 제한',
  vercel_timeout: 'Vercel 배포 시간 초과',
  vercel_cli: 'Vercel 명령 실행 실패',
  newer_live: '운영 사이트에 더 최신 자료가 있어 배포 보류',
  sync: '최신 코드 동기화 실패',
  news_changed: '원격 기사 또는 해설이 변경돼 덮어쓰기 보류',
  sync_busy: '원격 코드 연속 변경으로 이번 전송 보류',
  git_dirty: '작업 중인 Git 변경 확인 필요',
  collect: '기사 수집 실패',
  articles: '원문 수집 실패',
  no_body: '요약 가능한 본문 없음',
  ai_login: 'Codex 로그인 확인 필요',
  ai_missing: 'Codex 실행 파일 확인 필요',
  ai_model: '모델 사용 가능 여부 확인 필요',
  ai_quota: 'Codex 사용량 제한',
  ai_timeout: 'AI 시간 초과',
  ai_quality: '기사 품질 기준 미달',
  review_failed: '별도 AI 검수 응답 실패',
  ai_response: 'AI 응답 누락 또는 형식 오류',
  summaries: '요약 처리 실패',
  no_summary: '신규 요약 적용 실패',
  issues: '이슈 해설 실패',
  quality: '배포 전 검사 실패',
  too_few: '완성된 기사 20건 미만',
  github: 'GitHub 저장 실패',
  deploy: '배포 실행 실패',
  vercel_project: '운영 프로젝트 연결 확인 필요',
  vercel_login: 'Vercel 로그인 확인 필요',
  live_mismatch: '운영 사이트 반영 미확인',
  pipeline_timeout: '전체 작업 시간 초과',
  unknown: '실행 오류',
}
export function reasonFor(error, stage) {
  return Object.hasOwn(reasons, error.message)
    ? error.message
    : Object.hasOwn(reasons, stage)
      ? stage
      : 'unknown'
}
export function statusSnapshot(report) {
  const result = {
    startedAt: report.startedAt,
    finishedAt: new Date().toISOString(),
    state: report.state,
    stage: report.stage,
    github: !!report.github,
    live: !!report.live,
  }
  for (const k of [
    ...counters,
    'collected',
    'applied',
    'attempts',
    'issueAttempts',
    'ready',
    'published',
    'pending',
    'comparisons',
    'staleQuotesHeld',
    'duplicateBodies',
    'termsRemoved',
    'groupChecks',
    'groupRemoved',
    'groupPending',
    'groupCalls',
    'regrouped',
    'detached',
    'bodyMismatch',
    'sourceSwitches',
    'duplicateDrafts',
    'alternatePairs',
    'readerChecked',
    'readerHeld',
    'refreshRequested',
    'followupsUsed',
    'majorRewrites',
    'detailCount',
    'meanSummary',
    'meanBackground',
    'meanDetail',
    'issueTarget',
    'probeSize',
    'probePassed',
    'reviewRetries',
    'summaryExtras',
    'issueExtras',
    'next6',
    'next12',
  ]) {
    if (Number.isSafeInteger(report[k]) && report[k] >= 0) result[k] = report[k]
  }
  if (/^[0-9a-f]{40}$/.test(report.revision)) result.revision = report.revision
  const counts = (obj, keys) =>
    Object.fromEntries(
      keys.filter((k) => Number.isSafeInteger(obj[k]) && obj[k] >= 0).map((k) => [k, obj[k]]),
    )
  for (const key of ['candidates', 'categories'])
    if (report[key]) result[key] = counts(report[key], categories)
  if (report.coverage)
    result.coverage = counts(report.coverage, [
      'total',
      'included',
      'partial',
      'missing',
      'percent',
      'checked',
      'linkedOnly',
      'reviewHeld',
      'bodyUnavailable',
      'noCandidate',
      'notSelected',
      'headlineSources',
      'officialSources',
      'officialItems',
      'foreignSources',
      'foreignTopics',
      'searches',
    ])
  if (report.contrastStats)
    result.contrastStats = counts(report.contrastStats, [
      'noPair',
      'alreadyChecked',
      'limit',
      'missingBody',
      'sameBody',
    ])
  if (report.contrastDrafts)
    result.contrastDrafts = counts(report.contrastDrafts, [
      'articleFailed',
      'noDifference',
      'invalid',
      'sameEventFailed',
      'speakerOnly',
      'notDistinct',
      'proof',
      'approved',
    ])
  const ctx = report.diagnostics?.context || report.context
  if (['skipped', 'failed', 'checked', 'empty', 'partial'].includes(ctx?.state)) {
    result.context = {
      state: ctx.state,
      ...counts(ctx, [
        'eligible',
        'lifeRepeated',
        'lifeRetryTargets',
        'lifeRewritten',
        'lifeProposed',
        'relatedProposed',
        'lifeAccepted',
        'relatedAccepted',
        'life',
        'related',
      ]),
    }
    if (
      [
        'no_target',
        'blocked',
        'deadline',
        'draft',
        'review',
        'no_valid',
        'no_proposal',
        'ai_timeout',
        'ai_quota',
        'ai_login',
        'ai_model',
        'ai_output',
        'ai_missing',
      ].includes(ctx.reason)
    )
      result.context.reason = ctx.reason
  }
  if (['current', 'available', 'unknown'].includes(report.update)) result.update = report.update
  if (Number.isInteger(report.limitMinutes)) result.limitMinutes = report.limitMinutes
  if (Number.isFinite(Date.parse(result.startedAt)))
    result.elapsedSeconds = Math.max(
      0,
      Math.round((Date.parse(result.finishedAt) - Date.parse(result.startedAt)) / 1000),
    )
  if (report.recovered) result.recovered = true
  if (models.includes(report.model)) result.model = report.model
  const c = report.comparison
  if (c && models.includes(c.model)) {
    result.comparison = { model: c.model, unavailable: c.unavailable === true }
    if (models.includes(c.baseline)) result.comparison.baseline = c.baseline
    for (const key of ['at', 'sample', 'paired', 'baselineWins', 'candidateWins', 'ties', 'neither']) {
      if (Number.isSafeInteger(c[key])) result.comparison[key] = c[key]
    }
  }
  const checks = articleChecks(report.diagnostics, categories)
  if (checks.length) result.articleChecks = checks
  const rejected = publicFailures(report.diagnostics)
  if (Object.keys(rejected).length) result.rejections = rejected
  result.problems = [
    ...new Set(report.problems.filter((p) => Object.hasOwn(reasons, p)).map((p) => reasons[p])),
  ]
  return result
}
export function record(report) {
  const status = statusSnapshot(report)
  status.daily = daily(status)
  try {
    status.trend = trend(status)
  } catch {
    console.warn('이전 회차와의 비교를 건너뜁니다.')
  }
  // 설치 버전은 노트북 안에서만 보관한다.
  saveJson(join(repo, '.pipeline', 'status.json'), {
    ...status,
    uploaded: false,
    codexVersion: report.codexVersion,
    nodeVersion: process.version,
    diagnostics: report.diagnostics,
  })
  saveJson(join(repo, '.pipeline', 'progress.json'), {
    startedAt: status.startedAt,
    finishedAt: status.finishedAt,
    stage: status.stage,
    state: status.state,
  })
  console.log(JSON.stringify(status))
  upload(status)
  saveJson(join(repo, '.pipeline', 'status.json'), {
    ...status,
    uploaded: true,
    codexVersion: report.codexVersion,
    nodeVersion: process.version,
    diagnostics: report.diagnostics,
  })
}
function upload(status) {
  // 독립된 기록을 만들어 master에 불필요한 배포나 병합을 일으키지 않는다.
  const ref = 'refs/heads/automation-status'
  const parents = []
  if (git(['ls-remote', '--heads', 'origin', ref])) {
    git(['fetch', '--quiet', '--no-tags', 'origin', ref])
    parents.push('-p', git(['rev-parse', 'FETCH_HEAD']))
  }
  const blob = git(['hash-object', '-w', '--stdin'], JSON.stringify(status, null, 2) + '\n')
  const tree = git(['mktree'], `100644 blob ${blob}\tstatus.json\n`)
  const commit = git([
    '-c',
    'user.name=WitchHunt',
    '-c',
    'user.email=automation@users.noreply.github.com',
    'commit-tree',
    tree,
    ...parents,
    '-m',
    '자동화 상태',
  ])
  git(['push', 'origin', commit + ':' + ref])
}

// 동일 회차의 배포만 복구된 경우 원래 품질 집계는 그대로 두고 복구 사실을 별도로 기록한다.
export function recordRecovery(feed) {
  const path = join(repo, '.pipeline', 'status.json')
  const old = readJson(path)
  if (
    !['deploy', 'github'].includes(old.stage) ||
    old.live ||
    old.ready !== feed.events.length ||
    !(
      Date.parse(old.startedAt) <= Date.parse(feed.generatedAt) &&
      Date.parse(feed.generatedAt) <= Date.parse(old.finishedAt)
    )
  )
    return
  const local = {
    ...old,
    recovered: true,
    github: true,
    live: true,
    published: feed.events.length,
    recoveredAt: new Date().toISOString(),
    uploaded: false,
  }
  const problems = Object.entries(reasons)
    .filter(
      ([key, label]) =>
        old.problems.includes(label) &&
        !key.startsWith('vercel_') &&
        !['github', 'deploy', 'live_mismatch', 'pipeline_timeout', 'worker_exit'].includes(key),
    )
    .map(([key]) => key)
  local.state = problems.length ? 'partial' : 'ok'
  local.problems = problems.map((key) => reasons[key])
  saveJson(path, local)
  const safe = statusSnapshot({ ...local, problems })
  safe.finishedAt = old.finishedAt
  safe.recoveredAt = local.recoveredAt
  safe.elapsedSeconds = old.elapsedSeconds
  upload(safe)
  saveJson(path, { ...local, uploaded: true })
}
