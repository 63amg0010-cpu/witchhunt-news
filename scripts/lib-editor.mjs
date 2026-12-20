import { join } from 'node:path'
import { existsSync } from 'node:fs'
import { randomInt } from 'node:crypto'
import { data, readJson, saveJson } from './lib-files.mjs'
import { parseResults } from './lib-quality.mjs'
import { reviewed, reviewPrompt, screen } from './lib-review.mjs'

export const original = 'gpt-6.1-sol',
  candidate = 'gpt-6.3-astra',
  fallback = 'gpt-6.2-sol'
export const models = [original, candidate, fallback]
const idOf = (r) => r.eventId || r.id
const unavailable = new Set(['ai_missing', 'ai_login', 'ai_quota'])
function drafts(response, rows, issues, failures = new Map()) {
  try {
    return parseResults(response.raw, rows, issues, (id, reason) => failures.set(id, reason))
  } catch {
    for (const row of rows) failures.set(idOf(row), 'format')
    return new Map()
  }
}

// 첫 요약 묶음만 두 모델로 작성하고 작성 모델 정보를 제외한 채 검수한다.
// 적은 표본으로 장기 모델을 바꾸지 않고 해당 기사에서 검수를 통과한 더 높은 점수만 채택한다.
export function createEditor({ call, writePrompt, report, dir = data, now = Date.now() }) {
  const historyPath = join(dir, 'model-check.json')
  let previous = existsSync(historyPath) ? readJson(historyPath) : {}
  let compare = previous.candidate !== candidate || !(now - previous.at < 7 * 86400000)
  let active = models.includes(previous.active) ? previous.active : original
  report.model = active
  if (!compare && previous.comparison) report.comparison = previous.comparison
  report.aiCalls = 0
  report.reviewed = 0
  report.rejected = 0
  report.viewsDropped = 0
  report.screenedOut = 0
  return async function edit(rows, issues, timeout, feedback) {
    const failures = new Map()
    const rejected = (row) => (reason) => {
      failures.set(idOf(row), reason)
      return null
    }
    const end = Date.now() + timeout
    async function request(model, input) {
      const left = end - Date.now()
      if (left < 10000) return { raw: '', reason: 'ai_timeout' }
      report.aiCalls++
      return call(input, model, Math.min(left, issues ? 240000 : 155000))
    }
    const input = writePrompt(rows, issues, feedback)
    let main = await request(active, input)
    if (main.reason === 'ai_model' && !main.raw) {
      for (const other of [fallback, original, candidate].filter((m) => m !== active)) {
        const attempt = await request(other, input)
        if (attempt.raw && drafts(attempt, rows, issues).size) {
          active = other
          report.model = active
          previous = { ...previous, active }
          saveJson(historyPath, previous)
        }
        main = attempt
        if (attempt.raw || attempt.reason !== 'ai_model') break
      }
    }
    if (!main.raw) return main
    const baseline = drafts(main, rows, issues, failures)
    const comparisonModel = active === candidate ? fallback : candidate
    let versus = null
    if (
      compare &&
      !issues &&
      baseline.size &&
      (report.limitMinutes ?? 65) >= 50 &&
      end - Date.now() > 180000
    ) {
      compare = false
      const second = await request(comparisonModel, input)
      versus = drafts(second, rows, false)
      report.comparison = {
        at: now,
        baseline: active,
        model: comparisonModel,
        sample: rows.length,
        paired: 0,
        baselineWins: 0,
        candidateWins: 0,
        ties: 0,
        neither: 0,
        unavailable: !versus.size,
      }
    }
    const options = []
    for (const row of rows) {
      const id = idOf(row)
      const choices = [{ v: baseline.get(id), newer: false }]
      if (versus?.size) choices.push({ v: versus.get(id), newer: true })
      if (randomInt(2)) choices.reverse()
      for (const choice of choices) {
        const v = screen(row, choice.v, rejected(row))
        if (!v) {
          report.screenedOut++
          continue
        }
        if (choice.v.viewLeft && !v.viewLeft) report.viewsDropped++
        options.push({ row, v, key: 'k' + options.length, newer: choice.newer })
      }
    }
    if (!options.length) return { raw: '', reason: 'ai_quality', failures }
    // 원문은 기사마다 한 번만 전송한다.
    const packed = rows
      .map((row) => ({
        source: row,
        drafts: options.filter((x) => x.row === row).map((x) => ({ key: x.key, copy: x.v })),
      }))
      .filter((x) => x.drafts.length)
    const verdict = await request(active, reviewPrompt(packed))
    let checks
    try {
      checks = JSON.parse(
        verdict.raw
          .trim()
          .replace(/^```(?:json)?\s*/i, '')
          .replace(/\s*```$/, ''),
      )
    } catch {}
    if (
      !checks ||
      Array.isArray(checks) ||
      typeof checks !== 'object' ||
      !options.some((x) => checks[x.key])
    ) {
      const problem =
        unavailable.has(verdict.reason) || verdict.reason === 'ai_timeout' ? verdict.reason : 'verdict'
      for (const { row } of options) failures.set(idOf(row), problem)
      return { failures, raw: '', reason: problem === 'verdict' ? 'review_failed' : problem }
    }
    const selected = new Map()
    for (const row of rows) {
      let winner = null
      const scores = [0, 0]
      const variants = options.filter((x) => x.row === row)
      for (const { key, v, newer } of variants) {
        report.reviewed++
        const approved = reviewed(row, v, checks[key], rejected(row))
        if (!approved) {
          report.rejected++
          continue
        }
        if (v.viewLeft && !approved.viewLeft) report.viewsDropped++
        const score = checks[key].score
        scores[Number(newer)] = score
        if (!winner || score > winner.score || (score === winner.score && !newer))
          winner = { score, approved }
      }
      if (winner) selected.set(idOf(row), winner.approved)
      if (versus?.size) {
        const c = report.comparison
        if (!baseline.has(idOf(row)) || !versus.has(idOf(row))) continue
        c.paired++
        if (!winner) c.neither++
        else if (scores[0] === scores[1]) c.ties++
        else if (scores[1] > scores[0]) c.candidateWins++
        else c.baselineWins++
      }
    }
    if (versus !== null) saveJson(historyPath, { active, candidate, at: now, comparison: report.comparison })
    return {
      failures,
      raw: JSON.stringify(issues ? [...selected.values()] : Object.fromEntries(selected)),
      reason: 'ai_quality',
    }
  }
}
