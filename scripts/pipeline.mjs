import { memory, seedMemory } from './lib-memory.mjs'
import { sourceInfo } from './lib-article-checks.mjs'
import { sourceSwitcher } from './lib-backup.mjs'
import { improvedCoverage, covered, auditCoverage, coverageWarning } from './lib-coverage.mjs'
import { editionStats } from './lib-depth.mjs'
import { needsRewrite, hold, inspectEdition } from './lib-edition.mjs'
import { delivered } from './lib-monitor.mjs'
import { refill, supply, categoryCounts } from './lib-supply.mjs'
import { allowance, editingBy, minute, workerStop } from './lib-budget.mjs'
import { checkUpdate } from './lib-codex.mjs'
import { join } from 'node:path'
import { existsSync } from 'node:fs'
import { repo, data, readJson, saveJson } from './lib-files.mjs'
import { enrich } from './lib-context.mjs'
import { generate, editor, codexVersion, callCodex } from './lib-ai.mjs'
import { isPublishable } from './lib-quality.mjs'
import { publish, retryDeployment, publication, git } from './lib-publish.mjs'
import { record, reasonFor, statusSnapshot } from './lib-status.mjs'
import { run } from './lib-process.mjs'

if (!process.env.WITCHHUNT_WORK || data === repo) throw Error('run-pipeline.ps1을 통해 실행하세요.')
const report = {
  revision: process.env.WITCHHUNT_BASE,
  startedAt: process.env.WITCHHUNT_STARTED || new Date().toISOString(),
  limitMinutes: Number(process.env.WITCHHUNT_BUDGET),
  stage: 'collect',
  state: 'failed',
  problems: [],
}
const input = (file) => readJson(join(data, file))
const feedFile = 'public/feed.json',
  issuesFile = 'public/issues.json'

function progress(stage) {
  report.stage = stage
  saveJson(join(repo, '.pipeline', 'progress.json'), {
    startedAt: report.startedAt,
    stage,
    state: 'running',
    updatedAt: new Date().toISOString(),
    limitMinutes: report.limitMinutes,
  })
}
async function step(script, timeout = 600000) {
  const end = script.startsWith('apply-') ? editingBy + minute : editingBy
  timeout = allowance(end, timeout)
  const result = await run(process.execPath, ['scripts/' + script + '.mjs'], {
    timeout,
    env: { ...process.env, WITCHHUNT_STEP_END: String(Date.now() + timeout - 5000) },
  })
  console.log(result.output)
  if (result.expired || result.code !== 0) throw Error(report.stage)
}

function prepare() {
  for (const file of [feedFile, issuesFile]) {
    const paths = [join(data, file)]
    if (file === feedFile) paths.push(join(repo, '_feed_pending.json'))
    paths.push(join(repo, file))
    const candidates = paths
      .filter((p) => existsSync(p))
      .map(readJson)
      .sort((a, b) => Date.parse(b.generatedAt) - Date.parse(a.generatedAt))
    // 이전 실행기에서 임시로 만든 미검수 해설은 가져오지 않는다. 기존 공개 해설은 보존한다.
    if (file === issuesFile) {
      const current = JSON.parse(git(['show', 'HEAD:' + issuesFile]))
      const existing = new Set(current.issues.map((x) => x.createdAt + '|' + x.title))
      const kept = candidates[0].issues.filter(
        (i) => i.reviewVersion === 2 || existing.has(i.createdAt + '|' + i.title),
      )
      if (kept.length !== candidates[0].issues.length) candidates[0] = current
    }
    saveJson(join(data, file), candidates[0])
  }
}

let plan,
  auditRows = [],
  stages = {}
function measure(events, complete = false) {
  const audit = auditCoverage(plan, events, auditRows, report.diagnostics?.summaries, stages, complete)
  saveJson(join(data, 'coverage.json'), { generatedAt: plan.generatedAt, ...audit, excluded: plan.excluded })
  report.coverage = audit.stats
  const warning = coverageWarning(report.coverage)
  if (warning) console.warn(warning)
}

async function work() {
  progress('collect')
  prepare()
  const last = join(repo, '.pipeline', 'status.json')
  try {
    if (existsSync(last)) seedMemory(data, readJson(last))
  } catch {
    console.warn('직전 보류 이력 확인 불가')
  }
  const short = report.limitMinutes < 50
  const askAI = editor(report)
  process.env.WITCHHUNT_GROUP_MODEL = report.model
  await step('build-feed', (short ? 5 : 9) * minute)
  plan = input('coverage-plan.json')
  report.codexVersion = await codexVersion()
  const check = await checkUpdate(report.codexVersion)
  report.update = check.state
  Object.assign(report, input('duplicate-counts.json'))
  report.aiCalls += report.groupCalls || 0
  // 이전 방식으로 작성한 항목도 새 검수 절차를 통과할 때까지 공개 대상에서 뺀다.
  const collected = input(feedFile)
  const events = collected.events
  report.refreshRequested = 0
  for (const event of events) {
    if (event.reviewVersion !== 2) hold(event)
    else if (needsRewrite(event)) {
      report.refreshRequested++
      hold(event)
    }
  }
  saveJson(join(data, feedFile), collected)
  report.collected = events.length
  report.candidates = categoryCounts(events)
  Object.assign(report, supply(events))
  progress('articles')
  await step('dump-articles', (short ? 5 : 9) * minute)
  Object.assign(report, input('body-counts.json'))
  stages = input('body-stages.json')
  const rows = input('_articles.json')
  auditRows = rows
  report.requested = rows.length
  const initial = rows.length
  const needs = new Set(events.filter((e) => !isPublishable(e)).map((e) => e.id))
  if (needs.size && !rows.some((r) => needs.has(r.id))) throw Error('no_body')
  progress('summaries')
  const prior = memory()
  const ai = await generate(rows, false, {
    prior,
    askAI,
    report,
    extend: refill(
      events,
      input('article-reserve.json'),
      Date.now(),
      (i, e) => plan.headlines?.[i] && covered(plan.headlines[i], e),
      rows.filter((r) => needs.has(r.id)).length,
    ),
    switchSource: sourceSwitcher(events, rows, report, undefined, prior),
  })
  function saveHistory(final = false) {
    const declined = new Map(report.diagnostics.summaries.map((d) => [d.position, d.reasons.at(-1)]))
    for (const [i, r] of rows.entries()) {
      if (declined.has(i + 1) ? !declined.get(i + 1) || final : !final) continue
      prior.track(r, declined.get(i + 1))
    }
    prior.save()
  }
  saveHistory()
  report.summaries = ai.count
  report.attempts = ai.attempts
  if (ai.reason) report.problems.push(ai.reason)
  if (rows.length && !ai.count) throw Error('no_summary')
  if (ai.count) await step('apply-summaries')
  const feed = input(feedFile)
  report.applied = feed.summarizedAt
    ? feed.events.filter((e) => e.summarizedAt === feed.summarizedAt && e.reviewVersion === 2).length
    : 0
  if (report.applied !== ai.count) throw Error('review_failed')
  const proof = input('_summaries.json')
  const edition = inspectEdition(feed, rows, proof)
  const previous = new Map(
    events.filter((e) => e.reviewVersion === 2 && isPublishable(e)).map((e) => [e.id, e]),
  )
  for (const r of rows.filter((r) => r.revisit)) {
    const event = feed.events.find((e) => e.id === r.id)
    if (!event || !proof[r.id] || !previous.has(r.id) || edition.findings.some((f) => f.event === event))
      continue
    if (!improvedCoverage(plan.headlines, previous.get(r.id), event, r.headlineSlots))
      edition.findings.push({ event, fresh: true, reasons: ['coverage'] })
  }
  report.readerChecked = edition.checked
  report.readerHeld = edition.findings.length
  if (edition.findings.length) {
    for (const { event, fresh, reasons } of edition.findings) {
      const index = rows.findIndex((r) => r.id === event.id)
      if (fresh) {
        prior.track(rows[index], reasons[0])
        report.applied--
        report.summaries--
      }
      report.diagnostics.summaries.push({
        position: index + 1,
        reasons,
        ...sourceInfo(rows[index] || { sourceUrl: event.summarySourceUrl, category: event.category }),
      })
      if (fresh && previous.has(event.id)) feed.events[feed.events.indexOf(event)] = previous.get(event.id)
      else hold(event)
    }
    prior.save()
    report.problems.push('ai_quality')
    saveJson(join(data, feedFile), feed)
    if (rows.length && !report.applied) throw Error('no_summary')
  }
  saveHistory(true)
  const appliedIds = new Set(
    feed.events.filter((e) => report.applied && e.summarizedAt === feed.summarizedAt).map((e) => e.id),
  )
  report.headlineRecovered = rows.filter((r) => r.revisit && appliedIds.has(r.id)).length
  report.backupAccepted = rows.slice(initial).filter((r) => appliedIds.has(r.id)).length
  try {
    measure(feed.events, true)
  } catch {
    console.warn('주요뉴스 대조에 실패해 검수한 기사만 발행합니다.')
    report.coverage = { checked: 1, total: 0, headlineSources: 0 }
  }
  Object.assign(report, supply(feed.events))
  report.ready = feed.events.filter(isPublishable).length
  Object.assign(report, editionStats(feed.events, feed.summarizedAt))
  report.comparisons = feed.events.filter((e) => isPublishable(e) && e.views).length
  report.pending = feed.events.length - report.ready
  if (needs.size && !feed.events.some((e) => needs.has(e.id) && isPublishable(e))) throw Error('no_summary')
  progress('quality')
  publication(feed)

  // 해설은 선택 단계다. 실패해도 이미 검증한 뉴스는 배포하고 이전 해설은 유지한다.
  if (editingBy - Date.now() < 3 * minute) {
    report.problems.push('issues_deferred')
  } else if (!['ai_login', 'ai_missing', 'ai_model', 'ai_quota', 'ai_timeout'].includes(ai.reason)) {
    progress('issues')
    try {
      await step('build-issues', Math.min(3 * minute, editingBy - Date.now() - 2 * minute))
      const issues = input('_issue_in.json')
      report.issueTarget = 2
      report.issueRequests = issues.length
      const backups = input('issue-reserve.json')
      const result = await generate(issues, true, { askAI, report, extend: () => backups.splice(0, 1) })
      report.issueAttempts = result.attempts
      report.issues = 0
      if (result.reason) report.problems.push(result.reason)
      if (result.count) {
        const prior = new Set(input(issuesFile).issues.map((x) => x.createdAt + '|' + x.title))
        await step('apply-issues')
        report.issues = input(issuesFile).issues.filter((x) => !prior.has(x.createdAt + '|' + x.title)).length
      }
      if (report.issueRequests && report.issues < report.issueTarget && !result.reason)
        report.problems.push('issue_shortfall')
    } catch (error) {
      report.problems.push(reasonFor(error, 'issues'))
    }
  }
  progress('quality')
  const ready = publication(feed).events
  const blocked = report.problems.some((p) =>
    ['ai_login', 'ai_missing', 'ai_model', 'ai_quota', 'ai_timeout'].includes(p),
  )
  const fresh = new Set(
    ready.filter((e) => e.summarizedAt === feed.summarizedAt && report.applied).map((e) => e.id),
  )
  const state = await enrich(ready, fresh, callCodex, report, blocked ? 0 : editingBy - 15000, rows)
  report.diagnostics.context = {
    ...report.contextMetrics,
    state,
    related: ready.filter((e) => e.related?.length).length,
    life: ready.filter((e) => e.life?.length).length,
  }
  saveJson(join(data, feedFile), feed)
  const final = inspectEdition(input(feedFile), rows, proof)
  if (final.findings.length || final.checked !== ready.length) throw Error('review_failed')
  report.readerChecked = final.checked
  await publish(report, progress)
  report.state = report.problems.length ? 'partial' : 'ok'
}

try {
  await work()
} catch (error) {
  report.problems.push(reasonFor(error, report.stage))
  if (plan && !report.coverage) {
    try {
      measure(input(feedFile).events)
    } catch {
      console.warn('미완료 회차 대조 기록 실패')
    }
  }
  // 새 기사 작업에 문제가 있어도 지난번에 GitHub까지만 올라간 검증본은 재배포할 수 있다.
  const marker = join(repo, '_deploy_failed.json')
  if (
    workerStop - Date.now() > 6 * minute &&
    !['deploy', 'github'].includes(report.stage) &&
    existsSync(marker)
  ) {
    try {
      report.recovered = await retryDeployment()
      if (report.recovered) console.log('직전 검증본 배포 복구')
    } catch (e) {
      report.problems.push(reasonFor(e, 'deploy'))
    }
  }
}
try {
  record(report)
} catch {
  console.error('원격 상태 전송 실패')
  process.exitCode = 1
}
if (report.state !== 'ok' && !delivered(statusSnapshot(report))) process.exitCode = 1
