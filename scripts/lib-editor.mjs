import { focus } from './lib-depth.mjs'
import { draftSchema } from './lib-draft-format.mjs'
import { updated, evidenceUnits } from './lib-copy.mjs'
import { patchPrompt, patchDraft, repairPlan, simplifyIssue } from './lib-repair.mjs'
import { join } from 'node:path'
import { existsSync } from 'node:fs'
import { randomInt } from 'node:crypto'
import { data, readJson, saveJson } from './lib-files.mjs'
import { parseResults, editorialNoise } from './lib-quality.mjs'
import { reviewed, reviewPrompt, screen } from './lib-review.mjs'

export const original = 'gpt-6.1-sol',
  candidate = 'gpt-6.3-astra',
  fallback = 'gpt-6.2-sol'
export const models = [original, candidate, fallback]
const idOf = (r) => r.eventId || r.id
const unavailable = new Set(['ai_missing', 'ai_login', 'ai_quota'])
function drafts(response, rows, issues, failures = new Map(), plans = new Map()) {
  try {
    return parseResults(response.raw, rows, issues, (id, reason, copy) => {
      failures.set(id, reason)
      if (reason === 'noise' && copy && updated(rows.find((row) => idOf(row) === id))) {
        const keys = Object.entries(evidenceUnits(copy))
          .filter(([, line]) => editorialNoise.test(line))
          .map(([key]) => key)
        const plan = repairPlan(copy, keys, reason)
        if (plan) plans.set(id, plan)
      }
    })
  } catch {
    for (const row of rows) failures.set(idOf(row), 'format')
    return new Map()
  }
}

// 첫 요약 묶음만 두 모델로 작성하고 작성 모델 정보를 제외한 채 검수한다.
// 적은 표본으로 장기 모델을 바꾸지 않고 해당 기사에서 검수를 통과한 더 높은 점수만 채택한다.
export function createEditor({ call, writePrompt, report, dir = data, now = Date.now(), verify = false }) {
  const historyPath = join(dir, 'model-check.json')
  let previous = existsSync(historyPath) ? readJson(historyPath) : {}
  let compare = !verify && (previous.candidate !== candidate || !(now - previous.at < 7 * 86400000))
  let active = models.includes(previous.active) ? previous.active : original
  report.model = active
  if (!compare && previous.comparison) report.comparison = previous.comparison
  // 회차 안에서 원문과 초안이 완전히 같고 명시적으로 반려됐으면 동일한 검수 결과를 쓴다.
  const rejectedCopies = new Map()
  let schemaSupported = true
  report.aiCalls = 0
  report.reviewed = 0
  report.rejected = 0
  report.viewsDropped = 0
  report.screenedOut = 0
  report.contrastDrafts = {
    articleFailed: 0,
    noDifference: 0,
    invalid: 0,
    sameEventFailed: 0,
    speakerOnly: 0,
    notDistinct: 0,
    proof: 0,
    approved: 0,
  }
  let crossUnavailable = false
  return async function edit(rows, issues, timeout, feedback, repairs = new Map(), repeated = false) {
    // 같은 내용이 두 차례 반려된 경우 마지막 작성 기회만 다른 모델에 준다. 검수와 기본 모델은 유지한다.
    const cross =
      repeated &&
      !verify &&
      !issues &&
      !crossUnavailable &&
      timeout >= 90000 &&
      (report.crossRequests || 0) < 4
    const secondary = active === candidate ? original : candidate
    const patching = rows.every((r) => repairs.has(idOf(r)))
    let recheckOnly = false
    if (issues && patching && rows.length === 1) {
      const row = rows[0],
        id = idOf(row),
        plan = repairs.get(id)
      const revised = simplifyIssue(row, plan)
      if (revised !== plan) {
        repairs = new Map(repairs)
        repairs.set(id, revised)
        recheckOnly = revised.keys.length === 0
        report.termsRemoved = (report.termsRemoved || 0) + plan.copy.terms.length - revised.copy.terms.length
      }
    }
    const plans = new Map()
    function parse(response, errors = new Map()) {
      if (!patching) return drafts(response, rows, issues, errors, plans)
      const found = new Map()
      let answer
      try {
        answer = JSON.parse(
          response.raw
            .trim()
            .replace(/^```(?:json)?\s*/i, '')
            .replace(/\s*```$/, ''),
        )
      } catch {}
      for (const row of rows) {
        const id = idOf(row),
          item = answer?.[id]
        if (item?.skip) {
          errors.set(id, ['mismatch', 'insufficient', 'uncertain'].includes(item.skip) ? item.skip : 'format')
          continue
        }
        const v = patchDraft(row, repairs.get(id), item?.patch)
        if (v) found.set(id, v)
        else errors.set(id, item ? 'patch' : 'missing')
      }
      return found
    }
    const failures = new Map()
    const rejected = (row, copy) => (reason, locations, details) => {
      if (updated(row) && Array.isArray(locations)) {
        const plan = repairPlan(copy, locations, reason, details)
        if (plan) plans.set(idOf(row), plan)
      }
      failures.set(idOf(row), reason)
      return null
    }
    const end = Date.now() + timeout
    const format = issues || patching ? undefined : draftSchema(rows)
    async function request(model, input, schema) {
      const left = end - Date.now()
      if (left < 10000) return { raw: '', reason: 'ai_timeout' }
      report.aiCalls++
      const result = await call(
        input,
        model,
        Math.min(left, issues ? 240000 : 155000),
        schemaSupported ? schema : undefined,
      )
      if (
        schemaSupported &&
        schema &&
        ['schema_unsupported', 'ai_response', 'ai_output'].includes(result.reason) &&
        !result.raw
      ) {
        schemaSupported = false
        return request(model, input)
      }
      return result
    }
    let baseline, input
    if (recheckOnly) {
      // 남은 항목을 모두 검사한다. 아래의 독립 검수까지 통과해야 채택한다.
      const row = rows[0],
        id = idOf(row)
      const checked = patchDraft(row, repairs.get(id), {})
      if (!checked) return { raw: '', reason: 'ai_quality', failures: new Map([[id, 'patch']]), plans }
      baseline = new Map([[id, checked]])
    } else {
      input = patching ? patchPrompt(rows, repairs) : writePrompt(rows, issues, feedback)
      let main
      if (cross) {
        report.crossRequests = (report.crossRequests || 0) + 1
        main = await request(secondary, input, format)
        if (!main.raw && main.reason === 'ai_model') {
          crossUnavailable = true
          main = null
        }
      }
      main ??= await request(active, input, format)
      if (!verify && main.reason === 'ai_model' && !main.raw) {
        for (const other of [fallback, original, candidate].filter((m) => m !== active)) {
          const attempt = await request(other, input, format)
          if (attempt.raw && parse(attempt).size) {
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
      baseline = parse(main, failures)
    }
    const comparisonModel = active === candidate ? fallback : candidate
    let versus = null
    if (
      compare &&
      !cross &&
      !patching &&
      !issues &&
      baseline.size &&
      (report.limitMinutes ?? 65) >= 50 &&
      end - Date.now() > 180000
    ) {
      compare = false
      const second = await request(comparisonModel, input, format)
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
        const v = screen(row, choice.v, rejected(row, choice.v))
        if (!v) {
          if (row.views) report.contrastDrafts.articleFailed++
          report.screenedOut++
          continue
        }
        if (row.views && !choice.v.viewLeft) report.contrastDrafts.noDifference++
        if (choice.v.viewLeft && !v.viewLeft) {
          report.viewsDropped++
          report.contrastDrafts.invalid++
        }
        options.push({ row, v, key: 'k' + options.length, newer: choice.newer })
      }
    }
    if (!options.length) return { raw: '', reason: 'ai_quality', failures, plans }
    // 원문은 기사마다 한 번만 전송한다.
    const packed = rows
      .map((row) => ({
        source: row.editorialVersion === 4 ? { ...row, focus: focus(row) } : row,
        drafts: options
          .filter((x) => x.row === row)
          .map((x) => ({ key: x.key, copy: x.v, ...(updated(row) ? { units: evidenceUnits(x.v) } : {}) })),
      }))
      .filter((x) => x.drafts.length)
    // 누락된 검수만 재요청한다. 명시적으로 반려한 판단은 다시 투표하지 않는다.
    const checks = Object.create(null)
    let reviewError
    const cacheKeys = new Map()
    let pending = packed
      .map(({ source, drafts }) => ({
        source,
        drafts: drafts.filter((d) => {
          if (source.editorialVersion !== 4) return true
          const fingerprint = JSON.stringify([source, d.copy])
          cacheKeys.set(d.key, fingerprint)
          if (!rejectedCopies.has(fingerprint)) return true
          report.duplicateDrafts = (report.duplicateDrafts || 0) + 1
          checks[d.key] = rejectedCopies.get(fingerprint)
          return false
        }),
      }))
      .filter((p) => p.drafts.length)
    for (let attempt = 0; attempt < 2 && pending.length; attempt++) {
      if (attempt) report.reviewRetries = (report.reviewRetries || 0) + 1
      const verdict = await request(active, reviewPrompt(pending))
      let parsed
      try {
        parsed = JSON.parse(
          verdict.raw
            .trim()
            .replace(/^```(?:json)?\s*/i, '')
            .replace(/\s*```$/, ''),
        )
      } catch {}
      const remaining = []
      for (const { source, drafts } of pending) {
        const missing = []
        for (const d of drafts) {
          const value = parsed?.[d.key]
          checks[d.key] = value
          const rejected =
            ['facts', 'people', 'numbers', 'context', 'readable', 'aligned', 'neutral'].some(
              (k) => value?.[k] === false,
            ) ||
            value?.fix?.length ||
            value?.score < 4
          if (rejected && cacheKeys.has(d.key)) rejectedCopies.set(cacheKeys.get(d.key), value)
          if (
            !rejected &&
            (!value ||
              !Number.isInteger(value.score) ||
              typeof value.quote !== 'string' ||
              ['facts', 'people', 'numbers', 'context', 'readable'].some(
                (k) => typeof value[k] !== 'boolean',
              ) ||
              (updated(source) &&
                (!Array.isArray(value.fix) ||
                  value.aligned !== true ||
                  value.neutral !== true ||
                  Object.keys(d.units).some((k) => !value.evidence?.[k]?.quote))))
          )
            missing.push(d)
        }
        if (missing.length) remaining.push({ source, drafts: missing })
      }
      pending = remaining
      if (unavailable.has(verdict.reason) || ['ai_model', 'ai_timeout'].includes(verdict.reason)) {
        reviewError = verdict.reason
        break
      }
      if (end - Date.now() < 15000) break
    }
    for (const { source, drafts } of pending) {
      if (source.views) report.contrastDrafts.articleFailed += drafts.length
      for (const d of drafts) delete checks[d.key]
      failures.set(idOf(source), reviewError || 'verdict')
      plans.delete(idOf(source))
    }
    if (!options.some((x) => checks[x.key])) {
      return { failures, plans, raw: '', reason: reviewError || 'review_failed' }
    }
    const selected = new Map()
    for (const row of rows) {
      let winner = null
      const scores = [0, 0]
      const variants = options.filter((x) => x.row === row)
      for (const { key, v, newer } of variants) {
        if (!checks[key]) continue
        report.reviewed++
        const approved = reviewed(row, v, checks[key], rejected(row, v))
        if (!approved) {
          if (row.views) report.contrastDrafts.articleFailed++
          report.rejected++
          continue
        }
        if (v.viewLeft && !approved.viewLeft) {
          report.viewsDropped++
          const verdict = checks[key]
          const reason =
            verdict.speakerOnly === true
              ? 'speakerOnly'
              : verdict.sameEvent === false
                ? 'sameEventFailed'
                : verdict.reportingDifference === false || verdict.contrast === false
                  ? 'notDistinct'
                  : 'proof'
          report.contrastDrafts[reason]++
        } else if (approved.viewLeft) report.contrastDrafts.approved++
        const score = checks[key].score
        scores[Number(newer)] = score
        if (!winner || score > winner.score || (score === winner.score && !newer))
          winner = { score, approved }
      }
      if (winner) {
        selected.set(idOf(row), winner.approved)
        if (cross && !crossUnavailable) report.crossAccepted = (report.crossAccepted || 0) + 1
      }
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
      plans,
      raw: JSON.stringify(issues ? [...selected.values()] : Object.fromEntries(selected)),
      reason: reviewError || (pending.length ? 'review_failed' : 'ai_quality'),
    }
  }
}
