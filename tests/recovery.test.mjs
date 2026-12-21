import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { draftSchema, targetCount } from '../scripts/lib-draft-format.mjs'
import { prompt, generate } from '../scripts/lib-ai.mjs'
import { createEditor } from '../scripts/lib-editor.mjs'
import { screen } from '../scripts/lib-review.mjs'
import { validateResult } from '../scripts/lib-quality.mjs'
import { assess } from '../scripts/lib-monitor.mjs'
import { readJson } from '../scripts/lib-files.mjs'
const summary = [
  '시의회가 공원 조성 예산을 승인했다.',
  '시는 주민들의 의견을 들었다.',
  '공사는 8월에 시작한다.',
]
const background = '주민들은 공원이 멀어 어려움을 겪었다.'
const item = { headline: '시의회, 공원 조성 예산 승인', summary, background, category: '사회', importance: 8 }
const row = {
  id: 'a',
  text: (summary.join(' ') + ' ' + background + ' ').repeat(16),
  title: item.headline,
  category: '사회',
  editorialVersion: 3,
}
const reply = (v) => ({ raw: JSON.stringify(v) })
const approve = (d) => ({
  facts: true,
  people: true,
  numbers: true,
  context: true,
  readable: true,
  aligned: true,
  neutral: true,
  fix: [],
  score: 4,
  quote: summary[0],
  evidence: Object.fromEntries(
    Object.entries(d.units).map(([k, v]) => [
      k,
      { source: 'text', quote: k === 'headline.0' ? summary[0] : v },
    ]),
  ),
})
function setup(t, call) {
  const dir = mkdtempSync(join(tmpdir(), 'wh-recovery-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const report = { limitMinutes: 35 }
  return { dir, report, askAI: createEditor({ dir, report, call, writePrompt: prompt }) }
}
test('단신과 중간 기사 및 긴 기사의 요청 양식이 모든 중요도에서 실제 검사 범위와 일치한다', () => {
  for (const [length, n] of [
    [350, 1],
    [450, 1],
    [451, 2],
    [1000, 2],
    [1001, 3],
  ]) {
    const r = { ...row, text: row.text.slice(0, length) }
    assert.equal(targetCount(r), n)
    const f = draftSchema([r])
    assert.deepEqual(f.required, ['a'])
    assert.equal(f.properties.a.anyOf[0].properties.summary.maxItems, n)
    assert.equal(f.properties.a.anyOf[0].properties.summary.minItems, n)
    assert.equal(JSON.parse(prompt([r], false).split('\n').at(-1))[0].summaryCount, n)
    for (const importance of [1, 7, 8, 10]) {
      const v = validateResult(r, { ...item, summary: summary.slice(0, n), importance })
      assert.equal(screen(r, v).summary, summary.slice(0, n).join(' '))
    }
  }
})
test('배열의 모든 문장을 검사하며 형식·잘림·끝맺음·문장 수를 구별하고 날짜 오류를 차단한다', () => {
  function check(changes) {
    let reason
    const fail = (r) => {
      reason = r
      return null
    }
    screen(row, validateResult(row, { ...item, ...changes }, fail), fail)
    return reason
  }
  assert.equal(check({ summary: [summary[0], null] }), 'summary_type')
  assert.equal(check({ summary: ['공사는…', ...summary] }), 'summary_invalid')
  assert.equal(check({ summary: ['공사는', ...summary] }), 'summary_end')
  assert.equal(check({ summary: summary.slice(0, 2) }), 'summary_short')
  assert.equal(check({ summary: [...summary, ...summary] }), 'summary_long')
  assert.equal(check({ background: {} }), 'background_type')
  assert.equal(check({ summary: [summary[0], summary[1], '공사는 9월에 시작한다.'] }), 'date')
  assert.equal(check({ summary: summary.join('') }), undefined)
  assert.equal(check({ summary: summary.join(' ') }), undefined)
})
test('20건 중 16건이 계속 형식 오류여도 해당 건만 재요청하고 실제 검수에서 탈락한 건은 발행하지 않는다', async (t) => {
  const counts = new Map()
  const rows = Array.from({ length: 20 }, (_, i) => ({ ...row, id: String(i + 1) }))
  const opts = setup(t, async (input, model, timeout, schema) => {
    const group = JSON.parse(input.split('\n').at(-1))
    if (group[0].drafts) {
      assert.equal(schema, undefined)
      return reply(
        Object.fromEntries(
          group.flatMap((r) =>
            r.drafts.map((d) => [d.key, { ...approve(d), context: r.source.id !== '20' }]),
          ),
        ),
      )
    }
    return reply(
      Object.fromEntries(
        group.map((r) => {
          assert.ok(schema.required.includes(r.id))
          const n = 1 + (counts.get(r.id) || 0)
          counts.set(r.id, n)
          return [r.id, Number(r.id) <= 16 && n <= 2 ? { ...item, summary: summary.slice(0, 2) } : item]
        }),
      ),
    )
  })
  const result = await generate(rows, false, opts)
  assert.equal(result.count, 19)
  assert.equal(counts.get('17'), 1)
  assert.equal(counts.get('1'), 3)
  assert.equal(opts.report.diagnostics.recovered.summaries.length, 16)
  assert.deepEqual(opts.report.diagnostics.summaries, [{ position: 20, reasons: ['context', 'context'] }])
  const saved = readJson(join(opts.dir, '_summaries.json'))
  assert.equal(saved['1'].summary, summary.join(' '))
  assert.equal(saved['20'], undefined)
})
test('양식 미지원은 한 번만 일반 JSON으로 전환하고 로그인·한도 오류는 중단한다', async (t) => {
  for (const reason of ['schema_unsupported', 'ai_login', 'ai_quota']) {
    const calls = []
    const opts = setup(t, async (input, model, timeout, schema) => {
      calls.push(!!schema)
      if (schema) return { raw: '', reason }
      const [task] = JSON.parse(input.split('\n').at(-1))
      if (task.drafts) return reply({ k0: approve(task.drafts[0]) })
      return reply({ a: { ...item, summary: summary.join(' ') } })
    })
    const r = await generate([row], false, opts)
    assert.equal(r.count, Number(reason === 'schema_unsupported'))
    assert.deepEqual(calls, reason === 'schema_unsupported' ? [true, false, false] : [true])
  }
})
test('요약 0건으로 멈춘 경우 배포 장애가 따로 발생한 것처럼 알리지 않는다', () => {
  const record = {
    state: 'failed',
    stage: 'summaries',
    startedAt: '2026-12-21T03:05:04Z',
    requested: 20,
    summaries: 0,
    github: false,
    live: false,
    problems: ['기사 품질 기준 미달', '신규 요약 적용 실패'],
    rejections: { summaries: { summary: 16, coverage: 2, evidence: 1, headline: 1 } },
  }
  const { flags } = assess(record, null, Date.parse('2026-12-21T04:30:00Z'))
  assert.match(flags[0], /0\/20건/)
  assert.match(flags.join(), /16건/)
  assert.doesNotMatch(flags.join(), /GitHub|운영 반영 미확인|요약 누락/)
  assert.match(
    assess({ ...record, stage: 'github' }, null, Date.parse('2026-12-21T04:30:00Z')).flags.join(),
    /GitHub/,
  )
})

test('검수 누락과 근거 누락은 초안 보존 후 해당 키만 다시 확인한다', async (t) => {
  for (const kind of ['missing', 'evidence']) {
    let drafts = 0,
      reviews = 0
    const opts = setup(t, async (input) => {
      const rows = JSON.parse(input.split('\n').at(-1))
      if (!rows[0].drafts) {
        drafts++
        return reply({ a: item, b: item })
      }
      reviews++
      if (reviews === 1)
        return reply({
          k0: approve(rows[0].drafts[0]),
          ...(kind === 'missing' ? {} : { k1: { ...approve(rows[1].drafts[0]), evidence: {} } }),
        })
      assert.deepEqual(
        rows.map((r) => r.source.id),
        ['b'],
      )
      assert.equal(rows[0].drafts[0].key, 'k1')
      return reply({ k1: approve(rows[0].drafts[0]) })
    })
    assert.equal((await generate([row, { ...row, id: 'b' }], false, opts)).count, 2)
    assert.deepEqual([drafts, reviews, opts.report.reviewRetries], [1, 2, 1])
  }
})
test('검수가 계속 비어도 초안부터 다시 쓰지 않고 미검수 결과를 폐기한다', async (t) => {
  let calls = 0
  const opts = setup(t, async () => reply(++calls === 1 ? { a: item } : {}))
  const result = await generate([row], false, opts)
  assert.equal(result.count, 0)
  assert.equal(calls, 3)
  assert.deepEqual(readJson(join(opts.dir, '_summaries.json')), {})
})
test('실제 소량 검사와 보충 기사는 하나의 검수 기록에 저장하고 승인 건을 다시 쓰지 않는다', async (t) => {
  const groups = []
  const opts = setup(t, async (input) => {
    const rows = JSON.parse(input.split('\n').at(-1))
    if (rows[0].drafts)
      return reply(Object.fromEntries(rows.map((r) => [r.drafts[0].key, approve(r.drafts[0])])))
    groups.push(rows.map((r) => r.id))
    return reply(Object.fromEntries(rows.map((r) => [r.id, r.id === 'b' ? { skip: 'insufficient' } : item])))
  })
  const rows = ['a', 'b', 'c'].map((id) => ({ ...row, id }))
  const result = await generate(rows, false, {
    ...opts,
    extend: (accepted) => (accepted.size < 3 ? [{ ...row, id: 'd' }] : []),
  })
  assert.equal(result.count, 3)
  assert.deepEqual(groups, [['a', 'b'], ['c'], ['d']])
  assert.deepEqual([opts.report.probePassed, opts.report.requested, opts.report.summaryExtras], [1, 4, 1])
  assert.deepEqual(Object.keys(readJson(join(opts.dir, '_summaries.json'))), ['a', 'c', 'd'])
  assert.equal(readJson(join(opts.dir, '_articles.json')).length, 4)
})
test('인증 문제, 반복 누락과 마감 시 보충 작업을 진행하지 않는다', async (t) => {
  for (const kind of ['ai_login', 'missing', 'deadline']) {
    let count = 0
    const opts = setup(t, async () => {
      count++
      return kind === 'ai_login' ? { raw: '', reason: kind } : reply({})
    })
    const rows = Array.from({ length: 20 }, (_, i) => ({ ...row, id: String(i) }))
    const result = await generate(rows, false, {
      ...opts,
      until: kind === 'deadline' ? 0 : Infinity,
      extend: () => assert.fail(),
    })
    assert.equal(result.count, 0)
    assert.equal(count, kind === 'deadline' ? 0 : kind === 'ai_login' ? 1 : 3)
  }
})
