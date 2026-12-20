import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdtempSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { generate, prompt } from '../scripts/lib-ai.mjs'
import { createEditor } from '../scripts/lib-editor.mjs'
import { screen, reviewed } from '../scripts/lib-review.mjs'
import { validateResult } from '../scripts/lib-quality.mjs'
import { evidenceUnits, limits, keyNumbers } from '../scripts/lib-copy.mjs'
import { groundedNumbers, resolveDates, dateMap } from '../scripts/lib-dates.mjs'
import { patchDraft, repairPlan } from '../scripts/lib-repair.mjs'
import { pickContrast } from '../scripts/lib-contrast.mjs'

const draft = {
  headline: '시의회, 도서관 예산 승인',
  summary: '시의회가 도서관 예산을 승인했다. 개관은 8월로 예정됐다.',
  background: '도서관이 멀어 주민들이 청원서를 제출했다.',
  category: '사회',
  importance: 5,
}
const row = {
  editorialVersion: 3,
  id: 'a',
  title: '도서관 예산 승인',
  category: '사회',
  text: draft.summary + ' ' + draft.background + ' 주민들이 도서관 개관 일정에 관한 설명을 요청했다.',
}
const pass = (copy = draft) => ({
  facts: true,
  people: true,
  numbers: true,
  context: true,
  readable: true,
  aligned: true,
  neutral: true,
  fix: [],
  score: 5,
  quote: draft.summary,
  evidence: Object.fromEntries(
    Object.keys(evidenceUnits(copy)).map((key) => [
      key,
      { source: 'text', quote: key.startsWith('background') ? draft.background : draft.summary },
    ]),
  ),
})
function setup(t, call) {
  const dir = mkdtempSync(join(tmpdir(), '교정-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const report = { limitMinutes: 35 }
  return { dir, report, askAI: createEditor({ writePrompt: prompt, dir, report, call }) }
}
test('연월일 표기만 다른 경우 허용하고 서로 다른 날짜 조합·연도 추정·단위 변경은 차단', () => {
  assert.ok(groundedNumbers('2026년 3월 4일', '2026.03.04'))
  assert.ok(groundedNumbers('03월 04일', '2026-03-04'))
  assert.ok(groundedNumbers('2026/3/4', '2026년 03월 04일'))
  assert.ok(groundedNumbers('3월 4일', '2026년 3월 4일'))
  assert.ok(!groundedNumbers('2026년 3월 4일', '2026년 1월 4일과 3월 5일'))
  assert.ok(!groundedNumbers('12월 20일', '20일 발표했다.'))
  assert.ok(!groundedNumbers('2026년 2월 29일', '2026년 2월 29일'))
  assert.ok(!groundedNumbers('30개월', '30개'))
  assert.ok(!groundedNumbers('1.5%', '1.5%포인트'))
  assert.ok(groundedNumbers('1,500만 원', '1500만원'))
})
test('원문별 한국 발행일, 연말, 월말, 인용 발언, 현지 시각과 날짜 미상', () => {
  const dates = dateMap(
    '오늘과 그제, 모레 발표한다. 내년 일정도 나왔다. “내일 발표한다”',
    '2026-12-30T17:00:00Z',
  )
  assert.equal(resolveDates('모레까지', dates), '2027년 1월 2일까지')
  assert.equal(dates.그제, '2026년 12월 29일')
  assert.equal(dates.내일, undefined)
  assert.equal(dateMap('지난달', '2024-03-31T00:00:00Z').지난달, '2024년 2월')
  assert.deepEqual(dateMap('현지시간 오늘', '2026-12-20T01:00:00Z'), {})
  assert.deepEqual(dateMap('어제'), {})
  const dated = { ...row, text: row.text + ' 모레 개관한다.', dates }
  const normalized = validateResult(dated, { ...draft, summary: '모레 개관한다.' })
  assert.equal(screen(dated, normalized).summary, '2027년 1월 2일 개관한다.')
  assert.equal(screen(row, { ...draft, summary: '모레 개관한다.' }), null)
})
test('기술유출 83% 제목은 원문의 83.3%로 설명하고 자극적 제목과 전문용어를 막는다', () => {
  const r = {
    ...row,
    title: '기업 83% 심각',
    text: '기술 유출에 관한 설문에서 응답 중 83.3%가 심각하다고 답했다.',
  }
  assert.deepEqual(keyNumbers(r.title, r.text), ['83.3%'])
  assert.equal(screen(r, { ...draft, summary: '기업들이 처벌 강화를 요구했다.' }), null)
  assert.ok(
    screen(r, {
      ...draft,
      headline: '기술 유출 설문 결과',
      summary: '기술 유출을 심각하게 본 응답은 83.3%였다.',
    }),
  )
  assert.equal(screen(row, { ...draft, headline: '특권의식에 시민들 발칵' }), null)
  assert.equal(screen(row, { ...draft, summary: '외국인이 순매도했다.' }), null)
  assert.equal(reviewed(row, draft, { ...pass(), aligned: false }), null)
  assert.equal(reviewed(row, draft, { ...pass(), neutral: false }), null)
})
test('270자 단신은 원문 60% 이내로 제한하고 배경은 한 문장으로 줄인다', () => {
  assert.equal(limits({ ...row, text: '가'.repeat(270) }, 7).max, 162)
  assert.equal(limits({ ...row, text: '가'.repeat(1001) }, 9).max, 320)
  assert.ok(screen(row, draft))
  assert.equal(screen(row, { ...draft, background: draft.background + ' 사업이 확정됐다.' }), null)
  assert.equal(screen(row, { ...draft, summary: '가'.repeat(67) + '다.' }), null)
})
test('문장별 근거 누락 및 비교 기사 혼입 차단, 발언자만 다르면 비교만 제외', () => {
  const left = { text: '주민들은 도서관 건립 일정을 앞당겨야 한다고 했다.' },
    right = { text: '시민들은 사업비 조달도 중요하다고 했다.' }
  const v = {
    ...draft,
    viewLeft: '주민은 조기 개관을 요구했다.',
    viewRight: '시민은 조달 방안을 물었다.',
    issue: '도서관 개관',
  }
  const r = { ...row, views: { left, right } }
  const verdict = {
    ...pass(),
    contrast: true,
    sameEvent: true,
    reportingDifference: true,
    speakerOnly: false,
    leftQuote: left.text,
    rightQuote: right.text,
  }
  assert.equal(reviewed(r, v, verdict).viewLeft, v.viewLeft)
  assert.deepEqual(reviewed(r, v, { ...verdict, speakerOnly: true }), draft)
  assert.equal(reviewed(r, v, { ...verdict, evidence: {} }), null)
  verdict.evidence['background.0'] = { source: 'text', quote: left.text }
  assert.equal(reviewed(r, v, verdict), null)
  const pair = pickContrast({
    title: '서울 도서관 예산 승인',
    articles: [
      { title: '다른 정치인의 발언', outlet: '가', url: 'https://a.kr', lean: 'cons' },
      { title: '서울 도서관 예산 승인', outlet: '나', url: 'https://b.kr', lean: 'prog' },
      { title: '서울 도서관 예산 승인 결정', outlet: '다', url: 'https://c.kr', lean: 'cons' },
    ],
  })
  assert.equal(pair.right.outlet, '다')
})
test('누락만 단독으로 재시도하고 명시적 보류 및 이미 승인된 사건은 재작성하지 않는다', async (t) => {
  const groups = []
  const opts = setup(t, async (input) => {
    const rows = JSON.parse(input.split('\n').at(-1))
    if (rows[0].drafts) return { raw: JSON.stringify({ k0: pass() }) }
    groups.push(rows.map((r) => r.id))
    return {
      raw: JSON.stringify(
        groups.length === 1
          ? { a: draft, d: { skip: 'insufficient' } }
          : rows.length === 1
            ? { [rows[0].id]: draft }
            : {},
      ),
    }
  })
  const result = await generate(
    ['a', 'b', 'c', 'd'].map((id) => ({ ...row, id })),
    false,
    opts,
  )
  assert.deepEqual(groups, [['a', 'b', 'c', 'd'], ['b', 'c'], ['b'], ['c']])
  assert.equal(result.count, 3)
  assert.deepEqual(opts.report.diagnostics.summaries, [{ position: 4, reasons: ['insufficient'] }])
})
test('잘못된 날짜가 있는 문장만 교체하고 정상 문장 보존 후 독립 재검수', async (t) => {
  const plan = repairPlan(draft, ['summary.1'], 'date')
  assert.equal(patchDraft(row, plan, { 'summary.0': '다른 내용이다.' }), null)
  assert.equal(patchDraft(row, plan, { 'summary.1': '하나다. 둘이다.' }), null)
  let checks = 0,
    patches = 0
  const opts = setup(t, async (input) => {
    const [item] = JSON.parse(input.split('\n').at(-1))
    if (item.drafts) {
      checks++
      assert.deepEqual(item.drafts[0].copy, draft)
      return { raw: JSON.stringify({ k0: pass() }) }
    }
    if (item.keys) {
      patches++
      assert.deepEqual(item.keys, ['summary.1'])
      return { raw: JSON.stringify({ a: { patch: { 'summary.1': '개관은 8월로 예정됐다.' } } }) }
    }
    return { raw: JSON.stringify({ a: { ...draft, summary: draft.summary.replace('8월', '9월') } }) }
  })
  const result = await generate([row], false, opts)
  assert.equal(result.count, 1)
  assert.equal(checks, 1)
  assert.equal(patches, 1)
})
test('AI가 지적한 문장을 고쳐도 재검수에서 떨어지면 배포하지 않는다', async (t) => {
  let checks = 0
  const opts = setup(t, async (input) => {
    const [item] = JSON.parse(input.split('\n').at(-1))
    if (item.drafts) {
      checks++
      return { raw: JSON.stringify({ k0: { ...pass(), context: false, fix: ['background.0'] } }) }
    }
    if (item.keys) return { raw: JSON.stringify({ a: { patch: { 'background.0': '시민이 청원했다.' } } }) }
    return { raw: JSON.stringify({ a: draft }) }
  })
  assert.equal((await generate([row], false, opts)).count, 0)
  assert.equal(checks, 2)
  assert.deepEqual(opts.report.diagnostics.summaries[0].fields[0], ['background.0'])
})

test('같은 기사에 다른 날짜가 있어도 해당 문장의 인용에서 날짜를 확인한다', () => {
  const verdict = pass()
  verdict.evidence['summary.1'].quote = draft.background
  assert.equal(reviewed(row, draft, verdict), null)
  verdict.evidence['summary.1'].quote = [draft.summary, draft.background]
  assert.ok(reviewed(row, draft, verdict))
  assert.deepEqual(dateMap('내일모레', '2026-01-01T00:00:00Z'), {})
  const text = '올해 10월 개관할 예정이라고 밝혔다.'
  const dates = dateMap(text, '2026-02-02T00:00:00Z')
  const source = { ...row, text: row.text + ' ' + text, dates }
  const copy = { ...draft, summary: '올해 10월 개관할 예정이다.' }
  assert.ok(screen(source, validateResult(source, copy)))
  assert.equal(screen(source, { ...copy, summary: '2026년 9월 개관할 예정이다.' }), null)
})

test('해설의 날짜와 작업 문구가 같이 잘못되면 두 위치와 각 사유만 전달하고 다시 검수한다', async (t) => {
  const issue = {
    eventId: 'issue1',
    category: '사회',
    title: '도서관 개관 일정 확정',
    oneLine: '시가 개관일을 발표했어요.',
    whatHappened: '공사가 끝났어요. 개관은 8월로 정해졌어요. 시가 시설을 점검했어요.',
    terms: [],
    meaning:
      '새 도서관이 문을 열어요. 집 근처에서 책을 빌릴 수 있어요. 아이들을 위한 공간도 마련돼요. 주말에도 이용할 수 있어요.',
    intents: [{ label: '주민 요청', text: '주민들의 요청에 응한 것으로 보여요.' }],
    impact: '책을 가까이에서 반납할 수 있어요. 대기 시간도 줄어들 수 있어요. 학생들은 열람실을 쓸 수 있어요.',
    watch: '공지에서 운영 시간을 확인해요. 회원 가입 일정도 확인해요.',
  }
  const mainText = Object.values(evidenceUnits(issue)).join(' ')
  const issueRow = {
    editorialVersion: 3,
    eventId: 'issue1',
    category: '사회',
    mainText,
    otherText: '별도 행사 일정은 9월에 결정될 예정입니다.',
  }
  const broken = {
    ...issue,
    whatHappened: issue.whatHappened.replace('8월', '2026년 8월 5일'),
    meaning: issue.meaning.replace('새 도서관이 문을 열어요.', '제공된 자료에는 설명이 없어요.'),
  }
  let reviewedCount = 0
  const opts = setup(t, async (input) => {
    const [item] = JSON.parse(input.split('\n').at(-1))
    if (item.drafts) {
      reviewedCount++
      assert.deepEqual(item.drafts[0].copy, issue)
      const evidence = Object.fromEntries(
        Object.keys(evidenceUnits(issue)).map((k) => [k, { source: 'mainText', quote: mainText }]),
      )
      const verdict = { ...pass(), quote: issue.oneLine, evidence }
      assert.ok(reviewed(issueRow, issue, verdict))
      assert.equal(
        reviewed(issueRow, issue, {
          ...verdict,
          evidence: { ...evidence, 'whatHappened.1': { source: 'otherText', quote: issueRow.otherText } },
        }),
        null,
      )
      return { raw: JSON.stringify({ k0: verdict }) }
    }
    if (item.keys) {
      assert.deepEqual(item.problems, {
        'whatHappened.1': '날짜 근거 불일치',
        'meaning.0': '작업 문구 또는 광고',
      })
      return {
        raw: JSON.stringify({
          issue1: {
            patch: { 'whatHappened.1': '개관은 8월로 정해졌어요.', 'meaning.0': '새 도서관이 문을 열어요.' },
          },
        }),
      }
    }
    return { raw: JSON.stringify([broken]) }
  })
  const result = await generate([issueRow], true, opts)
  assert.equal(result.count, 1)
  assert.equal(reviewedCount, 1)
})

test('띄어 쓴 날짜가 여러 문장으로 나뉘지 않고 작업 문구는 해당 문장만 재작성한다', async (t) => {
  const dated = { ...row, text: row.text + ' 2026-08-02 개관한다.' }
  const copy = validateResult(dated, { ...draft, summary: '2026. 8. 2일 개관한다.' })
  assert.equal(screen(dated, copy).summary, '2026년 8월 2일 개관한다.')
  assert.equal(repairPlan(draft, [['summary.1']], 'date'), undefined)
  const opts = setup(t, async (input) => {
    const [item] = JSON.parse(input.split('\n').at(-1))
    if (item.drafts) return { raw: JSON.stringify({ k0: pass() }) }
    if (item.keys) {
      assert.deepEqual(item.keys, ['background.0'])
      return { raw: JSON.stringify({ a: { patch: { 'background.0': draft.background } } }) }
    }
    return { raw: JSON.stringify({ a: { ...draft, background: '제공된 자료에는 설명이 없습니다.' } }) }
  })
  const result = await generate([row], false, opts)
  assert.equal(result.count, 1)
  assert.deepEqual(opts.report.diagnostics.recovered.summaries[0].details, [
    { attempt: 1, fields: { 'background.0': 'noise' } },
  ])
  assert.deepEqual(opts.report.diagnostics.summaries, [])
})
