import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { cluster, detachConflicts } from '../scripts/lib-groups.mjs'
import { unrelated } from '../shared/story.mjs'
import { mergeEvents } from '../shared/feed.mjs'
import { memory, seedMemory } from '../scripts/lib-memory.mjs'
import { fingerprint } from '../scripts/lib-article-checks.mjs'
import { saveJson } from '../scripts/lib-files.mjs'
import { verifiedReader } from '../scripts/lib-backup.mjs'
import { primaryBody } from '../scripts/lib-article.mjs'
import { selectCandidates, improvedCoverage } from '../scripts/lib-coverage.mjs'
import { refill, issueStrength } from '../scripts/lib-supply.mjs'
import { issuePlan, issueEvidence } from '../scripts/lib-issue-plan.mjs'
import { candidate, original, createEditor } from '../scripts/lib-editor.mjs'
import { generate, prompt } from '../scripts/lib-ai.mjs'
import { screen } from '../scripts/lib-review.mjs'
import { groundedNumbers } from '../scripts/lib-dates.mjs'
import { assess, delivery, delivered } from '../scripts/lib-monitor.mjs'
import { hermesNotice } from '../scripts/lib-notice.mjs'
import { daily, trend } from '../scripts/lib-daily.mjs'
const temp = (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'witchhunt-replay-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}
const time = '2026-12-24T09:05:06Z'
const now = Date.parse(time)
const court = '서울중앙지법 판사들, 대법원장 탄핵소추에 우려 표명'
const campus = '포스텍 학생총회, 대법원장 탄핵소추 규탄 결의안 가결'
const a = (n, title, outlet = '연합뉴스') => ({
  url: 'https://example.org/' + n,
  title,
  outlet,
  lean: 'center',
  pubDate: time,
  publishedAt: time,
})
const source = a(1, court)
const row = {
  id: 'e',
  sourceUrl: source.url,
  title: court,
  text: '서울중앙지법 판사들이 대법원장 탄핵소추에 우려를 표명했다.',
}
const event = {
  id: 'ev-1',
  title: court,
  _repUrl: source.url,
  articles: [source, a(2, court, 'SBS')],
  publishedAt: time,
  category: '사회',
  outletCount: 2,
}
const valid = {
  importance: 7,
  category: '사회',
  summary: '시의회가 도서관 건립을 의결했다.',
  background: '시민들이 도서관 건립을 요청했다.',
  reviewVersion: 2,
}
test('판사회와 학생총회는 같은 쟁점이어도 분리하고 같은 학교의 표기는 통합한다', () => {
  const list = [...event.articles, a(3, campus), a(4, campus.replace('포스텍', '포항공대'), 'SBS')]
  assert.deepEqual(
    cluster(list).map((g) => g.length),
    [2, 2],
  )
  assert.equal(
    mergeEvents([
      structuredClone(event),
      { ...event, id: 'ev-3', _repUrl: list[2].url, title: campus, articles: list },
    ]).length,
    2,
  )
  assert.equal(unrelated('서울행정법원 판사들, 탄핵소추 반대', '서울행정법원 “탄핵소추 단호히 반대”'), false)
  assert.equal(
    unrelated('국회 측, 탄핵심판 대법관 증인 신청', '국회 대리인단, 탄핵심판 전현직 대법관들 증인 신청'),
    false,
  )
})
test('다른 인물·기관·지역·행동은 분리하고 양쪽이 함께 나온 보도는 남긴다', () => {
  for (const [x, y] of [
    ['김철수 시장 신규 교통 대책 발표', '박영희 시장 신규 교통 대책 발표'],
    ['서울시 청년 지원금 지급', '부산시 청년 지원금 지급'],
    ['미 의회 반도체 수출 통제 법안 가결', '비트코인 거래가 하락'],
    ['서강대 학생총회 대법원장 규탄 결의', campus],
    ['서울중앙지법 판사회의 의견 발표', '부산지법 판사회의 의견 발표'],
    ['학생총회 표결 가결', '대학생 도심 행진 시작'],
  ])
    assert.ok(unrelated(x, y), x)
  assert.ok(!unrelated('서울·부산 지원금 확대', '서울 지원금 확대'))
})
test('동일 사건·원문 보류 기록은 갱신 기사와 다른 사건을 막지 않고 36시간 후 만료한다', (t) => {
  const dir = temp(t),
    prior = memory(dir, now)
  prior.track(row, 'mismatch')
  prior.save()
  const restored = memory(dir, now + 6 * 3600000)
  assert.ok(restored.blocked(row.sourceUrl, row.title, row.text))
  assert.ok(!restored.blocked(row.sourceUrl, campus, row.text))
  assert.ok(!restored.blocked(row.sourceUrl, row.title, row.text + ' 결론이 바뀌었다.'))
  assert.ok(!memory(dir, now + 36 * 3600000).blocked(row.sourceUrl, row.title, row.text))
  const saved = readFileSync(join(dir, 'source-memory.json'), 'utf8')
  assert.doesNotMatch(saved, /example|판사|대법원장/)
})
test('직전 회차와 일치하는 보류만 승계하며 일시적인 계정 오류는 원문을 차단하지 않는다', (t) => {
  const dir = temp(t)
  saveJson(join(dir, '_articles.json'), [row])
  const x = {
    position: 1,
    kind: 'summaries',
    chars: row.text.length,
    ref: fingerprint(row.sourceUrl),
    reasons: ['insufficient'],
  }
  seedMemory(dir, { finishedAt: time, requested: 1, articleChecks: [x] }, now + 1000)
  const prior = memory(dir, now + 1000)
  assert.ok(prior.blocked(row.sourceUrl, row.title, row.text))
  prior.track(row)
  prior.track(row, 'ai_timeout')
  assert.ok(!prior.blocked(row.sourceUrl, row.title, row.text))
})
test('단순 편집 실패는 한 번 더 기회를 주고 동일 회차의 중복 기록은 두 회차로 세지 않는다', (t) => {
  const dir = temp(t),
    first = memory(dir, now)
  first.track(row, 'date')
  first.track(row, 'date')
  first.save()
  assert.ok(!first.blocked(row.sourceUrl, row.title, row.text))
  const second = memory(dir, now + 100)
  second.track(row, 'date')
  assert.ok(second.blocked(row.sourceUrl, row.title, row.text))
})
test('본문과 사건이 충돌하면 AI 호출 전에 막고 보류된 원문은 다른 매체로 대체한다', async (t) => {
  const counts = {},
    prior = memory(temp(t), now)
  assert.equal(await verifiedReader(event, async () => campus, counts)(source.url), '')
  prior.track(row, 'mismatch')
  const alt = await primaryBody(
    event,
    verifiedReader(event, async () => row.text, counts, prior),
    now,
  )
  assert.equal(alt.sourceUrl, event.articles[1].url)
  assert.equal(counts.repeatSkipped, 1)
  assert.equal(counts.bodyMismatch, 1)
})
test('잘못 연결된 현재·과거 기사를 원래 사건에서 분리해 독립된 복수 매체 후보로 복구한다', () => {
  const e = { ...event, articles: [...event.articles, a(3, campus)], history: [a(4, campus, 'SBS')] }
  const moved = detachConflicts([e])
  assert.equal(moved.length, 2)
  assert.equal(cluster(moved)[0].length, 2)
  assert.equal(e.articles.length, 2)
})
test('보관 기사 수가 충분해도 탈락 수만큼 예비 후보를 보충하고 목표 달성 후 중단한다', () => {
  const ready = Array.from({ length: 35 }, (_, i) => ({
    ...valid,
    id: String(i),
    title: '시의회 신규 예산 의결',
    category: ['정치', '경제', '사회', '국제', '주식', '크립토', '예측시장'][i % 7],
  }))
  const more = Array.from({ length: 7 }, (_, i) => ({ ...event, id: 'extra' + i }))
  const add = refill([...ready, ...more], more.slice(), now, null, 5)
  const picked = new Map()
  for (const n of [4, 1, 0]) {
    const batch = add(picked)
    assert.equal(batch.length, n)
    for (const r of batch) picked.set(r.id, valid)
  }
})
test('기존 요약에서 빠진 핵심 사실은 해당 매체 원문으로만 보완하고 기존 주요 사실도 지킨다', () => {
  const old = {
    ...event,
    ...valid,
    title: '홍원식 전 남양유업 회장, 2심서 징역 5년',
    summarySourceUrl: source.url,
  }
  const h = { title: '배임 홍원식 남양 전 회장 항소심 법정구속' }
  old.articles = [a(1, old.title), a(2, '홍원식 전 남양유업 회장, 횡령·배임 2심서 법정구속', 'SBS')]
  const plan = selectCandidates([old], { headlines: [h], official: [], foreign: [] }, now)
  assert.equal(plan.priorities[old.id].source, old.articles[1].url)
  assert.ok(plan.priorities[old.id].revisit)
  assert.ok(improvedCoverage([h], old, { ...old, title: h.title }, [0]))
  assert.ok(!improvedCoverage([h], old, old, [0]))
  assert.ok(
    !improvedCoverage(
      [h, { title: '시의회가 도서관 건립을 의결했다.' }],
      old,
      { ...old, title: h.title, summary: '법원이 판단했다.' },
      [0],
    ),
  )
})
test('재판 해설은 당사자에게 생긴 변화만으로도 검수하며 근거 없는 수치는 계속 차단한다', () => {
  const draft = {
    title: '형사 재판 무죄 판결',
    oneLine: '재판부가 무죄를 선고했어요.',
    whatHappened: '검찰이 기소했어요. 법원에서 증인을 불렀어요.',
    meaning: '증거가 충분하지 않았어요. 진술이 달랐어요.',
    impact: '피고인은 석방됐어요.',
    watch: '검찰은 항소를 검토해요.',
    terms: [],
    intents: [{ label: '증언', text: '법원이 진술을 대조했어요.' }],
  }
  const r = {
    eventId: 'x',
    editorialVersion: 4,
    title: draft.title,
    mainText: Object.values(draft).join(' '),
  }
  r.issuePlan = issuePlan(r)
  assert.equal(r.issuePlan.kind, '재판')
  assert.ok(screen(r, draft))
  assert.equal(screen(r, { ...draft, impact: '피고인은 7명이에요.' }), null)
  assert.equal(issuePlan({ title: '한미 정상회담' }).kind, '외교')
  assert.equal(issuePlan({ title: '지원금 신청 안내' }).kind, '정책')
  assert.match(prompt([r], true), /판단과 그 이유/)
})
test('해설은 길이만 긴 자료보다 이유와 영향, 다음 절차가 별도 문장에 있는 후보가 앞선다', () => {
  const rich = {
    title: '지원금 신청',
    mainText:
      '정부는 가계 부담을 줄이기 위해 제도를 마련했다. 지원 대상은 지역 청년이다. 신청은 하반기에 시작될 예정이다. 신청 창구는 구청에 마련된다. 소득 증빙 서류를 준비해야 한다. 온라인 접수는 별도 공지를 통해 안내한다.',
  }
  assert.ok(issueEvidence(rich).complete)
  assert.ok(
    issueStrength(rich) >
      issueStrength({
        title: '모임',
        mainText: Array.from(
          { length: 21 },
          (_, i) => '참석자는 회의장에서 순서대로 발언했다 ' + i + '.',
        ).join(' '),
      }),
  )
})
test('두 번 반려된 기사만 다른 모델로 다시 쓰고 기존 모델의 독립 검수를 통과해야 채택한다', async (t) => {
  const dir = temp(t),
    report = { limitMinutes: 35 },
    calls = []
  const r = {
    ...row,
    editorialVersion: 4,
    category: '사회',
    text: '가람시가 도서관을 개관했다. 주민들이 공공도서관 개관을 요청했다.',
    title: '가람시 도서관 개관',
  }
  const draft = {
    ...valid,
    headline: r.title,
    summary: '가람시가 도서관을 개관했다.',
    background: '주민들이 개관을 요청했다.',
  }
  const askAI = createEditor({
    dir,
    report,
    writePrompt: prompt,
    call: async (input, model) => {
      calls.push(model)
      const [item] = JSON.parse(input.split('\n').at(-1))
      if (item.drafts) {
        const evidence = Object.fromEntries(
          Object.keys(item.drafts[0].units).map((k) => [k, { source: 'text', quote: r.text }]),
        )
        return {
          raw: JSON.stringify({
            k0: {
              facts: true,
              people: true,
              context: true,
              numbers: true,
              readable: true,
              neutral: true,
              aligned: true,
              fix: [],
              quote: r.text,
              score: 5,
              evidence,
            },
          }),
        }
      }
      if (item.keys)
        return {
          raw: JSON.stringify({
            e: { patch: { 'headline.0': model === candidate ? r.title : '가람시 도서관 개관!' } },
          }),
        }
      return { raw: JSON.stringify({ e: { ...draft, headline: '가람시 도서관 개관!' } }) }
    },
  })
  const result = await generate([r], false, { dir, report, askAI })
  assert.deepEqual(calls, [original, original, candidate, original])
  assert.equal(result.count, 1)
  assert.equal(report.crossAccepted, 1)
  assert.equal(report.model, original)
})
test('기간 양 끝과 단위 표기는 맞추되 중간 날짜·기간·금액과 부호를 섞지 않는다', () => {
  assert.ok(groundedNumbers('2026년 12월 24일', '2026년 12월 22일(화)부터 24일까지'))
  assert.ok(!groundedNumbers('12월 23일', '12월 22일부터 24일까지'))
  assert.ok(!groundedNumbers('12월 2일', '12월 22일부터 2일 동안'))
  assert.ok(groundedNumbers('3000만 원, 12km, 4kg', '3천만원, 12킬로미터, 4킬로그램'))
  assert.ok(!groundedNumbers('300만원', '3천만원'))
  assert.ok(!groundedNumbers('1.2%', '1.2퍼센트포인트'))
  assert.ok(!groundedNumbers('1.2%p', '-1.2퍼센트포인트'))
})
const state = {
  startedAt: time,
  finishedAt: '2026-12-24T09:30:00Z',
  state: 'partial',
  github: true,
  live: true,
  uploaded: true,
  requested: 24,
  summaries: 18,
  issueTarget: 2,
  issues: 1,
  issueRequests: 6,
  problems: ['기사 품질 기준 미달'],
  coverage: { checked: 1, total: 31, included: 20, headlineSources: 2 },
  rejections: { summaries: { mismatch: 2 } },
}
test('운영 장애와 급격한 요약 실패는 매번 경고한다', () => {
  for (const changes of [
    { live: false },
    { github: false },
    { uploaded: false },
    { summaries: 0 },
    { summaries: 9 },
    { state: 'failed' },
    { problems: ['로그인 실패'] },
  ]) {
    const s = { ...state, ...changes, daily: { date: '2026-12-24' } }
    const { flags } = assess(s, null, now)
    assert.ok(delivery(s, '2026-12-24 06:05', flags).length)
  }
  assert.ok(delivered(state))
  assert.deepEqual(
    delivery({ ...state, daily: { date: '2026-12-24' } }, '2026-12-24 06:05', ['운영 사이트 조회 실패']),
    ['운영 사이트 조회 실패'],
  )
})
test('하루 네 번 모두 품질 주의여도 기존 헤르메스 형식으로 한 번만 보고한다', (t) => {
  const dir = temp(t)
  for (const h of [0, 6, 12, 18]) {
    const ms = now + (h - 18) * 3600000
    const s = {
      ...state,
      startedAt: new Date(ms).toISOString(),
      finishedAt: new Date(ms + 1200000).toISOString(),
    }
    s.daily = daily(s, dir)
    const { flags, time } = assess(s, null, ms)
    const out = hermesNotice(s, time, delivery(s, time, flags))
    assert.equal(out.state, h === 18 ? 'ALERT' : 'OK')
    if (h === 18) {
      assert.equal(out.alerts.length, 1)
      assert.equal(out.alerts[0].code, 'ai_quality')
      assert.match(out.alerts[0].message, /4\/4회.*72\/96건.*4\/8건.*80\/124건.*불일치 8건/)
    }
  }
})
test('직전 회차 대비 변화와 반복 보류 수만 공개하고 원문 주소는 제외한다', (t) => {
  const dir = temp(t),
    s = { ...state, articleChecks: [{ kind: 'summaries', ref: 'abc', reasons: ['mismatch'] }] }
  assert.equal(trend(s, dir).priorRuns, 0)
  const next = trend({ ...s, startedAt: 'next', summaries: 24 }, dir)
  assert.equal(next.summaryChange, 25)
  assert.equal(next.repeated, 1)
  assert.doesNotMatch(JSON.stringify(next), /abc|mismatch/)
})
