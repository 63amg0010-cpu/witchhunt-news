import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { readJson, saveJson, repo } from '../scripts/lib-files.mjs'
import { generate } from '../scripts/lib-ai.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { mergeEvents, prepareEvent } from '../shared/feed.mjs'
import { unrelated, followups } from '../shared/story.mjs'
import { primaryBody, sourceMatches } from '../scripts/lib-article.mjs'
import { readerProblems, echoes } from '../scripts/lib-reader.mjs'
import { inspectEdition, needsRewrite, hold } from '../scripts/lib-edition.mjs'
import { screen } from '../scripts/lib-review.mjs'
import { notice } from '../scripts/lib-notice.mjs'
import { assess } from '../scripts/lib-monitor.mjs'
import { enrich } from '../scripts/lib-context.mjs'
import { statusSnapshot } from '../scripts/lib-status.mjs'
import { createEditor } from '../scripts/lib-editor.mjs'
import { mkdtempSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

const source = (title, outlet, n) => ({
  title,
  outlet,
  url: 'https://example.org/news/' + n,
  publishedAt: new Date(Date.UTC(2026, 11, 21, n)).toISOString(),
})
const event = (title, articles) => ({
  id: 'ev-first',
  category: '사회',
  title,
  importance: 7,
  articles,
  _repUrl: articles[0].url,
  summarySourceUrl: articles[0].url,
  reviewVersion: 2,
  summarizedAt: '2026-12-21T05:00:00Z',
  summary: '특검 출범을 앞두고 있다.',
  background: '수사팀이 인력 지원을 요청했다.',
})
test('이미 검수한 예고 기사도 같은 특검의 후속 보도를 찾아 출처와 함께 바꾼다', async () => {
  const a = source('조작기소 특검 오늘 출범', '서울신문', 1)
  const b = source('조작기소 특검, 출범했다', '뉴시스', 4)
  const c = source('선관위 특검도 출범했다', 'SBS', 5)
  const e = event('조작기소 특검 출범 예정', [a, b, c])
  assert.deepEqual(followups(e), [b])
  assert.equal(needsRewrite(e), true)
  const text = '조작기소 특검이 개소식을 열고 수사에 착수했다.'
  const row = await primaryBody(e, async (url) => (url === b.url ? text : '기존 예고'))
  assert.equal(row.text, text)
  assert.ok(sourceMatches({ ...row, title: b.title, eventTitle: e.title }, e))
  assert.equal(await primaryBody(e, async (url) => (url === a.url ? '이전 예고' : '')), null)
  assert.equal(await primaryBody(e, async () => '출범 예정일을 발표했다.'), null)
  assert.deepEqual(
    followups({ ...e, articles: [a, { ...b, title: '조작기소 특검, 개소식 일정 발표했다' }] }),
    [],
  )
  assert.equal(readerProblems(row, e).get('summary.0'), 'outdated')
  assert.equal(followups({ ...e, summarySourceUrl: b.url }).length, 0)
})
test('다른 기관의 노조, 다른 지역의 공격과 서로 다른 주가지수는 구분한다', () => {
  for (const [a, b] of [
    ['산업은행 노조 파업 투표', '기업은행 노조 파업 투표'],
    ['한은 노조 지방 이전 반대', '기업은행 노조 지방 이전 반대'],
    ['사우디 제다 드론 공격', '우크라이나 드론 공격 크름 대교 통제'],
    ['코스닥 장 초반 1.83% 상승', '코스피 1% 상승'],
    ['코스닥 장 초반 1.83% 상승', '[특징주] 삼성전자 강세'],
  ]) {
    assert.equal(unrelated(a, b), true)
    const first = source(a, '서울신문', 1),
      other = source(b, 'SBS', 2)
    const ev = prepareEvent(event(a, [first, other]))
    assert.equal(ev.articles.length, 1)
    assert.equal(mergeEvents([ev, { ...event(b, [other]), id: 'ev-second' }]).length, 2)
  }
  assert.equal(unrelated('코스닥 1.83% 상승', '코스피·코스닥 동반 상승'), false)
})
test('시세의 정확한 거래 시각, 장중 제목 및 종가 구분', () => {
  const title = '인터엑스 상장 첫날 178.75% 상승'
  const row = { title, text: '오전 9시 28분 기준 인터엑스는 178.75% 오른 2만2300원에 거래됐다.' }
  const copy = {
    headline: title,
    summary: '인터엑스가 178.75% 상승했다.',
    background: '기관 수요 예측 경쟁률은 낮았다.',
  }
  assert.equal(readerProblems(row, copy).get('summary.0'), 'market_time')
  assert.equal(readerProblems(row, copy).get('headline.0'), 'market_time')
  const good = { ...copy, headline: '인터엑스 장중 178.75% 상승', summary: row.text }
  assert.equal(readerProblems(row, good).size, 0)
  const two = { ...row, text: '오전 9시 기준 150% 올랐다. ' + row.text }
  assert.equal(readerProblems(two, good).size, 0)
  assert.equal(
    readerProblems(two, { ...good, summary: row.text.replace('9시 28분', '9시') }).get('summary.0'),
    'market_time',
  )
  assert.equal(
    readerProblems(row, { ...good, summary: row.text.replace('오전', '오후') }).get('summary.0'),
    'market_time',
  )
  assert.equal(
    readerProblems(row, { ...good, summary: '178.75% 오른 가격에 마감했다.' }).get('summary.0'),
    'market_time',
  )
  assert.equal(
    readerProblems(
      { title: '코스닥 종가', text: '코스닥은 상승 마감했다.' },
      { ...copy, headline: '코스닥 종가', summary: '코스닥이 1% 상승 마감했다.' },
    ).size,
    0,
  )
})
test('조사 표본과 기간, 직전 조사 대비 변화 및 추적 조사의 출발 집단이 필요하다', () => {
  const row = {
    title: '국정 지지율 조사',
    text: '14일부터 18일까지 유권자 2천517명을 조사했다. 지난주보다 3.9%포인트 하락해 29.3%였다.',
  }
  const copy = {
    headline: row.title,
    summary: '지지율은 29.3%였다.',
    background: '유권자를 대상으로 조사했다.',
  }
  assert.deepEqual([...readerProblems(row, copy).values()], ['survey', 'baseline'])
  assert.equal(
    readerProblems(row, {
      ...copy,
      summary: '지지율은 직전 주 조사보다 3.9%포인트 내린 29.3%였다.',
      background: '14일부터 18일까지 유권자 2천517명을 조사했다.',
    }).size,
    0,
  )
  const cohort = {
    title: '저소득 청년 18.9%',
    text: '2017년부터 2024년까지 청년을 추적했다. 2017년 저소득층 중 18.9%가 8년 내내 저소득층에 머물렀다. 2023년 조사도 있다.',
  }
  const v = {
    headline: cohort.title,
    summary: '저소득 청년의 18.9%가 저소득을 유지했다.',
    background: '청년을 2024년까지 추적했다.',
  }
  assert.equal(readerProblems(cohort, v).get('summary.0'), 'cohort')
  assert.equal(
    readerProblems(cohort, { ...v, summary: '2017년 저소득층이던 청년 18.9%가 저소득층에 머물렀다.' }).size,
    0,
  )
})
test('부자연스러운 비교와 같은 내용의 배경을 교정 대상으로 돌린다', () => {
  assert.ok(echoes('시가 도서관 건립을 승인했다.', '시가 도서관 건립을 승인했습니다.'))
  const v = {
    headline: '지자체 도서관 건립 계획',
    summary: '시가 도서관 건립을 승인했다.',
    background: '시가 도서관 건립을 승인했습니다.',
    importance: 5,
  }
  let issue
  screen({ editorialVersion: 3, title: v.headline, text: v.summary }, v, (reason) => {
    issue = reason
  })
  assert.equal(issue, 'background_repeat')
  assert.equal(
    readerProblems(null, { ...v, summary: '기관은 453억원어치를 판 금액보다 더 많이 샀다.' }).get(
      'summary.0',
    ),
    'wording',
  )
})
test('최종 검사는 신규 기사의 실제 저장 문구와 검수 결과를 대조하고 기존 기사도 확인한다', () => {
  const title = '도서관 신축 예산 의결',
    a = source(title, '서울신문', 1)
  const e = {
    ...event(title, [a]),
    summary: '시의회가 도서관 신축을 승인했다.',
    background: '주민들의 청원이 이어졌다.',
  }
  const old = { ...e, id: 'ev-old', summarizedAt: '2026-12-20T03:00:00Z' }
  const feed = { events: [e, old], summarizedAt: e.summarizedAt }
  const rows = [{ id: e.id, title, text: e.summary, sourceUrl: a.url }]
  const proof = { [e.id]: { ...e, headline: e.title } }
  assert.deepEqual(inspectEdition(feed, rows, proof), { checked: 2, findings: [] })
  e.summary = '누군가 고쳐 쓴 내용이다.'
  assert.equal(inspectEdition(feed, rows, proof).findings[0].reasons[0], 'verdict')
  hold(e)
  assert.equal(inspectEdition(feed, rows, proof).checked, 1)
  assert.equal(e.reviewVersion, undefined)
})
test('반복 생활 설명은 한 번 재작성 후 별도 근거 검수, 무관한 수치는 제외한다', async () => {
  for (const valid of [true, false]) {
    const ev = {
      ...event('지역 버스 요금', [source('버스 요금', '서울신문', 1)]),
      summary: '시내버스 기본요금이 그대로 유지된다.',
      background: '청소년 요금은 별도로 결정할 예정이다.',
    }
    const repeated = {
      kind: 'life',
      from: 1,
      topic: '교통비',
      question: '요금이 달라지나요?',
      answer: '시내버스 기본요금이 그대로 유지됩니다.',
      first: 1,
    }
    const next = {
      ...repeated,
      question: '청소년 요금도 결정됐나요?',
      answer: valid ? '청소년에게 적용할 금액은 아직 정해지지 않았어요.' : '요금이 50% 올라요.',
      first: 2,
    }
    const ok = { c0: { supported: true, safe: true, direct: true } }
    const report = { aiCalls: 0 }
    const outputs = [[repeated], ok, [next], ok]
    await enrich(
      [ev],
      new Set([ev.id]),
      async () => ({ raw: JSON.stringify(outputs.shift()) }),
      report,
      Infinity,
    )
    assert.equal(ev.life?.[0].answer, valid ? next.answer : undefined)
    assert.equal(report.contextMetrics.lifeRepeated, 1)
    assert.equal(report.contextMetrics.lifeRewritten, valid ? 1 : 0)
    assert.equal(report.aiCalls, valid ? 4 : 3)
  }
})
test('관점이 없는 초안과 검수에서 발언자 차이만 발견된 초안을 구분한다', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'wh-contrast-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const report = { limitMinutes: 35, problems: [] }
  const left = '왼쪽 신문은 공원 조성 비용을 기사에서 강조했다.'
  const right = '오른쪽 신문은 녹지 부족 문제를 기사에서 강조했다.'
  const row = {
    id: 'a',
    text: '도시에서 공원 조성 예산이 통과됐다.',
    category: '사회',
    views: {
      left: { text: left, outlet: '가', sourceUrl: 'https://a.kr', lean: 'prog' },
      right: { text: right, outlet: '나', sourceUrl: 'https://b.kr', lean: 'cons' },
    },
  }
  const v = {
    summary: '시가 공원을 조성한다. 공원 예산이 통과됐다.',
    background: '주민들이 요청했다. 녹지가 부족했다.',
    importance: 5,
    category: '사회',
  }
  const verdict = {
    facts: true,
    people: true,
    numbers: true,
    context: true,
    readable: true,
    score: 4,
    quote: row.text,
    speakerOnly: true,
    contrast: false,
  }
  const answers = [
    { a: v },
    { k0: verdict },
    { a: { ...v, issue: '사업비', viewLeft: left, viewRight: right } },
    { k0: verdict },
  ]
  const edit = createEditor({
    dir,
    report,
    writePrompt: () => '',
    call: async () => ({ raw: JSON.stringify(answers.shift()) }),
  })
  for (let n = 0; n < 2; n++) await edit([row], false, 60000, [])
  const { contrastDrafts: stats } = statusSnapshot(report)
  assert.equal(stats.noDifference, 1)
  assert.equal(stats.speakerOnly, 1)
  assert.equal(stats.approved, 0)
})
test('헤르메스는 회차와 단계와 사유로 구별하고 건수만 바뀐 경우 같은 키를 유지한다', () => {
  const start = '2026-12-21T03:05:00Z',
    now = Date.parse('2026-12-21T04:30:00Z')
  const make = (n) => {
    const s = {
      state: 'partial',
      stage: 'deploy',
      live: true,
      github: true,
      startedAt: start,
      requested: 20,
      summaries: 12,
      problems: ['기사 품질 기준 미달'],
      rejections: { summaries: { market_time: n, survey: 1 }, issues: { survey: 2 } },
    }
    const { time, flags } = assess(s, null, now)
    return notice(s, time, flags)
  }
  const a = make(1),
    b = make(4)
  assert.equal(a.state, 'ALERT')
  const keys = (r) => r.alerts.map((x) => x.key)
  assert.deepEqual(keys(a), keys(b))
  assert.ok(keys(a).includes('2026-12-21 12:05|summaries.market_time'))
  assert.ok(keys(a).includes('2026-12-21 12:05|issues.survey'))
  assert.equal(new Set(keys(a)).size, a.alerts.length)
  const extra = notice(null, a.time, ['새 원인 하나', '새 원인 둘'])
  assert.notEqual(extra.alerts[0].key, extra.alerts[1].key)
  assert.equal(notice(null, a.time, [], true).state, 'WAIT')
  assert.equal(notice(null, a.time, []).state, 'OK')
})

test('후속 원문을 파일로 저장한 뒤 실제 적용 명령을 거쳐도 검수한 출처와 문구가 일치한다', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'wh-apply-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  mkdirSync(join(dir, 'public'))
  const a = source('조작기소 특검 오늘 출범', '서울신문', 1)
  const b = source('조작기소 특검, 출범했다', '뉴시스', 4)
  const e = event('조작기소 특검 출범 예정', [a, b])
  hold(e)
  const v = {
    headline: '조작기소 특검, 수사 착수',
    summary: '조작기소 특검이 개소식을 열고 수사에 착수했다.',
    background: '특검팀은 수사 인력을 모집하고 있다.',
    category: '사회',
    importance: 6,
  }
  const row = {
    id: e.id,
    title: b.title,
    eventTitle: e.title,
    editorialVersion: 3,
    category: e.category,
    ...(await primaryBody(e, async () => v.summary + ' ' + v.background)),
  }
  saveJson(join(dir, 'public', 'feed.json'), { events: [e] })
  saveJson(join(dir, '_articles.json'), [row])
  const result = await generate([row], false, {
    dir,
    askAI: async () => ({ raw: JSON.stringify({ [row.id]: v }) }),
  })
  assert.equal(result.count, 1)
  execFileSync(process.execPath, [join(repo, 'scripts', 'apply-summaries.mjs')], {
    env: { ...process.env, WITCHHUNT_WORK: dir },
  })
  const feed = readJson(join(dir, 'public', 'feed.json'))
  assert.equal(feed.events[0].title, v.headline)
  assert.equal(feed.events[0].summarySourceUrl, b.url)
  assert.deepEqual(inspectEdition(feed, [row], readJson(join(dir, '_summaries.json'))), {
    checked: 1,
    findings: [],
  })
})
test('마감 보도는 같은 거래일의 실제 종가 본문이 있어야 한다', async () => {
  const a = source('코스닥 장 초반 상승', '서울신문', 1)
  const b = source('코스닥 상승 마감', '뉴시스', 7)
  const next = source('코스닥 하락 마감', '서울신문', 31)
  const e = { ...event(a.title, [a, b, next]), summary: '코스닥은 장중 상승했다.' }
  assert.deepEqual(followups(e), [b])
  assert.equal(await primaryBody(e, async () => '거래소가 종가 예상치를 발표했다.'), null)
  assert.equal((await primaryBody(e, async () => '코스닥이 1% 상승 마감했다.')).sourceUrl, b.url)
})
test('후속 본문에 조사 예정과 조사 진행, 개관 예고와 개관 완료를 구별한다', async () => {
  for (const [before, after, wrong] of [
    ['선관위 특검 사무총장 재조사 예정', '선관위 특검 사무총장 소환했다', '선관위 특검이 출범했다.'],
    ['시립도서관 개관 예정', '시립도서관 개관했다', '시립도서관이 일정을 발표했다.'],
  ]) {
    const a = source(before, '서울신문', 1),
      b = source(after, '뉴시스', 2)
    const e = { ...event(before, [a, b]), summary: before }
    assert.deepEqual(followups(e), [b])
    assert.equal(await primaryBody(e, async () => wrong), null)
    assert.equal((await primaryBody(e, async () => after)).sourceUrl, b.url)
  }
})
