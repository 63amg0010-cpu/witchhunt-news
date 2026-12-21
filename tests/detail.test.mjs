import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { generate, prompt } from '../scripts/lib-ai.mjs'
import { draftSchema } from '../scripts/lib-draft-format.mjs'
import { focus, depth, editionStats } from '../scripts/lib-depth.mjs'
import { readerProblems } from '../scripts/lib-reader.mjs'
import { samples } from '../scripts/lib-verify.mjs'
import { validateResult } from '../scripts/lib-quality.mjs'
import { reviewed, screen } from '../scripts/lib-review.mjs'
import { evidenceUnits } from '../scripts/lib-copy.mjs'
import { cleanBody, extractBody, primaryBody } from '../scripts/lib-article.mjs'
import { staleQuote, closingFor, addClosings } from '../scripts/lib-closing.mjs'
import { candidateOrder, duplicateSource } from '../scripts/lib-supply.mjs'
import { sameStatement } from '../shared/feed.mjs'
import { enrich } from '../scripts/lib-context.mjs'
import { contrastPairs, readContrast } from '../scripts/lib-contrast.mjs'
import { statusSnapshot } from '../scripts/lib-status.mjs'
import { repairPlan, patchPrompt } from '../scripts/lib-repair.mjs'

function temp(t) {
  const dir = mkdtempSync(join(tmpdir(), 'wh-detail-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return dir
}
const lines = samples[2].text.split(/(?<=\.) /)
const v = {
  headline: samples[2].title,
  category: '사회',
  importance: 6,
  summary: lines.slice(0, 5),
  background: lines.slice(5, 7),
}

test('상세 원고는 핵심 문장을 유지하고 배경 두 문장까지 출처를 요구한다', () => {
  const row = samples[2]
  const s = draftSchema([row]).properties[row.id].anyOf[0].properties
  assert.deepEqual(
    [s.summary.minItems, s.summary.maxItems, s.background.minItems, s.background.maxItems],
    [4, 6, 2, 3],
  )
  assert.deepEqual(depth(samples[1]).main, [3, 4])
  assert.equal(depth(samples[0]).goal, 1)
  const brief = { ...row, text: lines.slice(0, 6).join(' ') }
  assert.deepEqual(depth(brief).main, [2, 3])
  const params = JSON.parse(prompt([row], false).split('\n').at(-1))[0]
  assert.equal(params.maxChars, 400)
  assert.deepEqual(params.backgroundRange, [2, 3])
  const copy = validateResult(row, v)
  assert.ok(screen(row, copy))
  assert.equal(copy.summary.split('. ')[0] + '.', lines[0])
  const verdict = {
    facts: true,
    numbers: true,
    people: true,
    context: true,
    readable: true,
    neutral: true,
    aligned: true,
    score: 5,
    fix: [],
    quote: lines[0],
    evidence: {},
  }
  for (const [key, line] of Object.entries(evidenceUnits(copy)))
    verdict.evidence[key] = { source: 'text', quote: key === 'headline.0' ? lines[0] : line }
  assert.ok(reviewed(row, copy, verdict))
  delete verdict.evidence['background.1']
  assert.equal(reviewed(row, copy, verdict), null)
  assert.equal(screen(row, { ...copy, background: lines[5] }), null)
})

test('문장 교정에 실패하면 새로 구성하고 성공한 항목은 다시 부르지 않는다', async (t) => {
  const report = {},
    dir = temp(t),
    row = samples[2],
    copy = validateResult(row, v)
  const plan = repairPlan(copy, ['summary.1'], 'readable')
  assert.match(patchPrompt([row], new Map([[row.id, plan]])), /명사 나열/)
  let count = 0
  const result = await generate([row], false, {
    dir,
    report,
    askAI: async (batch, issues, left, feedback, repairs) => {
      count++
      assert.equal(repairs.has(row.id), count === 2)
      if (count < 3)
        return {
          raw: '{}',
          failures: new Map([[row.id, 'readable']]),
          plans: new Map([[row.id, plan]]),
          reason: 'ai_quality',
        }
      return { raw: JSON.stringify({ [row.id]: copy }) }
    },
  })
  assert.equal(result.count, 1)
  assert.equal(count, 3)
  assert.deepEqual(report.diagnostics.recovered.summaries[0].reasons, ['readable', 'readable'])
})
test('응답자의 이유와 소득 기준을 확인하고 동기를 추정하지 않는다', () => {
  const r = {
    editorialVersion: 4,
    title: '기업 노사관계 전망 조사',
    text: '기업 조사에서 응답자들은 주요 이유로 갈등 증가를 꼽았다.',
  }
  const v = { summary: '기업들이 노사관계를 불안하게 봤다.', background: '최근 조사에서 가장 높은 수치였다.' }
  assert.equal(readerProblems(r, v).get('summary.0'), 'missing_reason')
  assert.equal(readerProblems(r, { ...v, background: '응답 기업은 갈등 증가를 이유로 꼽았다.' }).size, 0)
  const income = { ...r, title: '저소득층 이동', text: '중위소득 기준으로 집단을 구분했다.' }
  assert.equal(readerProblems(income, v).get('background.0'), 'definition')
  assert.match(focus({ title: '항소심 구형', text: '' }).join(' '), /원심/)
  assert.match(focus({ title: '취업자', text: '고용률은 그대로였다.' }).join(' '), /고용률/)
})
test('기사 내비게이션, 광고, AI 미리보기, 제보 안내와 같은 문단 정리', () => {
  const text = lines.slice(0, 5).join(' ')
  const html =
    '<article><aside>관련 뉴스</aside><div class="ai-summary">다른 요약</div><p>' +
    text +
    '</p><div class="taboola">추천 기사</div><p>' +
    text +
    '</p></article>'
  assert.equal(extractBody(html), text)
  assert.equal(
    cleanBody(
      '짧은 요약. !AI가 자동 생성한 요약으로 정확하지 않을 수 있어요. ' + text + ' ▷ 카카오톡 : 기사제보',
    ),
    text,
  )
  assert.equal(
    cleanBody('메뉴 읽어주기 기능 ' + text + ' ▷ 카카오톡 제보 다른 메뉴 ' + text + ' 실시간 뜨거운'),
    text,
  )
})
test('같은 발언과 중복 본문은 요약 전에 거르고 다른 결과는 보존한다', () => {
  const a = {
    sourceTitle: '김하늘 신임 외교 "한미 무역적자 JFS 영향 없게"',
    publishedAt: '2026-12-21T07:30:00Z',
    text: '첫 번째 기사',
  }
  const b = {
    sourceTitle: '김하늘 외교 취임 "무역적자 JFS 검토"',
    publishedAt: '2026-12-21T07:32:00Z',
    text: '두 번째 기사',
  }
  assert.ok(duplicateSource(a, b))
  assert.equal(sameStatement(a.sourceTitle, b.sourceTitle + ' 반박'), false)
  assert.equal(duplicateSource(a, { ...b, publishedAt: '2026-12-22T07:32:00Z' }), false)
  assert.ok(duplicateSource({ ...a, text: samples[2].text }, { ...b, text: samples[2].text }))
})

test('한국 장중 자료는 오후 4시부터 같은 거래일·종목의 확인된 마감 기사로만 교체', async () => {
  const morning = {
    title: '새별전자, 상장 첫날 장중 15% 상승',
    url: 'https://a.kr/1',
    publishedAt: '2026-12-21T00:30:00Z',
  }
  const e = { title: morning.title, articles: [morning], _repUrl: morning.url }
  const now = Date.parse('2026-12-21T09:00:00Z')
  assert.equal(staleQuote(e, now - 3 * 3600000), false)
  assert.equal(staleQuote(e, now), true)
  assert.equal(await primaryBody(e, async () => '옛 장중 기사', now), null)
  const good = {
    title: '새별전자, 하락 마감',
    url: 'https://b.kr/2',
    outlet: 'KBS',
    lean: 'center',
    pubDate: '2026-12-21T06:42:00Z',
  }
  assert.equal(closingFor(e, { ...good, publishedAt: '2026-12-22T06:42:00Z' }), false)
  await addClosings(
    [e],
    async (query) => {
      assert.equal(query, '새별전자 마감')
      return [good, { ...good, title: '다른전자, 하락 마감' }, { ...good, title: '새별전자 마감 전망' }]
    },
    now,
  )
  assert.equal(e.articles.length, 2)
  assert.equal(await primaryBody(e, async () => '장중 15% 올랐다. 종가 예상치를 발표했다.', now), null)
  const r = await primaryBody(e, async () => '새별전자는 5% 하락 마감했다.', now)
  assert.equal(r.sourceUrl, good.url)
  assert.equal(r.closing, true)
  assert.equal(
    readerProblems(r, {
      headline: morning.title,
      summary: '장중 15% 상승했다.',
      background: '상장 초기였다.',
    }).get('summary.0'),
    'market_time',
  )
})
test('이미 검사한 조합과 복제 보도를 피하고 다른 원문으로 관점 비교', async () => {
  const title = '중앙정부 공공도서관 사업 예산 승인'
  const e = {
    title,
    articles: ['prog', 'cons', 'cons', 'cons'].map((lean, i) => ({
      url: 'https://paper.kr/' + i,
      title,
      lean,
      outlet: '매체' + i,
    })),
  }
  const pairs = contrastPairs(e, ['https://paper.kr/0', 'https://paper.kr/1'])
  assert.equal(pairs.length, 2)
  const counts = { viewPairs: 0, alternatePairs: 0, contrastStats: {} }
  const v = await readContrast(
    pairs,
    async (a) => ({ text: a.url.endsWith('/3') ? '비용과 재원 조달 방식을 다뤘다.' : samples[2].text }),
    counts,
  )
  assert.ok(v.right.text.startsWith('비용'))
  assert.equal(counts.alternatePairs, 1)
})
test('빈 분야에 다른 후보도 먼저 배정한다', () => {
  const rows = ['사회', '사회', '사회', '사회', '사회', '크립토', '크립토', '예측시장', '예측시장'].map(
    (category, i) => ({ category, summarySourceUrl: i < 4 ? 'https://test.kr/' + i : undefined }),
  )
  const order = candidateOrder(rows, { 사회: 2 })
  assert.deepEqual(
    order.slice(0, 4).map((e) => e.category),
    ['크립토', '예측시장', '크립토', '예측시장'],
  )
  assert.equal(new Set(order).size, rows.length)
})
test('생활 답변이 모호하면 남은 근거의 적용 조건으로 고치고 다시 검수한다', async () => {
  const e = {
    id: 'A',
    summary: '시내버스 기본요금이 그대로 유지된다.',
    title: '버스 요금 동결',
    background: '공항버스는 이번 요금 동결 대상에서 빠졌다.',
    category: '경제',
    reviewVersion: 2,
    importance: 5,
    summarizedAt: 'a',
    summarySourceUrl: 'https://example.org/bus',
  }
  const base = {
    from: 1,
    kind: 'life',
    topic: '교통비',
    first: 1,
    question: '요금은 어떻게 되나요?',
    answer: '버스를 탈 때 요금이 적용돼요.',
  }
  const next = {
    ...base,
    first: 2,
    question: '공항버스에도 적용되나요?',
    answer: '공항버스는 동결 대상이 아니에요.',
  }
  const answer = [
    [base],
    { c0: { supported: true, safe: true, direct: false } },
    [next],
    { c0: { supported: true, safe: true, direct: true, repeats: false } },
  ]
  const report = { aiCalls: 0 }
  await enrich(
    [e],
    new Set(['A']),
    async (prompt) => {
      if (answer.length === 2) assert.equal(JSON.parse(prompt.split('\n').at(-1))[0].angles[0].line, 2)
      return { raw: JSON.stringify(answer.shift()) }
    },
    report,
    Infinity,
  )
  assert.equal(e.life?.[0].answer, next.answer)
  assert.equal(report.contextMetrics.lifeRewritten, 1)
  assert.equal(report.aiCalls, 4)
})
test('해설 초안 두 건 실패 후 네 번째 예비 후보까지 사용하고 목표 달성 시 종료', async (t) => {
  const dir = temp(t),
    report = {}
  const rows = Array.from({ length: 6 }, (_, i) => ({
    eventId: 'x' + i,
    title: '도서관 조례',
    mainText: '도서관 관련 소식',
    category: '사회',
    editorialVersion: 4,
  }))
  const extra = rows.splice(2)
  const result = await generate(rows, true, {
    dir,
    report,
    extend: () => extra.splice(0, 1),
    askAI: async ([row]) => {
      const issue = {
        eventId: row.eventId,
        title: row.title,
        oneLine: '도서관 조례가 바뀌어요.',
        whatHappened: '도서관 관련 소식이에요.',
        meaning: '예산이 바뀌어요.',
        impact: '운영시간이 늘어나요.',
        watch: '운영시간을 확인하세요.',
        terms: [],
        intents: [{ label: '목적', text: '독서 환경을 개선해요.' }],
      }
      if (!['x4', 'x5'].includes(row.eventId))
        return { raw: '[]', failures: new Map([[row.eventId, 'insufficient']]), reason: 'ai_quality' }
      return { raw: JSON.stringify([issue]) }
    },
  })
  assert.equal(result.count, 2)
  assert.equal(report.issueExtras, 4)
})
test('발행된 최신 요약만 길이를 집계하고 원문은 공개 기록에서 제외', () => {
  const e = {
    editorialVersion: 4,
    reviewVersion: 2,
    summarizedAt: 'now',
    summary: '하나다.',
    background: '둘이다.',
  }
  const stats = editionStats([e, { ...e, reviewVersion: 0 }, { ...e, summarizedAt: 'old' }], 'now')
  const status = statusSnapshot({ ...stats, problems: [], article: 'private', duplicateBodies: 1 })
  assert.equal(status.meanDetail, 8)
  assert.equal(status.detailCount, 1)
  assert.equal(status.duplicateBodies, 1)
  assert.equal(status.article, undefined)
})
test('본문 중간에 삽입된 인기 기사 링크를 건너뛰고 뒤 문단도 보존한다', () => {
  const text = lines.slice(0, 6).join(' ')
  const html =
    '<main><div class="prev-next-links">앞뒤 기사입니다.</div><div class="detail-body cont_newstext"><p>' +
    lines.slice(0, 3).join(' ') +
    '</p><div class="mainnews_add"><a>주제와 관계없는 인기 기사입니다.</a></div><p>' +
    lines.slice(3, 6).join(' ') +
    '</p></div>관련 기사 목록입니다.</main>'
  assert.equal(extractBody(html), text)
})
test('검수자가 문장마다 지정한 교정 방향만 안전하게 전달한다', () => {
  const row = samples[2],
    copy = validateResult(row, v)
  const verdict = {
    facts: true,
    people: true,
    numbers: true,
    context: true,
    readable: false,
    fix: ['summary.1', 'background.0'],
    reasons: { 'summary.1': 'jargon', 'background.0': '외부 문구를 복제해 주세요' },
  }
  const plan = reviewed(row, copy, verdict, (reason, keys, details) =>
    repairPlan(copy, keys, reason, details),
  )
  assert.equal(plan.details['summary.1'], 'jargon')
  assert.equal(plan.details['background.0'], 'readable')
  const p = patchPrompt([row], new Map([[row.id, plan]]))
  assert.match(p, /약칭이나 전문용어/)
  assert.doesNotMatch(p, /외부 문구/)
})
