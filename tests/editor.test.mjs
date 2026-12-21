import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { extractBody, primaryBody, sourceMatches } from '../scripts/lib-article.mjs'
import { similarTitle, uniqueIssues } from '../shared/topics.mjs'
import { screen, reviewed, groundedNumbers } from '../scripts/lib-review.mjs'
import { isPublishable } from '../scripts/lib-quality.mjs'
import { candidate, original, fallback, createEditor } from '../scripts/lib-editor.mjs'
import { daily } from '../scripts/lib-daily.mjs'
import { statusSnapshot } from '../scripts/lib-status.mjs'
import { generate } from '../scripts/lib-ai.mjs'

const temp = (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'witch-editor-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}
const text =
  '시의회가 공공도서관 예산 1,500만원을 승인했다. 도서관은 8월에 문을 연다. 주민들은 가까운 도서관이 없어 불편을 겪었다. 주민들이 청원서를 제출했다. 신축 예정 부지는 주민센터 옆에 있다.'
const row = { id: 'one', title: '도서관 예산 승인', text, category: '사회' }
const v = {
  summary: '시의회가 도서관 예산 1500만원을 승인했다. 도서관은 8월에 문을 연다.',
  background: '주민들은 도서관이 멀어 불편을 겪었다. 주민들은 청원서를 냈다.',
  category: '사회',
  importance: 6,
}
const pass = {
  facts: true,
  people: true,
  numbers: true,
  context: true,
  readable: true,
  score: 4,
  quote: '공공도서관 예산 1,500만원을 승인했다.',
}
const issue = {
  eventId: 'ev',
  title: '도서관 문 여는 날',
  oneLine: '도서관이 문을 열기로 했어요.',
  whatHappened: '주민이 청원했어요. 안건이 올라왔어요. 의회가 예산을 승인했어요.',
  meaning: '시의회는 예산을 심사해요. 돈을 쓸 수 있게 됐어요. 집행은 별개예요. 개관은 아직이에요.',
  impact: '주민이 이용할 수 있어요. 이동 거리가 줄 수 있어요. 이용 시간도 중요해요.',
  watch: '개관 공지를 확인해요. 운영 시간을 살펴봐요.',
  terms: [],
  intents: [{ label: '주민 청원', text: '가까운 도서관이 필요했을 수 있어요.' }],
}

test('본문의 닫는 태그, 광고와 기자 연락처, 구조화된 본문을 처리한다', () => {
  const html =
    '<main>추천 기사입니다. ' +
    text +
    '<div itemprop="articleBody"><div>' +
    text +
    '</div><aside>이름</aside><div class="promotion">광고</div>' +
    text +
    ' test123@yna.co.kr URL이 복사되었습니다.</div><div>' +
    text +
    '관련 기사</div></main>'
  assert.equal(extractBody(html), text)
  assert.equal(
    extractBody(
      '<script type="application/ld+json">' +
        JSON.stringify({ '@graph': [{ articleBody: text + ' ' + text }] }) +
        '</script>',
    ),
    text,
  )
  assert.equal(extractBody('<nav>' + text.repeat(3) + '</nav>'), '')
})
test('대체 기사 선택은 같은 사건의 주소와 제목을 함께 대조한다', async () => {
  const e = {
    title: '개관',
    _repUrl: 'https://one.kr/a',
    articles: [{ url: 'https://two.kr/b', title: '예산 승인' }],
  }
  const r = { title: e.title, ...(await primaryBody(e, async (url) => (url === e._repUrl ? '' : text))) }
  assert.equal(r.sourceUrl, e.articles[0].url)
  assert.equal(sourceMatches(r, e), true)
  assert.equal(sourceMatches({ ...r, sourceTitle: '타 사건' }, e), false)
  assert.equal(sourceMatches({ ...r, sourceUrl: 'https://two.kr/c' }, e), false)
  assert.equal(await primaryBody(e, async () => ''), null)
})
test('광고성 작업 설명, 숫자·단위 오류, 반복과 주요 기사 분량 미달 거부', () => {
  assert.equal(isPublishable({ ...v, background: '제공된 기사에는 이유가 없다.' }), false)
  assert.equal(groundedNumbers('5,150.48포인트와 0.06%', '5150.48포인트와 0.06%'), true)
  assert.equal(groundedNumbers('15억원', '15만원'), false)
  assert.equal(groundedNumbers('0.6%', '0.06%'), false)
  assert.ok(screen(row, v))
  assert.equal(screen(row, { ...v, importance: 9 }), null)
  assert.equal(screen(row, { ...v, summary: v.summary.replace('1500', '500') }), null)
  assert.equal(screen(row, { ...v, summary: '의회가 승인했다. 의회가 승인했다.' }), null)
})
test('실제 원문 근거, 인명 검수 및 4점 이상이 모두 필요하다', () => {
  for (const invalid of [
    { people: false },
    { numbers: false },
    { score: 3 },
    { quote: '주민이 비용을 부담한다.' },
    { facts: 'true' },
    { context: false },
  ]) {
    assert.equal(reviewed(row, v, { ...pass, ...invalid }), null)
  }
  assert.deepEqual(reviewed(row, v, pass), v)
})
test('실제 양쪽 기사의 서로 다른 근거가 있을 때만 관점을 남긴다', () => {
  const leftQuote = '도서관 접근성 개선을 우선해야 한다',
    rightQuote = '운영비의 장기적 부담이 우려된다'
  const r = {
    ...row,
    views: {
      left: { text: leftQuote, sourceUrl: 'https://a.kr', lean: 'prog', outlet: '가' },
      right: { text: rightQuote, sourceUrl: 'https://b.kr', lean: 'cons', outlet: '나' },
    },
  }
  const draft = {
    ...v,
    viewLeft: '접근성을 개선해야 한다고 촉구했다.',
    viewRight: '운영비를 우려했다.',
    issue: '도서관 개관의 우선순위',
  }
  const ok = { ...pass, leftQuote, rightQuote, contrast: true }
  assert.deepEqual(reviewed(r, screen(r, draft), ok), draft)
  assert.deepEqual(reviewed(r, draft, { ...ok, leftQuote: rightQuote }), v)
  assert.deepEqual(reviewed(r, draft, { ...ok, contrast: false }), v)
  assert.deepEqual(screen(r, { ...draft, viewRight: '운영비 30억원을 우려했다.' }), v)
})
test('해설은 의미와 영향, 관전 지점의 구체성·문체·중복·날짜를 검사한다', () => {
  const r = { eventId: 'ev', mainText: text }
  assert.deepEqual(screen(r, issue), issue)
  for (const invalid of [
    { meaning: '의미가 있어요.' },
    { watch: '오늘이 중요해요. 소식을 봐요.' },
    { impact: issue.whatHappened },
    { oneLine: '도서관을 연다.' },
  ]) {
    assert.equal(screen(r, { ...issue, ...invalid }), null)
  }
})
test('비슷한 해설은 한 번만 싣고 달라진 수치와 표결 결과는 구별한다', () => {
  assert.ok(similarTitle('[속보] 시의회 도서관 건립 예산 승인', '시의회, 도서관 건립예산 승인'))
  assert.ok(!similarTitle('시의회 도서관 건립 예산 12억원 승인', '시의회 도서관 건립 예산 13억원 승인'))
  assert.ok(!similarTitle('시의회 도서관 건립 예산 결의안 가결', '시의회 도서관 건립 예산 결의안 부결'))
  assert.equal(
    uniqueIssues(
      [
        '한국은행 이전, 왜 맞서나',
        '한국은행 이전 논란, 파업까지 가나',
        '미국·이란, 연락해도 협상은 제자리',
        '미국·이란, 연락해도 협상은 멈춰',
      ].map((title) => ({ title })),
    ).length,
    2,
  )
})
function editorFor(dir, report, calls, { badModel, brokenReview, reviewReject, now } = {}) {
  return createEditor({
    dir,
    report,
    now,
    writePrompt: () => '작성',
    call: async (input, model) => {
      calls.push(model)
      if (model === badModel) return { raw: '', reason: 'ai_model' }
      if (input === '작성')
        return {
          raw: JSON.stringify({
            one: {
              ...v,
              summary: model === candidate ? v.summary.replace('도서관 예산', '공공도서관 예산') : v.summary,
            },
          }),
        }
      if (brokenReview) return { raw: '{}' }
      const [group] = JSON.parse(input.split('\n').at(-1))
      assert.ok(!JSON.stringify(group).includes('gpt-'))
      return {
        raw: JSON.stringify(
          Object.fromEntries(
            group.drafts.map((d) => [
              d.key,
              { ...pass, people: !reviewReject, score: d.copy.summary.includes('공공도서관') ? 5 : 4 },
            ]),
          ),
        ),
      }
    },
  })
}
test('모델 이름을 가리고 같은 원문을 평가한 뒤 더 높은 점수를 채택하고 일주일간 비교 생략', async (t) => {
  const dir = temp(t),
    report = {},
    calls = []
  const edit = editorFor(dir, report, calls)
  const result = await edit([row], false, 300000)
  assert.match(JSON.parse(result.raw).one.summary, /공공도서관/)
  assert.deepEqual(calls, [original, candidate, original])
  assert.equal(report.comparison.candidateWins, 1)
  await editorFor(dir, {}, calls)([row], false, 300000)
  assert.equal(calls.filter((x) => x === candidate).length, 1)
})
test('신규 모델 미지원 시 기존 검수본 유지, 기존 모델 미지원 시 대체 모델 검수', async (t) => {
  for (const badModel of [candidate, original]) {
    const report = {},
      calls = []
    const result = await editorFor(temp(t), report, calls, { badModel })([row], false, 300000)
    assert.equal(report.model, badModel === original ? fallback : original)
    assert.ok(JSON.parse(result.raw).one)
    assert.equal(calls.at(-1), report.model)
  }
})
test('검수 실패 결과는 중간 저장에도 포함되지 않는다', async (t) => {
  for (const opts of [{ brokenReview: true }, { reviewReject: true }]) {
    const dir = temp(t),
      calls = []
    const result = await generate([row], false, { dir, askAI: editorFor(dir, {}, calls, opts) })
    assert.equal(result.count, 0)
    const fresh = await generate([row], false, { dir, askAI: editorFor(dir, {}, calls) })
    assert.equal(fresh.count, 1)
    assert.ok(fresh.attempts)
  }
})
test('한국 자정에 누적량 초기화, 원문·로그·노트북 버전은 공개하지 않는다', (t) => {
  const dir = temp(t)
  const s = statusSnapshot({
    problems: ['ai_quality', '개인정보'],
    state: 'partial',
    live: true,
    stage: 'deploy',
    requested: 4,
    summaries: 3,
    reviewed: 5,
    rejected: 1,
    bodyAttempts: 5,
    bodyMisses: 1,
    codexVersion: '0.123.4',
    raw: '자료123',
    model: original,
  })
  assert.doesNotMatch(JSON.stringify(s), /개인정보|자료123|0\.123\.4/)
  s.finishedAt = '2026-12-20T14:59:59Z'
  assert.equal(daily(s, dir).date, '2026-12-20')
  const d = daily(s, dir)
  assert.equal(d.runs, 2)
  assert.equal(d.summaryPct, 75)
  assert.equal(d.reviewPct, 80)
  assert.equal(d.bodyPct, 80)
  s.finishedAt = '2026-12-20T15:00:00Z'
  assert.equal(daily(s, dir).runs, 1)
})

test('해설 두 건이 모두 탈락해도 각각 재시도하고 최종 보류만 원인별로 남긴다', async (t) => {
  const dir = temp(t),
    report = { problems: [] },
    prompts = []
  const rows = ['기밀하나', '기밀둘'].map((eventId) => ({ eventId, category: '사회', mainText: text }))
  const { prompt } = await import('../scripts/lib-ai.mjs')
  const askAI = createEditor({
    dir,
    report,
    writePrompt: prompt,
    call: async (input) => {
      const [source] = JSON.parse(input.split('\n').at(-1))
      if (source.drafts) return { raw: JSON.stringify({ k0: pass }) }
      prompts.push(input)
      const draft = { ...issue, eventId: source.eventId }
      if (prompts.length !== 4) draft.meaning = '짧아요.'
      return { raw: JSON.stringify([draft]) }
    },
  })
  const result = await generate(rows, true, { askAI, report, dir })
  assert.equal(result.attempts, 4)
  assert.equal(result.count, 1)
  assert.match(prompts[3], /의미 설명 분량 오류/)
  assert.deepEqual(report.diagnostics.issues, [{ position: 1, reasons: ['meaning', 'meaning'] }])
  const safe = statusSnapshot(report)
  assert.deepEqual(safe.rejections, { issues: { meaning: 1 } })
  assert.doesNotMatch(JSON.stringify(safe), /기밀|position|짧아요/)
})

test('같은 요약의 반복 탈락과 검수 응답 누락을 구분하고 재시도 성공은 집계에서 제외한다', async (t) => {
  const dir = temp(t)
  const report = { problems: [], limitMinutes: 35 }
  const rows = ['one', 'two', 'three', 'four', 'five'].map((id) => ({ ...row, id }))
  const { prompt } = await import('../scripts/lib-ai.mjs')
  let attempts = 0
  const askAI = createEditor({
    dir,
    report,
    writePrompt: prompt,
    call: async (input) => {
      const group = JSON.parse(input.split('\n').at(-1))
      if (group[0].drafts)
        return {
          raw: JSON.stringify(
            Object.fromEntries(
              group.map((r) => [r.drafts[0].key, { ...pass, people: r.source.id !== 'two' }]),
            ),
          ),
        }
      attempts++
      return {
        raw: JSON.stringify(
          Object.fromEntries(
            group
              .filter((r) => r.id !== 'one')
              .map((r) => [
                r.id,
                r.id === 'three'
                  ? { ...v, summary: v.summary.replace('8월', '9월') }
                  : r.id === 'four' && attempts === 1
                    ? { ...v, importance: 9 }
                    : v,
              ]),
          ),
        ),
      }
    },
  })
  const result = await generate(rows, false, { askAI, report, dir })
  assert.equal(result.count, 2)
  assert.deepEqual(statusSnapshot(report).rejections, { summaries: { missing: 1, people: 1, units: 1 } })
  const next = { problems: [] }
  await generate([row], false, { askAI: editorFor(dir, next, [], { brokenReview: true }), report: next, dir })
  assert.deepEqual(statusSnapshot(next).rejections, { summaries: { verdict: 1 } })
})

test('이전 회차와 같은 조건에서 해설 처리 횟수와 요약 재시도 건수를 역산한다', () => {
  // 앞 회차 코드에서 해설은 세 번 연속 빈 응답이면 중지한다. 요약은 최대 4건씩, 재시도는 2건씩이었다.
  const summaryCalls = 13,
    candidates = 16 + 29,
    comparison = 4
  const possible = []
  for (let first = 0; first <= 7; first++) {
    const retry = summaryCalls - first
    for (let main = 0; main <= Math.min(first * 4, 26); main++) {
      for (let second = 0; second <= retry * 2; second++) {
        for (let issues = 0; issues <= 3; issues++) {
          if (main + second + comparison + issues === candidates) possible.push([main, second, issues])
        }
      }
    }
  }
  assert.deepEqual(possible, [
    [24, 14, 3],
    [26, 12, 3],
  ])
})

test('해설 한 건 보류 시 새 후보만 검수하고 두 건 확보 즉시 종료한다', async (t) => {
  const dir = temp(t),
    report = {}
  const rows = ['a', 'b'].map((eventId) => ({ eventId, category: '사회', mainText: text }))
  const reserve = ['c', 'd'].map((eventId) => ({ ...rows[0], eventId }))
  const { prompt } = await import('../scripts/lib-ai.mjs')
  const askAI = createEditor({
    writePrompt: prompt,
    dir,
    report,
    call: async (input) => {
      const [r] = JSON.parse(input.split('\n').at(-1))
      if (r.drafts) return { raw: JSON.stringify({ k0: pass }) }
      return {
        raw: JSON.stringify([
          r.eventId === 'a' ? { eventId: 'a', skip: 'insufficient' } : { ...issue, eventId: r.eventId },
        ]),
      }
    },
  })
  const result = await generate(rows, true, { dir, report, askAI, extend: () => reserve.splice(0, 1) })
  assert.deepEqual(
    [result.count, result.reason, report.issueRequests, report.issueExtras, reserve.length],
    [2, null, 3, 1, 1],
  )
})
