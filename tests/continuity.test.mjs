import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtempSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { assess, heartbeat } from '../scripts/lib-monitor.mjs'
import { statusSnapshot } from '../scripts/lib-status.mjs'
import { supply, prioritize, refill, issueStrength } from '../scripts/lib-supply.mjs'
import { formatDates, groundedNumbers } from '../scripts/lib-dates.mjs'
import { matchesTitle } from '../scripts/lib-copy.mjs'
import { samples, verifyProduction } from '../scripts/lib-verify.mjs'
import { targetCount } from '../scripts/lib-draft-format.mjs'
const startedAt = '2026-12-21T03:05:04Z'
const now = Date.parse('2026-12-21T04:47:00Z')
const good = {
  startedAt,
  finishedAt: '2026-12-21T03:17:00Z',
  state: 'partial',
  problems: ['기사 품질 기준 미달'],
  github: true,
  live: true,
  requested: 20,
  summaries: 19,
  rejections: { summaries: { insufficient: 1 } },
}
test('외부 감시는 정상 및 실패 완료를 구분 없이 인식하고 누락·미래·중간 상태를 거부한다', () => {
  assert.ok(heartbeat(good, now))
  assert.ok(heartbeat({ ...good, state: 'failed' }, now))
  assert.ok(heartbeat(good, now + 5 * 3600000))
  assert.ok(!heartbeat(good, now + 6 * 3600000))
  assert.ok(!heartbeat({ ...good, finishedAt: '2026-12-21T05:10:00Z' }, now))
  assert.ok(!heartbeat({ ...good, state: 'running' }, now))
  assert.ok(!heartbeat(null, now))
})
test('정상 반영 소수 보류는 일일 기록, 장애와 낮은 완료율은 경고, 수집 실패는 단일 원인', () => {
  const flags = (v) => assess({ ...good, ...v }, null, now).flags
  assert.deepEqual(flags({}), [])
  assert.deepEqual(flags({ summaries: 18 }), [])
  for (const v of [
    { live: false },
    { github: false },
    { uploaded: false },
    { issues: 0, issueRequests: 2 },
    { summaries: 17 },
    { problems: ['AI 시간 초과'] },
  ])
    assert.ok(flags(v).length)
  assert.deepEqual(
    flags({
      state: 'failed',
      stage: 'articles',
      github: false,
      live: false,
      problems: ['원문 수집 실패'],
      rejections: {},
    }),
    ['원문 수집 실패'],
  )
})
test('숫자와 날짜의 표기 차이, 날짜 다음 단어, 기간과 단위가 다른 경우', () => {
  assert.equal(formatDates('2026-12-21 일본 일정'), '2026년 12월 21일 일본 일정')
  assert.ok(groundedNumbers('3.5%', '3.50%'))
  assert.ok(!groundedNumbers('3일 동안', '12월 3일'))
  assert.ok(!groundedNumbers('3일', '3일 동안'))
  assert.ok(groundedNumbers('3일간', '3일 동안'))
  assert.ok(!groundedNumbers('3.5%', '3.50%포인트'))
  assert.ok(!groundedNumbers('3.5%', '-3.50%'))
  assert.ok(matchesTitle({ title: '금리 3.50%', text: '금리 3.50%' }, { summary: '금리 3.5%' }))
})
test('두 회차의 보관 기간과 중복 없는 빈 분야 우선 보충', () => {
  const article = {
    category: '사회',
    summary: '시의회가 예산을 승인했다.',
    importance: 5,
    background: '주민들이 건의했다.',
  }
  const events = Array.from({ length: 20 }, (_, id) => ({
    ...article,
    id,
    firstSeen: new Date(now - (id < 7 ? 28 : 10) * 3600000).toISOString(),
  }))
  const stats = supply(events, now)
  assert.deepEqual([stats.next6, stats.next12], [20, 13])
  const extra = ['사회', '크립토', '사회', '예측시장', '국제', '사회', '사회', '사회'].map((category, i) => ({
    id: i + 20,
    category,
  }))
  assert.deepEqual(
    prioritize(extra, stats.categories)
      .slice(0, 3)
      .map((x) => x.category),
    ['국제', '크립토', '예측시장'],
  )
  const more = refill([...events, ...extra], extra.slice(), now)
  const seen = new Map()
  for (const n of [4, 3, 0]) {
    const batch = more(seen)
    assert.equal(batch.length, n)
    for (const r of batch) seen.set(r.id, { ...article, ...r, headline: '예측시장 거래 동향' })
  }
  assert.equal(seen.size, 7)
  assert.ok(issueStrength({ mainText: samples[2].text }) > issueStrength({ mainText: samples[0].text }))
})
test('원격 집계에는 허용한 숫자와 상태만 전송한다', () => {
  const summary = statusSnapshot({
    problems: [],
    revision: 'a'.repeat(40),
    categories: { 경제: 1, 개인: 3 },
    diagnostics: { context: { state: 'failed', lifeProposed: 3, relatedAccepted: 1, private: 'secret' } },
  })
  assert.deepEqual(summary.context, { state: 'failed', lifeProposed: 3, relatedAccepted: 1 })
  assert.deepEqual(summary.categories, { 경제: 1 })
  assert.equal(summary.revision, 'a'.repeat(40))
})
test('관리 검증은 실제 3종 문장 개수와 양식을 요청하고 인증 오류에 즉시 중단한다', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'wh-verify-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  assert.deepEqual(samples.map(targetCount), [1, 4, 5])
  let calls = 0
  await assert.rejects(
    verifyProduction(dir, async (input, model, timeout, schema) => {
      calls++
      assert.deepEqual(
        schema.required,
        samples.map((s) => s.id),
      )
      return { raw: '', reason: 'ai_login' }
    }),
    /ai_login/,
  )
  assert.equal(calls, 1)
})
