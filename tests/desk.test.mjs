import { test } from 'node:test'
import assert from 'node:assert/strict'
import { accurateQuotes, closingRate, deskFocus } from '../scripts/lib-desk.mjs'
import { readerProblems } from '../scripts/lib-reader.mjs'
import { keyNumbers, matchesTitle, missingEvidence } from '../scripts/lib-copy.mjs'
import { inspectEdition } from '../scripts/lib-edition.mjs'
import { patchDraft, patchPrompt, repairPlan } from '../scripts/lib-repair.mjs'
import { checkGroups } from '../scripts/lib-groups.mjs'
import { cleanBody, extractBody } from '../scripts/lib-article.mjs'
import { decodeEntities } from '../scripts/lib-quality.mjs'
import { mergeEvents, prepareEvent } from '../shared/feed.mjs'
import { unrelated } from '../shared/story.mjs'

const row = (title, text) => ({ title, sourceTitle: title, text, editorialVersion: 4 })
const check = (r, summary, headline = r.title, background = '주민 요청으로 논의가 시작됐다.') =>
  readerProblems(r, { headline, summary, background })

test('인용 범위 안의 실제 문구만 허용하고 검수자가 고른 근거에서도 찾는다', () => {
  const text = '장관은 "내년에는 일자리 지원을 늘린다"고 말했다. 취업 지원 예산을 설명했다.'
  assert.ok(accurateQuotes('장관 “일자리 지원을 늘린다”', text))
  assert.ok(accurateQuotes('장관은 일자리 지원 확대를 밝혔다.', text))
  for (const v of ['“일자리 지원 확대”', '“취업 지원 예산”', '“일자리 지원을 늘린다'])
    assert.ok(!accurateQuotes(v, text))
  const copy = { headline: '장관 “일자리 지원을 늘린다”' }
  const missing = (q) =>
    missingEvidence({ text }, copy, { evidence: { 'headline.0': { source: 'text', quote: q } } }, (q, s) =>
      s.includes(q),
    )
  assert.deepEqual(missing('취업 지원 예산을 설명했다.'), ['headline.0'])
  assert.deepEqual(missing('일자리 지원을 늘린다'), [])
})
test('단계별 금융상품의 금리와 한도를 바꾸거나 한 상품으로 묶으면 교정한다', () => {
  const r = row(
    '단계별 대출 상품 도입',
    '1단계인 ‘새싹론’은 연 3%로 100만원을 빌려준다. 상환 후 2단계인 ‘나무론’은 연 4%로 최대 500만원까지 빌릴 수 있다.',
  )
  assert.equal(check(r, '새싹론은 연 4%로 최대 500만원을 빌려준다.').get('summary.0'), 'evidence')
  assert.equal(check(r, '최대 500만원까지 빌릴 수 있다.').get('summary.0'), 'coverage')
  assert.equal(
    check(r, '새싹론은 연 3%로 100만원, 상환 후 나무론은 연 4%로 최대 500만원을 빌려준다.').size,
    0,
  )
  assert.match(deskFocus(r).join(' '), /새싹론.*나무론/)
})
test('정책의 대상 기준일과 신청·지급 시점을 따로 대조하고 없는 조건은 요구하지 않는다', () => {
  const r = row(
    '혼인지원금 신설',
    '1월 1일 이후 혼인한 부부가 대상이다. 3월 2일부터 신청하고 하반기에 지급한다.',
  )
  assert.equal(check(r, r.text).size, 0)
  assert.equal(check(r, r.text.replace('혼인한', '혼인신고한')).get('summary.1'), 'coverage')
  assert.ok(check(r, '1월 1일 이후 혼인한 부부는 하반기에 신청하고 3월 2일부터 지급받는다.').size)
  assert.equal(check(row(r.title, '지원금을 신설했다.'), '지원금을 신설했다.').size, 0)
})
test('회사 압수수색과 피의자 신분을 구별하고 본문에 없는 제외 조건을 강요하지 않는다', () => {
  const r = row(
    '기술 유출 혐의로 회사 압수수색',
    '직원이 수사 대상이다. 법인은 피의자 명단에 포함되지 않았다.',
  )
  const summary = '경찰이 회사를 압수수색했다.'
  assert.equal(check(r, summary).get('summary.0'), 'context')
  assert.equal(check(r, summary + ' 법인은 피의자가 아니다.').size, 0)
  assert.equal(check({ ...r, text: summary }, summary).size, 0)
})
test('전국 단위 계획을 지역 사례로 축소하지 않고 지역 기사의 범위는 존중한다', () => {
  const r = row('전국 12개 철도 사업 추진', '전국 12개 구간에서 철도 사업을 추진한다.')
  const local = '가람역을 지하화한다.'
  const bad = check(r, local, '가람역 지하화 사업 추진')
  assert.equal(bad.get('headline.0'), 'headline')
  assert.equal(bad.get('summary.0'), 'coverage')
  assert.equal(check(r, r.text).size, 0)
  assert.equal(check({ ...r, sourceTitle: '가람역 지하화 사업 추진' }, local).size, 0)
})
test('정책 질의에 직접 답변한 기관과 주장 주체를 구분한다', () => {
  const r = row(
    '대통령, 대출 심사 개선 주문',
    '대통령이 심사 지연을 비판했다. 이에 금융위원장은 “이미 대출 심사를 개선하고 있다”고 답했다.',
  )
  assert.equal(check(r, '대통령이 심사 지연을 지적했다.').get('summary.0'), 'context')
  assert.equal(check(r, '대통령이 심사 지연을 지적했다. 금융위원장은 심사를 개선하고 있다고 답했다.').size, 0)
})
test('지수별 종가의 원문 정밀도와 부호만 사용하고 다른 지수나 장중 수치를 빌리지 않는다', () => {
  const r = row(
    '코스피 2%대 하락 마감',
    '코스피는 2% 넘게 내렸다. 코스닥은 전일보다 2.32% 내려 마감했다. 코스피는 전장보다 20포인트(-2.21%) 내려 장을 마쳤다.',
  )
  assert.deepEqual(keyNumbers(r.title, r.text), ['-2.21%'])
  assert.ok(matchesTitle(r, { summary: '코스피는 전장보다 20포인트(-2.21%) 내려 마감했다.' }))
  assert.ok(!matchesTitle(r, { summary: '코스피는 전장보다 20포인트(+2.21%) 올랐다.' }))
  assert.equal(closingRate(r.title, r.text), '-2.21%')
  assert.equal(check(r, '코스피가 2% 하락 마감했다.').get('summary.0'), 'coverage')
  assert.equal(check(r, '코스피가 전장보다 20포인트(-2.21%) 내려 마감했다.').size, 0)
  assert.equal(closingRate(r.title, '코스피는 장중 전일보다 2.21% 하락했다.'), undefined)
  assert.deepEqual(keyNumbers(r.title, '코스피가 2% 하락 마감했다.'), ['2%'])
})
test('반복하는 주어와 번역투 표현을 특정하되 같은 주어 두 번은 허용한다', () => {
  const r = row('총리의 대책 발표', '')
  const main = '김 총리는 회의를 열었다. 김 총리는 지원 일정을 발표했다.'
  assert.equal(check(r, main).size, 0)
  const bad = check(r, main + ' 김 총리는 위원회에 검토를 요청했다. 개인의 부담 개선에 도움이 된다.')
  assert.equal(bad.get('summary.2'), 'wording')
  assert.equal(bad.get('summary.3'), 'wording')
})
test('요약의 어순을 바꿔 되풀이한 배경과 새 정보가 있는 배경을 구분한다', () => {
  const r = row('시청의 청년 지원 발표', '')
  const main = '시청은 청년 일자리 지원 사업 확대 계획을 발표했다.'
  assert.equal(
    check(r, main, r.title, '청년 일자리 지원 사업 확대 계획을 시청은 밝혔다.').get('background.0'),
    'background_repeat',
  )
  assert.equal(check(r, main, r.title, '지역 기업들의 채용이 줄어 청년 실업이 늘었다.').size, 0)
})
test('회의에서 별건을 나열하거나 제목과 요약의 주된 의제가 달라지면 교정한다', () => {
  const r = row('공직자 국정 수행 당부', '국무회의에서 여러 현안을 논의했다.')
  assert.equal(
    check(r, '공직자에게 당부했다. 정상회담을 설명했다. 민생범죄를 논의했다.').get('summary.2'),
    'context',
  )
  const assembly = row('본회의장 야유', '본회의에서 무제한 토론이 열렸다.')
  assert.equal(
    check(assembly, '장관이 인사했다. 무제한 토론이 이어졌다. 의원들은 토론을 계속했다.').get('headline.0'),
    'headline',
  )
})

const title = '시의회 교통비 지원 조례 개정안 의결'
function report(outlet, lean, n) {
  return {
    id: 'a' + n,
    title,
    outlet,
    lean,
    url: 'https://example.org/' + n,
    publishedAt: new Date(1700000000000 + 60000 * n).toISOString(),
  }
}
function edition(n) {
  const a = report('한겨레', 'prog', n)
  return {
    id: 'ev-' + n,
    title,
    category: '사회',
    importance: 6,
    reviewVersion: 2,
    editorialVersion: 4,
    summarySourceUrl: a.url,
    _repUrl: a.url,
    articles: [a],
    outletCount: 1,
    summary: '시의회가 개정안을 의결했다.',
    background: '시민들이 지원 확대를 요청했다.',
    summarizedAt: a.publishedAt,
    publishedAt: a.publishedAt,
  }
}
test('중복본 중 제도 변화와 대상이 분명한 검수본을 출처와 묶어 선택한다', () => {
  const old = edition(1),
    better = edition(2)
  old.outletCount = 20
  better.summary = '시의회가 지원 대상 확대를 의결했다.'
  better.background = '기존에는 학생만 받았지만 개정안이 시행되면 청년도 포함된다.'
  for (const list of [
    [old, better],
    [better, old],
  ]) {
    const [e] = mergeEvents(structuredClone(list))
    assert.equal(e.summary, better.summary)
    assert.equal(e.summarySourceUrl, better.summarySourceUrl)
    assert.equal(e.background, better.background)
  }
})
test('같은 인물·쟁점만 공유하는 기사와 같은 사건의 다른 보도를 분리한다', async () => {
  assert.ok(unrelated('두 정상의 첫 회담 예정', '국방수권법 처리 무산'))
  assert.ok(!unrelated('두 정상의 첫 회담 예정', '첫 회담에서 국방수권법 논의'))
  assert.ok(unrelated('집회로 차량 통행 제한', '다른 지역의 규탄 움직임'))
  const e = edition(1),
    b = report('서울경제', 'cons', 2)
  b.title = '시의회 건물 이전 문제도 논의'
  e.articles.push(b)
  const result = await checkGroups(
    [e],
    {},
    async () => ({ raw: '{"0":"related"}' }),
    'test',
    Date.now() + 60000,
  )
  assert.equal(result.removed[0].url, b.url)
  assert.equal(e.articles.length, 1)
})
test('대표 요약 교체 시 생활 설명과 양쪽 관점은 각자 원래 기사로 연결한다', () => {
  const from = edition(1),
    to = edition(3)
  from.articles.push(report('서울경제', 'cons', 2))
  const side = (a) => ({
    articleId: a.id,
    sourceUrl: a.url,
    lean: a.lean,
    outlet: a.outlet,
    text: '취재 내용',
  })
  from.views = { left: side(from.articles[0]), right: side(from.articles[1]) }
  from.life = [
    {
      topic: '교통비',
      question: '대상은 누구인가요?',
      answer: '학생이에요.',
      basis: '학생이 지원을 받는다.',
    },
  ]
  to.summary = '지원 대상 확대를 의결했다.'
  const [e] = mergeEvents([to, from])
  assert.equal(e.id, to.id)
  assert.equal(e.life[0].sourceUrl, from.summarySourceUrl)
  assert.equal(e.views.left.articleId, e.history[0].id)
  assert.equal(e.views.right.sourceUrl, from.articles[1].url)
  assert.deepEqual(mergeEvents([structuredClone(e)]), [e])
  e.history = []
  prepareEvent(e)
  assert.equal(e.life, undefined)
  assert.equal(e.views, undefined)
})
test('추천 제목 꼬리와 광고 영역만 지우고 정상 문장과 정상 원문 주소를 보존한다', () => {
  const text = '시의회가 청년 지원 조례를 통과시켰다.'
  assert.equal(cleanBody(text + ' [ 내안의 AI 본성 분석 : 추천'), text)
  assert.equal(cleanBody(text + ' ‘추천 기사’ 오늘 소식… 새 소식… 연예 뉴스와 기타 추천…'), text)
  assert.equal(
    cleanBody(text + ' “정말… 아직… 모른다…”라고 답했다.'),
    text + ' “정말… 아직… 모른다…”라고 답했다.',
  )
  assert.equal(decodeEntities('결정hellip; &amp;ldquo;신청&amp;rdquo;'), '결정… “신청”')
  const html =
    '<article>' + text.repeat(8) + '<div class="sponsored">가장 잘 팔리는 상품입니다.</div></article>'
  assert.match(extractBody(html), /조례/)
  assert.doesNotMatch(extractBody(html), /상품/)
  const e = edition(1)
  e.articles[0].url += '?id=1&amp;ref=rss'
  assert.ok(prepareEvent(e).articles[0].url.endsWith('?id=1&ref=rss'))
})
test('최종 저장본에서 잘못된 인용을 보류하고 부분 재작성한 간접화법은 통과시킨다', () => {
  const e = edition(1)
  const r = {
    ...row(title, e.summary + ' ' + e.background),
    id: e.id,
    sourceUrl: e.summarySourceUrl,
    category: e.category,
  }
  const v = {
    headline: '시의회 “지원 확정”',
    summary: e.summary,
    background: e.background,
    importance: 6,
    category: e.category,
  }
  const inspect = (copy) =>
    inspectEdition({ summarizedAt: e.summarizedAt, events: [{ ...e, title: copy.headline }] }, [r], {
      [e.id]: copy,
    })
  assert.ok(inspect(v).findings[0].reasons.includes('evidence'))
  const plan = repairPlan(v, ['headline.0'], 'evidence')
  assert.match(patchPrompt([r], new Map([[e.id, plan]])), /간접화법/)
  const repaired = patchDraft(r, plan, { 'headline.0': title })
  assert.deepEqual(inspect(repaired).findings, [])
})
