import { join } from 'node:path'
import { existsSync, rmSync } from 'node:fs'
import { repo, data, readJson, saveJson } from './lib-files.mjs'
import { generate, editor, codexVersion } from './lib-ai.mjs'
import { isPublishable } from './lib-quality.mjs'
import { publish, deploy, publication, git } from './lib-publish.mjs'
import { record, reasonFor } from './lib-status.mjs'
import { run } from './lib-process.mjs'

if (!process.env.WITCHHUNT_WORK || data === repo) throw Error('run-pipeline.ps1을 통해 실행하세요.')
const report = { startedAt: new Date().toISOString(), stage: 'collect', state: 'failed', problems: [] }
const input = (file) => readJson(join(data, file))
const feedFile = 'public/feed.json',
  issuesFile = 'public/issues.json'

async function step(script, timeout = 600000) {
  const result = await run(process.execPath, ['scripts/' + script + '.mjs'], { timeout })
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

async function work() {
  prepare()
  await step('build-feed', 900000)
  report.codexVersion = await codexVersion()
  const askAI = editor(report)
  Object.assign(report, input('duplicate-counts.json'))
  // 이전 방식으로 작성한 항목도 새 검수 절차를 통과할 때까지 공개 대상에서 뺀다.
  const collected = input(feedFile)
  const events = collected.events
  for (const event of events) {
    if (event.reviewVersion !== 2) {
      delete event.background
      delete event.views
      delete event.summarizedAt
    }
  }
  saveJson(join(data, feedFile), collected)
  report.collected = events.length
  report.stage = 'articles'
  await step('dump-articles', 720000)
  Object.assign(report, input('body-counts.json'))
  const rows = input('_articles.json')
  report.requested = rows.length
  const needs = new Set(events.filter((e) => !isPublishable(e)).map((e) => e.id))
  if (needs.size && !rows.some((r) => needs.has(r.id))) throw Error('no_body')
  report.stage = 'summaries'
  const ai = await generate(rows, false, { askAI })
  report.summaries = ai.count
  report.attempts = ai.attempts
  if (ai.reason) report.problems.push(ai.reason)
  if (rows.length && !ai.count) throw Error('no_summary')
  if (ai.count) await step('apply-summaries')
  const feed = input(feedFile)
  report.ready = feed.events.filter(isPublishable).length
  report.comparisons = feed.events.filter((e) => isPublishable(e) && e.views).length
  report.pending = feed.events.length - report.ready
  if (needs.size && !feed.events.some((e) => needs.has(e.id) && isPublishable(e))) throw Error('no_summary')
  report.stage = 'quality'
  publication(feed)

  // 해설은 선택 단계다. 실패해도 이미 검증한 뉴스는 배포하고 이전 해설은 유지한다.
  if (!['ai_login', 'ai_missing', 'ai_model', 'ai_quota', 'ai_timeout'].includes(ai.reason)) {
    report.stage = 'issues'
    try {
      await step('build-issues')
      const issues = input('_issue_in.json')
      report.issueRequests = issues.length
      const result = await generate(issues, true, { askAI })
      report.issues = result.count
      if (result.reason) report.problems.push(result.reason)
      if (result.count) await step('apply-issues')
    } catch (error) {
      report.problems.push(reasonFor(error, 'issues'))
    }
  }
  report.stage = 'quality'
  await publish(report)
  report.state = report.problems.length ? 'partial' : 'ok'
}

try {
  await work()
} catch (error) {
  report.problems.push(reasonFor(error, report.stage))
  // 새 기사 작업에 문제가 있어도 지난번에 GitHub까지만 올라간 검증본은 재배포할 수 있다.
  const marker = join(repo, '_deploy_failed.json')
  if (!['deploy', 'github'].includes(report.stage) && existsSync(marker)) {
    try {
      const feed = JSON.parse(git(['show', 'HEAD:' + feedFile]))
      if (
        readJson(marker).expectedGeneratedAt === feed.generatedAt &&
        publication(feed).events.length === feed.events.length
      ) {
        await deploy(feed, JSON.parse(git(['show', 'HEAD:' + issuesFile])))
        rmSync(marker, { force: true })
        console.log('직전 검증본 배포 복구')
      }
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
if (report.state !== 'ok') process.exitCode = 1
