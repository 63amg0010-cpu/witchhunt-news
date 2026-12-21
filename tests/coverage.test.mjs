import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pageRows, parseRss, signals, searchPlan, foreignKeywords } from '../scripts/lib-sources.mjs'
import {
  selectCandidates,
  covered,
  auditCoverage,
  coverageWarning,
  impact,
  matchesTopic,
} from '../scripts/lib-coverage.mjs'
import { candidateOrder, categoryCounts, categories, refill } from '../scripts/lib-supply.mjs'
import { assess } from '../scripts/lib-monitor.mjs'
import { notice } from '../scripts/lib-notice.mjs'
import { statusSnapshot } from '../scripts/lib-status.mjs'
import { generate } from '../scripts/lib-ai.mjs'
import { unrelated, followups } from '../shared/story.mjs'
import { prepareEvent } from '../shared/feed.mjs'
import { primaryBody } from '../scripts/lib-article.mjs'

const now = Date.parse('2026-12-21T18:05:00+09:00')
const when = new Date(now - 100000).toISOString()
const empty = { headlines: [], official: [], breaking: [], foreign: [] }
const event = (id, title, category = '사회') => {
  const url = 'https://www.yna.co.kr/view/AKR' + id
  return {
    id: 'ev-' + id,
    title,
    category,
    _repUrl: url,
    articles: [{ outlet: '연합뉴스', url, title, publishedAt: when }],
    publishedAt: when,
    firstSeen: when,
    outletCount: 2,
  }
}
const article = {
  summary: '학교의 학생 보호 방안을 논의했다.',
  background: '학생들의 의견을 들어 왔다.',
  category: '사회',
  importance: 6,
  reviewVersion: 2,
}

test('연합뉴스 헤드라인은 기사별 원문으로 나누고 홈페이지·SBS 편집 영역만 읽는다', () => {
  const rows = pageRows(
    '헤드라인',
    '<p> ■ 정부, 취득세 감면안 발표<br/></p><p>전문보기: <a href="https://www.yna.co.kr/view/AKR123">기사</a><p> ■ 전국 산불 경보 발령</p><a href="https://www.yna.co.kr/view/AKR124">기사</a>',
  )
  assert.equal(rows.length, 2)
  assert.equal(rows[1].url, 'https://www.yna.co.kr/view/AKR124')
  assert.equal(
    pageRows(
      '연합뉴스',
      '<a href="/view/AKR11" data-stat-code="topnews02"><span>정부, 취득세 감면안 발표</span></a><a href="/view/AKR12" data-stat-code="topnews02_related">기타 연관 기사</a>',
    ).length,
    1,
  )
  assert.equal(
    pageRows(
      'SBS',
      '<a href="/news/endPage.do?news_id=N123&plink=TOPLINE"><strong>&#034;폭설&#034; 경보 발령</strong></a>',
    )[0].title,
    '"폭설" 경보 발령',
  )
})
test('정부·국회 날짜는 한국 시간 기준으로 읽고 한국은행 CDATA와 해외 검색어를 확인한다', () => {
  const government = pageRows(
    '정부',
    '<a href="/briefing/pressReleaseView.do?newsId=91"><strong>복지 지원금 신청 안내</strong><span class="source"><span>2026.12.21</span></span></a>',
  )
  assert.equal(Date.parse(government[0].pubDate), Date.parse('2026-12-20T15:00Z'))
  assert.ok(
    pageRows(
      '국회',
      '<a href="/portal/bbs/B0000051/view.do?nttId=99">법사위 법안 의결</a><li>2026-12-21 17:05</li>',
    )[0].url.includes('99'),
  )
  assert.equal(
    parseRss(
      '<item><title>한국은행 기준금리</title><link><![CDATA[https://www.bok.or.kr/view?n=3&b=1]]></link></item>',
      '한국은행',
    )[0].url,
    'https://www.bok.or.kr/view?n=3&b=1',
  )
  assert.deepEqual(foreignKeywords('China restricts Nvidia chips'), ['중국', '엔비디아', '반도체'])
})
test('헤드라인 연결 실패 시 남은 출처로 계속하며 임의 주소의 종합 기사에는 접속하지 않는다', async () => {
  const urls = []
  const result = await signals(
    [{ title: '이 시각 헤드라인', url: 'https://example.org/', outlet: '연합뉴스', pubDate: when }],
    async (url) => {
      urls.push(url)
      if (url.includes('sbs.co.kr'))
        return '<a href="?news_id=N2&plink=TOPNEWS"><strong>서해 인천 여객선 결항</strong></a>'
      throw Error('offline')
    },
    now,
  )
  assert.equal(result.stats.headlineSources, 1)
  assert.equal(result.headlines.length, 1)
  assert.equal(urls.length, 7)
  assert.equal(coverageWarning({ ...result.stats, total: 1, checked: 1 }), '주요뉴스 대조 자료 부족')
})
test('한 매체의 속보는 추가 검색하고 독립 매체가 있는 소식은 중복 요청하지 않는다', () => {
  const title = '[속보] 제주공항 폭설 결항'
  const signal = { ...empty, breaking: [{ title }] }
  const a = { title, outlet: 'KBS', pubDate: new Date().toISOString() }
  assert.equal(searchPlan(signal, [a, a]).length, 1)
  assert.equal(searchPlan(signal, [a, { ...a, outlet: '연합뉴스' }]).length, 0)
  assert.equal(
    searchPlan({ ...empty, foreign: [{ title: 'Korea news', keywords: ['북한', '미사일'] }] }, [])[0].query,
    '북한 미사일',
  )
})
test('같은 형량의 다른 재판과 기관·인물이 다른 사건은 기존 자료에서도 분리한다', () => {
  const e = event(1, '특검, 윤석열 항소심서 징역 5년 구형')
  for (const [i, title] of [
    '홍원식 前남양유업 회장, 2심서 법정구속…징역 5년',
    '11세 학대 목사 징역 12년 선고',
    '이종섭 도피 尹 2심도 징역 5년 구형',
  ].entries())
    e.articles.push({ title, url: 'https://example.org/' + i, outlet: ['경향신문', '동아일보', '뉴시스'][i] })
  prepareEvent(e)
  assert.equal(e.articles.length, 2)
  assert.ok(unrelated('김영수 의원 복지 법안 발의', '이종수 의원 복지 법안 발의'))
  assert.ok(unrelated('교육부 장관 지원 대책 발표', '국방부 장관 지원 대책 발표'))
  assert.equal(unrelated('한은과 기업은행 공동 파업 논의', '기업은행 파업 논의'), false)
  assert.ok(
    !covered(
      { title: '한국은행 이익금 출연 논란' },
      { title: '한국은행 이전 논란', summary: '한국은행의 이전 문제를 논의했다.' },
    ),
  )
})
test('120건 안에서 각 분야와 후속·생활·공식·외신·주요뉴스가 요약 단계까지 우선된다', () => {
  const many = Array.from({ length: 170 }, (_, i) => ({ ...event(i, '지역 축제 ' + i), outletCount: 8 }))
  const featured = event(210, '학교폭력 대입 반영 기준 변경')
  const flash = event(212, '[단독] 제약사 신약 임상시험 착수')
  const official = event(213, '가계대출 지원 기준 변경')
  const abroad = event(214, '중국 엔비디아 반도체 수출')
  const all = [
    ...many,
    featured,
    flash,
    official,
    abroad,
    ...categories.map((c, i) => event(i + 300, '전문 분야 ' + i, c)),
  ]
  const p = selectCandidates(
    all,
    {
      ...empty,
      headlines: [{ title: featured.title }],
      official: [{ title: official.title }],
      foreign: [{ title: 'China Nvidia', keywords: ['중국', '엔비디아'] }],
    },
    now,
  )
  assert.equal(p.events.length, 120)
  assert.ok(Object.values(categoryCounts(p.events)).every((n) => n >= 1))
  assert.ok(
    p.priorities[flash.id].breaking && p.priorities[official.id].official && p.priorities[abroad.id].foreign,
  )
  assert.ok(impact(featured.title) > impact(many[0].title))
  const selected = candidateOrder(p.events, categoryCounts([]), p.priorities)
  assert.ok(selected.indexOf(featured) < 12)
  assert.ok(!matchesTopic({ title: '도서관 개정안 가결' }, '도서관 개정안 부결'))
})
test('예고 대신 본문에서 확인한 표결 결과만 선택한다', async () => {
  const e = event(1, '도서관 지원 개정안 표결 예정')
  e.articles.push({
    title: '도서관 지원 개정안 가결',
    publishedAt: new Date(now).toISOString(),
    url: 'https://example.org/2',
  })
  assert.equal(followups(e).length, 1)
  assert.equal(await primaryBody(e, async () => '도서관 지원 개정안은 표결할 예정이다.', now), null)
  assert.ok((await primaryBody(e, async () => '도서관 지원 개정안이 가결됐다.', now)).followup)
  assert.equal(covered({ title: '도서관 지원 개정안 가결' }, e), false)
})
test('주요 기사 재작성은 하나씩 검수하고 명시적 근거 부족을 무시하지 않는다', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'wh-major-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const rows = ['a', 'b', 'c'].map((id) => ({
    id,
    major: true,
    headlineTarget: true,
    title: '학생 보호',
    category: '사회',
    text: '학생 보호 방안',
  }))
  const report = {},
    calls = []
  const askAI = async (batch, issues, timeout, feedback) => {
    calls.push(batch.map((r) => r.id))
    const rejected = Object.fromEntries(batch.map((r) => [r.id, r.id === 'c' ? 'insufficient' : 'readable']))
    if (calls.length === 1)
      return { reason: 'ai_quality', raw: '{}', failures: new Map(Object.entries(rejected)) }
    assert.deepEqual(feedback, ['readable'])
    const { reviewVersion, ...copy } = article
    return { raw: JSON.stringify({ [batch[0].id]: copy }) }
  }
  const result = await generate(rows, false, { dir, report, askAI })
  assert.deepEqual(calls, [['a', 'b', 'c'], ['a'], ['b']])
  assert.equal(report.majorRewrites, 2)
  assert.equal(result.count, 2)
})
test('분야와 주요뉴스 예비 기사는 기존 발행 수량을 충족해도 보충한다', () => {
  const ready = Array.from({ length: 25 }, (_, i) => ({ ...event(i, '학생 보호'), ...article }))
  const reserve = [{ ...event(100, '시청 결산'), headlineTarget: true }, event(101, '투자자 보호', '주식')]
  assert.equal(refill(ready, reserve, now)(new Map()).length, 2)
})
test('공개 기록에는 반영 건수만 남기고 회차별 경고를 기존 감시에 연결한다', () => {
  const yes = { ...event(1, '학교 학생 보호 방안'), ...article }
  const no = event(2, '항공 운임 인상')
  const partial = { ...event(3, '도서관 개정안 표결 예정'), ...article }
  const plan = {
    stats: { headlineSources: 2, secret: 'hide' },
    headlines: [
      { title: yes.title, ids: [yes.id] },
      { title: no.title, ids: [no.id] },
      { title: '도서관 개정안 가결', url: partial._repUrl, ids: [partial.id] },
    ],
  }
  const result = auditCoverage(plan, [yes, no, partial], [no], [{ position: 1, reasons: ['facts'] }])
  assert.deepEqual(
    result.outcomes.map((o) => o.stage),
    ['covered', 'held', 'partial'],
  )
  assert.equal(result.decisions[1].reasons[0], 'facts')
  const record = statusSnapshot({
    state: 'ok',
    coverage: result.stats,
    live: true,
    github: true,
    problems: [],
    startedAt: new Date(now).toISOString(),
  })
  assert.equal(record.coverage.percent, 33)
  assert.equal(record.coverage.secret, undefined)
  const { flags, time } = assess(record, null, now + 60000)
  assert.equal(notice(record, time, flags).alerts[0].code, 'low_coverage')
  assert.equal(coverageWarning({ ...record.coverage, total: 10, included: 7 }), '')
  assert.equal(coverageWarning(undefined), '')
})
test('대표 기사에 빠진 핵심 결과가 다른 매체에 있으면 해당 기사의 본문을 검수한다', async () => {
  const e = event(13, '홍원식 전 남양유업 회장, 2심서 징역 5년')
  const src = {
    title: '홍원식 전 남양유업 회장, 횡령·배임 2심서 법정구속',
    outlet: '뉴시스',
    url: 'https://www.newsis.com/123',
    publishedAt: when,
  }
  e.articles.push(src)
  const plan = selectCandidates(
    [e],
    {
      ...empty,
      headlines: [
        { title: '배임 홍원식 남양 전 회장 항소심 법정구속', url: 'https://www.yna.co.kr/view/AKR177' },
      ],
    },
    now,
  )
  assert.equal(plan.priorities[e.id].source, src.url)
  const copy = await primaryBody(e, async (url) => url, now, src)
  assert.equal(copy.sourceUrl, src.url)
  assert.equal(copy.alternate, true)
})
