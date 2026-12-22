import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { generate, prompt, reviewedRows } from '../scripts/lib-ai.mjs'
import { createEditor } from '../scripts/lib-editor.mjs'
import { evidenceUnits } from '../scripts/lib-copy.mjs'
import { repairPlan, patchPrompt, simplifyIssue } from '../scripts/lib-repair.mjs'
import { duplicateSource, issueStrength } from '../scripts/lib-supply.mjs'
import { sourceSwitcher } from '../scripts/lib-backup.mjs'
import { auditCoverage } from '../scripts/lib-coverage.mjs'
import { statusSnapshot } from '../scripts/lib-status.mjs'
import { samples } from '../scripts/lib-verify.mjs'
function temp(t) {
  const dir = mkdtempSync(join(tmpdir(), 'wh-issues-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return dir
}
const copy = {
  eventId: 'b',
  title: '다솔시 도서관 개관일 확정',
  category: '사회',
  oneLine: '다솔시가 도서관 개관일을 정했어요.',
  whatHappened: '도서관 공사가 끝났어요. 시가 안전 점검을 마쳤어요. 개관일은 8월로 정해졌어요.',
  meaning:
    '도서관은 주민센터 옆에 있어요. 어린이 열람실을 마련했어요. 주말에도 문을 열어요. 시민들이 책을 직접 신청할 수 있어요.',
  impact:
    '주민들은 책을 무료로 빌릴 수 있어요. 학생들은 열람실에서 공부할 수 있어요. 안내대에서 회원증을 받아요.',
  watch: '개관식은 도서관 앞에서 열려요. 시가 행사 일정을 공지할 예정이에요.',
  intents: [{ label: '주민 청원', text: '주민들이 가까운 곳에 도서관을 지어 달라고 요청했어요.' }],
  terms: [{ word: '회원증', desc: '대출 한도를 표시한 표예요.' }],
}
const mainText = Object.values(evidenceUnits({ ...copy, terms: [] })).join(' ')
const row = { eventId: 'b', title: copy.title, mainText, category: '사회', editorialVersion: 4 }
for (const mode of ['terms', 'mixed', 'rejected']) {
  test('예비 해설 용어 지적 후 전체 재검수 ' + mode, async (t) => {
    const dir = temp(t),
      report = {},
      rows = [{ ...row, eventId: 'a' }]
    const backup = [row]
    let reviews = 0,
      patches = 0
    const askAI = createEditor({
      dir,
      report,
      writePrompt: prompt,
      verify: true,
      call: async (input) => {
        const [item] = JSON.parse(input.split('\n').at(-1))
        if (item.drafts) {
          reviews++
          const { key, copy: current, units } = item.drafts[0]
          assert.equal(current.terms.length, reviews === 1 ? 1 : 0)
          const fix =
            reviews === 1
              ? mode === 'mixed'
                ? ['terms.0', 'impact.0']
                : ['terms.0']
              : mode === 'rejected'
                ? ['impact.0']
                : []
          const evidence = Object.fromEntries(
            Object.keys(units).map((k) => [k, { source: 'mainText', quote: mainText }]),
          )
          return {
            raw: JSON.stringify({
              [key]: {
                facts: true,
                people: true,
                numbers: true,
                readable: true,
                context: !fix.length,
                score: 4,
                quote: copy.oneLine,
                aligned: true,
                neutral: true,
                fix,
                evidence,
              },
            }),
          }
        }
        if (item.keys) {
          patches++
          assert.deepEqual(item.keys, ['impact.0'])
          assert.deepEqual(item.copy.terms, [])
          return {
            raw: JSON.stringify({ b: { patch: { 'impact.0': '주민들은 대출 비용을 내지 않아요.' } } }),
          }
        }
        return { raw: JSON.stringify([item.eventId === 'a' ? { eventId: 'a', skip: 'insufficient' } : copy]) }
      },
    })
    const result = await generate(rows, true, { dir, report, askAI, extend: () => backup.splice(0, 1) })
    assert.equal(report.termsRemoved, 1)
    assert.equal(reviews, 2)
    assert.equal(patches, mode === 'mixed' ? 1 : 0)
    const accepted = JSON.parse(readFileSync(join(dir, '_issue_out.json'), 'utf8'))
    assert.equal(result.count, mode === 'rejected' ? 0 : 1)
    assert.equal(accepted.length, result.count)
    if (accepted.length) {
      assert.deepEqual(accepted[0].terms, [])
      assert.ok(reviewedRows(true, dir)(row, accepted[0]))
    }
  })
}
test('필수 용어 설명은 지우지 않고 요약 교정 시 고칠 문장 분량을 따로 계산한다', () => {
  const plan = repairPlan(
    { ...copy, oneLine: '용적률 기준을 정했어요.', terms: [{ word: '용적률', desc: '건물 기준이에요.' }] },
    ['terms.0'],
    'context',
  )
  assert.equal(simplifyIssue(row, plan), plan)
  const s = samples[0],
    value = { summary: '시가 도서관을 지어요.', background: '주민들이 요청했어요.' }
  const repair = repairPlan(value, ['background.0'], 'length')
  const [task] = JSON.parse(
    patchPrompt([s], new Map([[s.id, repair]]))
      .split('\n')
      .at(-1),
  )
  assert.equal(task.replacementChars, task.maxChars - value.summary.length)
})
test('사건 불일치 원문 대신 대표 사건과 맞는 다른 보도를 고른다', async () => {
  const source = samples[2],
    publishedAt = '2026-12-22T08:00:00Z'
  const articles = ['교통비 부담 경감 위해 환승 요금 지원', source.title].map((title, i) => ({
    url: 'https://example.org/' + i,
    outlet: i ? '연합뉴스' : 'SBS',
    title,
    publishedAt,
  }))
  const event = { id: 'a', title: source.title, articles, _repUrl: articles[1].url }
  const old = { id: 'a', text: samples[1].text, sourceUrl: articles[0].url, headlineFocus: articles[0].title }
  const change = sourceSwitcher([event], [old], {}, async () => source.text)
  const replacement = await change(old, Infinity, 'mismatch')
  assert.equal(replacement.sourceUrl, articles[1].url)
  assert.equal(replacement.headlineFocus, undefined)
  assert.equal(replacement.text, source.text)
})
test('종가와 통과 법안이 같은 보도는 한 번만 쓰고 다른 결과를 보존한다', () => {
  const publishedAt = '2026-12-22T07:00:00Z'
  const a = { publishedAt, sourceTitle: '코스피 2%대 하락 마감', text: '코스피는 5,173.41에 마감했다.' }
  const b = {
    publishedAt,
    sourceTitle: '코스피 하락 마감',
    text: '코스피는 2% 넘게 내렸다. 지수는 5173.41에 거래를 마쳤다.',
  }
  assert.ok(duplicateSource(a, b))
  assert.ok(!duplicateSource(a, { ...b, text: b.text.replace('5173', '5174') }))
  assert.ok(!duplicateSource(a, { ...b, publishedAt: '2026-12-23T07:00:00Z' }))
  const law = {
    publishedAt,
    sourceTitle: '미국 의회 전쟁 베팅 금지법 통과',
    text: '미국 의회는 전쟁과 사망에 대한 베팅을 금지했다. 트럼프가 서명하면 시행된다.',
  }
  const related = {
    publishedAt,
    sourceTitle: '전쟁 예측시장 금지 법안 가결',
    text: '미 의회가 전쟁·암살 계약을 금지하는 안을 가결했다. 트럼프 서명만 남았다.',
  }
  assert.ok(duplicateSource(law, related))
  assert.ok(!duplicateSource(law, { ...related, sourceTitle: '전쟁 예측시장 금지법 통과 예정' }))
})
test('주요뉴스 누락 원인은 한 기사당 한 번만 집계하고 미발행 제목은 제외한다', () => {
  const plan = {
    stats: {},
    headlines: [
      { title: '비공개 사례', ids: [] },
      { title: '미확보 기사', ids: ['a'] },
      { title: '보류 기사', ids: ['b', 'a'] },
    ],
  }
  const result = auditCoverage(
    plan,
    [{ id: 'a' }, { id: 'b' }],
    [{ id: 'b' }],
    [{ position: 1, reasons: ['context'] }],
    { a: 'body_missing' },
  )
  const c = statusSnapshot({ problems: [], coverage: result.stats }).coverage
  assert.deepEqual([c.noCandidate, c.bodyUnavailable, c.reviewHeld, c.missing], [1, 1, 1, 3])
  assert.doesNotMatch(JSON.stringify(c), /비공개/)
  assert.ok(
    issueStrength(row) > issueStrength({ ...row, mainText: row.mainText.replace(/신청|예정|요청/g, '기록') }),
  )
})
