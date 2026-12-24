import { join } from 'node:path'
import { existsSync, mkdirSync } from 'node:fs'
import { readJson, saveJson, repo } from './lib-files.mjs'
export const counters = [
  'requested',
  'summaries',
  'issueRequests',
  'issues',
  'bodyAttempts',
  'bodyMisses',
  'alternates',
  'viewPairs',
  'duplicates',
  'reviewed',
  'rejected',
  'screenedOut',
  'viewsDropped',
  'aiCalls',
  'repeatSkipped',
  'crossRequests',
  'crossAccepted',
  'issueTarget',
  'backupAccepted',
  'headlineRepairs',
  'headlineRecovered',
]
const whole = (n) => (Number.isSafeInteger(n) && n >= 0 ? n : 0)
const ratio = (n, total) => (total ? Math.round((n * 100) / total) : null)
export function daily(status, dir = join(repo, '.pipeline', 'quality')) {
  const date = new Date(Date.parse(status.finishedAt) + 9 * 3600000).toISOString().slice(0, 10)
  mkdirSync(dir, { recursive: true })
  const path = join(dir, date + '.json')
  const last = existsSync(path) ? readJson(path) : {}
  const result = { date, runs: whole(last.runs) + 1 }
  for (const k of ['ok', 'partial', 'failed']) result[k] = whole(last[k]) + Number(status.state === k)
  for (const k of counters) result[k] = whole(last[k]) + whole(status[k])
  result.bodyPct = ratio(result.bodyAttempts - result.bodyMisses, result.bodyAttempts)
  result.summaryPct = ratio(result.summaries, result.requested)
  result.reviewPct = ratio(result.reviewed - result.rejected, result.reviewed)
  result.issuePct = ratio(result.issues, result.issueRequests)
  result.issueGoalPct = ratio(result.issues, result.issueTarget)
  const c = status.coverage
  for (const [key, value] of Object.entries({
    headlines: c?.total,
    included: c?.included,
    coverageLow: Number(!!c?.checked && (!c.total || c.headlineSources < 2 || c.included / c.total < 0.7)),
    coverageUnavailable: Number(!!c?.checked && (!c.total || c.headlineSources < 2)),
    mismatches: status.rejections?.summaries?.mismatch,
    issueShort: Number(!!status.issueTarget && (status.issues || 0) < status.issueTarget),
  }))
    result[key] = whole(last[key]) + whole(value)
  result.coveragePct = ratio(result.included, result.headlines)
  result.liveRuns = whole(last.liveRuns) + Number(status.live === true)
  const metrics = ['lifeProposed', 'relatedProposed', 'lifeAccepted', 'relatedAccepted']
  for (const k of metrics) result[k] = whole(last[k]) + whole(status.context?.[k])
  result.contextFailures =
    whole(last.contextFailures) + Number(['failed', 'partial'].includes(status.context?.state))
  result.warnings = []
  if (result.contextFailures) result.warnings.push('생활 영향·관련 기사 처리 오류')
  if (status.live && status.categories) {
    const missing = Object.keys(status.categories).filter((c) => !status.categories[c])
    if (missing.length) result.warnings.push('빈 분야 ' + missing.join('·'))
  }
  if (result.failed) result.warnings.push('실패 회차 있음')
  if (result.partial) result.warnings.push('일부 작업 미완료')
  if (result.bodyPct !== null && result.bodyPct < 80) result.warnings.push('본문 수집률 80% 미만')
  if (result.summaryPct !== null && result.summaryPct < 90) result.warnings.push('요약 완료율 90% 미만')
  if (result.reviewPct !== null && result.reviewPct < 80) result.warnings.push('초안 검수 통과율 80% 미만')
  saveJson(path, result)
  return result
}

// 직전 최대 8회와 비교한다. 원문 식별자와 회차 이력은 노트북에만 보관한다.
export function trend(status, dir = join(repo, '.pipeline', 'quality')) {
  const path = join(dir, 'recent-runs.json')
  let history = []
  try {
    if (existsSync(path))
      history = readJson(path)
        .filter((x) => x.startedAt !== status.startedAt)
        .slice(-8)
  } catch {}
  const refs = (status.articleChecks || []).filter((a) => a.kind === 'summaries' && a.ref && a.reasons.length)
  const current = {
    startedAt: status.startedAt,
    requested: whole(status.requested),
    approved: whole(status.summaries),
    total: whole(status.coverage?.total),
    included: whole(status.coverage?.included),
    refs: refs.map((a) => a.ref + '|' + a.reasons.at(-1)),
    problems: status.problems || [],
  }
  const sum = (k) => history.reduce((n, r) => n + whole(r[k]), 0)
  const prior = new Set(history.flatMap((r) => r.refs))
  const change = (n, total, field, denom) =>
    total && sum(denom) ? ratio(n, total) - ratio(sum(field), sum(denom)) : null
  const result = {
    priorRuns: history.length,
    summaryChange: change(current.approved, current.requested, 'approved', 'requested'),
    coverageChange: change(current.included, current.total, 'included', 'total'),
    repeated: current.refs.filter((ref) => prior.has(ref)).length,
    recurringProblems: current.problems.filter(
      (p) => p !== '기사 품질 기준 미달' && history.some((r) => r.problems.includes(p)),
    ).length,
  }
  saveJson(path, [...history, current].slice(-8))
  return result
}
