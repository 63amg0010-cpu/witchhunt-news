// 수동 실행 및 구버전 PowerShell에서 처음 업데이트를 받는 회차용.
import { join } from 'node:path'
import { mkdirSync } from 'node:fs'
import { publish } from './lib-publish.mjs'
import { repo, readJson } from './lib-files.mjs'
import { record, reasonFor } from './lib-status.mjs'
import { isPublishable } from './lib-quality.mjs'

const report = { startedAt: new Date().toISOString(), stage: 'quality', state: 'failed', problems: [] }
try {
  const feed = readJson(join(repo, 'public/feed.json'))
  report.collected = feed.events.length
  report.ready = feed.events.filter(isPublishable).length
  report.pending = report.collected - report.ready
  report.summaries = feed.summarizedAt
    ? feed.events.filter((e) => e.summarizedAt === feed.summarizedAt && isPublishable(e)).length
    : 0
  if (report.pending && !report.summaries) report.problems.push('no_summary')
  await publish(report)
  report.state = 'ok'
  console.log('뉴스와 해설 운영 사이트 반영 확인')
} catch (e) {
  report.problems.push(reasonFor(e, report.stage))
  console.error('배포 중단', report.stage)
  process.exitCode = 1
}
if (process.platform === 'win32') {
  mkdirSync(join(repo, '.pipeline'), { recursive: true })
  try {
    record(report)
  } catch {
    console.error('원격 상태 전송 실패')
    process.exitCode = 1
  }
}
