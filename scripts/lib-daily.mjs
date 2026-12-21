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
