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
  '시의회가 공공도서관 예산 1,500만원을 승인했다. 도서관은 8월에 문을 연다. 주민들은 가까운 도서관이 없어 불편을 겪었다. 주민들이 청원서를 제출했다.'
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
  assert.equal(extractBody(html), text + ' ' + text)
  assert.equal(
    extractBody(
      '<script type="application/ld+json">' +
        JSON.stringify({ '@graph': [{ articleBody: text + text }] }) +
        '</script>',
    ),
    text + text,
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
