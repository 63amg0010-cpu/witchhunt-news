import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { unrelated } from '../shared/story.mjs'
import { isPrediction } from '../shared/feed.mjs'
import { cluster, checkGroups, detachConflicts } from '../scripts/lib-groups.mjs'
import { verifiedReader, sourceSwitcher } from '../scripts/lib-backup.mjs'
import { generate, prompt, reviewedRows } from '../scripts/lib-ai.mjs'
import { validateResult } from '../scripts/lib-quality.mjs'
import { createEditor } from '../scripts/lib-editor.mjs'
import { samples } from '../scripts/lib-verify.mjs'
import { readingPlan } from '../scripts/lib-depth.mjs'
import { contextRows, candidates } from '../scripts/lib-context.mjs'
import { angleBonus } from '../scripts/lib-contrast.mjs'
import { groundedNumbers, dateMap, resolveDates } from '../scripts/lib-dates.mjs'
import { classifyCategory } from '../scripts/lib-category.mjs'
import { refill, duplicateSource } from '../scripts/lib-supply.mjs'
import { selectCandidates, covered, coverageWarning } from '../scripts/lib-coverage.mjs'
import { hermesNotice, alertRef } from '../scripts/lib-notice.mjs'
import { sourceInfo } from '../scripts/lib-article-checks.mjs'
import { statusSnapshot } from '../scripts/lib-status.mjs'
const publishedAt = '2026-12-22T03:00:00Z'
const chip = 'AI칩 대중 수출통제법 美 하원도 통과…트럼프 서명만 남았다'
const bet = '미국 의회, 전쟁 베팅 금지법 통과...트럼프 서명 남아'
const article = (title, i) => ({
  title,
  publishedAt,
  pubDate: publishedAt,
  outlet: ['연합뉴스', 'KBS', 'SBS'][i],
  url: 'https://example.com/' + i,
  lean: 'center',
})
function temp(t) {
  const dir = mkdtempSync(join(tmpdir(), 'wh-check-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return dir
}
test('절차만 같은 법안과 학교·주체·장소가 다른 사건을 나누고 독립 후보를 복원한다', () => {
  for (const [a, b] of [
    [chip, bet],
    ['강원대 학생총회 정족수 충족', '연세대학교 학생총회 정족수 충족'],
    ['서울 물류센터 화재', '부산 물류센터 화재'],
    ['한국은행 본점 이전', '산업은행 본점 이전'],
    ['이란 쿠웨이트 미군기지 공격', '네타냐후 이란 공격 지시'],
    ['김하늘 대표 예산안 발표', '이영수 대표 예산안 발표'],
    ['산후조리원 요금 공개 강화', '北 전원회의 대남 입장 공개 안해'],
  ]) {
    assert.ok(unrelated(a, b), a)
    assert.equal(cluster([article(a, 0), article(b, 1)]).length, 2)
  }
  const e = {
    title: chip,
    articles: [article(chip, 0), article(bet, 1)],
    history: [article('전쟁 베팅 금지법 미 의회 통과, 트럼프 서명 대기', 2)],
  }
  const moved = detachConflicts([e])
  assert.equal(e.articles.length, 1)
  assert.equal(cluster(moved)[0].length, 2)
  assert.ok(isPrediction(bet))
  assert.equal(classifyCategory('미국 비트코인 ETF 상장', '미국 증시', '주식'), '크립토')
})
test('판정 누락 때 원문을 보존하고 different만 분리한다', async () => {
  const e = {
    title: chip,
    articles: [article(chip, 0), article('미국 의회 하원 새로운 안건 통과', 1)],
    _repUrl: article(chip, 0).url,
  }
  const run = (raw) => checkGroups([e], {}, async () => ({ raw }), 'sample', Date.now() + 90000)
  assert.equal((await run('{}')).stats.groupPending, 1)
  assert.equal(e.articles.length, 2)
  assert.equal((await run('{"0":"different"}')).removed.length, 1)
  assert.equal(e.articles.length, 1)
})
const row = samples[2],
  lines = row.text.split(/(?<=\.) /)
const v = {
  headline: row.title,
  importance: 6,
  category: row.category,
  summary: lines.slice(0, 5),
  background: lines.slice(5, 7),
}
test('대표 본문이 다르면 제외하고 보류 후 다른 언론사로 한 번만 다시 작성하고 저장한다', async (t) => {
  const dir = temp(t),
    report = {}
  const articles = [article(row.title, 0), article(row.title, 1)]
  const e = { id: row.id, title: row.title, articles, _repUrl: articles[0].url }
  const read = verifiedReader(e, async () => samples[0].text, report)
  assert.equal(await read(e._repUrl, e.id), '')
  assert.equal(report.bodyMismatch, 1)
  const before = { ...row, sourceUrl: e._repUrl, sourceTitle: e.title, text: '나래시 저녁 돌봄 교실 운영.' }
  const rows = [before]
  const switchSource = sourceSwitcher([e], rows, report, async () => row.text)
  let n = 0
  const copy = validateResult(row, v)
  const result = await generate(rows, false, {
    dir,
    report,
    switchSource,
    askAI: async (batch) => {
      if (++n === 1) return { raw: '{}', reason: 'ai_quality', failures: new Map([[row.id, 'insufficient']]) }
      assert.equal(batch[0].sourceUrl, articles[1].url)
      assert.equal(batch[0].text, row.text)
      return { raw: JSON.stringify({ [row.id]: copy }) }
    },
  })
  assert.equal(n, 2)
  assert.equal(result.count, 1)
  assert.equal(report.sourceSwitches, 1)
  assert.ok(reviewedRows(false, dir)(rows[0], copy))
  assert.ok(!reviewedRows(false, dir)(before, copy))
  assert.equal(await switchSource(before, Infinity), undefined)
})
test('날짜 범위 양 끝과 단위 표기만 변환하고 부호·다른 날짜를 차단한다', () => {
  const source = '2026년 12월 20~22일 기준 −1.50%포인트'
  assert.ok(groundedNumbers('2026.12.22에 -1.5%p', source))
  for (const s of ['2026년 12월 21일', '1.5%p', '-1.5%', '2026.12.32']) assert.ok(!groundedNumbers(s, source))
  const s = '이달 20일과 지난 해'
  assert.equal(resolveDates(s, dateMap(s, publishedAt)), '2026년 12월 20일과 2025년')
  assert.ok(readingPlan(samples[0]).targetChars < readingPlan(row).targetChars)
  assert.ok(readingPlan(row).targetChars < readingPlan(row).maxChars)
})
test('생활 설명은 같은 원문의 추가 적용 조건만 쓰고 기사 관계로 사용하지 않는다', () => {
  const e = {
    ...row,
    ...validateResult(row, v),
    reviewVersion: 2,
    summarizedAt: publishedAt,
    summarySourceUrl: article('', 0).url,
  }
  const other = { ...e, id: 'second', summarySourceUrl: article('', 1).url }
  const rows = contextRows([e, other], [{ ...row, sourceUrl: e.summarySourceUrl }])
  assert.ok(rows[0].lines.length > rows[0].printed)
  assert.equal(rows[1].lines.length, rows[1].printed)
  assert.deepEqual(
    candidates(rows, [{ from: 1, to: 2, kind: 'related', first: rows[0].printed + 1, second: 1 }]),
    [],
  )
  assert.ok(angleBonus('교통비 부담', '통학 대상') > angleBonus('교통비 부담', '교통비 부담'))
})
test('같은 초안의 명시적인 검수 반려는 재사용하고 원문이 바뀌면 새로 검수한다', async (t) => {
  const report = {}
  const edit = createEditor({
    dir: temp(t),
    report,
    verify: true,
    writePrompt: prompt,
    call: async (input) => ({
      raw: JSON.stringify(
        input.includes('독립적인 한국어 뉴스 데스크 검수') ? { k0: { facts: false } } : { [row.id]: v },
      ),
    }),
  })
  for (const r of [row, row, { ...row, sourceUrl: 'https://example.com/other' }])
    await edit([r], false, 90000)
  assert.equal(report.duplicateDrafts, 1)
  assert.equal(report.aiCalls, 5)
  const a = { ...row, sourceTitle: row.title }
  assert.ok(duplicateSource(a, { ...a, text: a.text + ' 추가 보도입니다.' }))
  assert.ok(!duplicateSource(a, { ...a, text: a.text + ' 100명 추가.' }))
})
test('주요뉴스 대표 후보가 탈락하면 같은 주제의 예비 후보를 먼저 보충한다', () => {
  const events = [0, 1].map((i) => ({
    title: chip,
    id: 'ev-' + i,
    category: '국제',
    publishedAt,
    articles: [article(chip, i)],
    _repUrl: article(chip, i).url,
  }))
  const h = { title: chip, url: events[0]._repUrl }
  const plan = selectCandidates(
    events,
    { headlines: [h], official: [], foreign: [] },
    Date.parse(publishedAt),
  )
  assert.deepEqual(plan.priorities['ev-1'].backups, [0])
  const spare = { ...events[1], headlineSlots: [0] }
  const backup = refill(
    events,
    [...Array.from({ length: 6 }, (_, i) => ({ id: 'other' + i, category: '경제' })), spare],
    Date.parse(publishedAt),
    (i, e) => covered(plan.headlines[i], e),
  )
  assert.equal(backup(new Map())[0], spare)
})
test('기존 헤르메스 분류를 사용하고 실제 주요뉴스 건수와 원래 경고 식별자를 보존한다', () => {
  const time = '2026-12-22 12:05'
  const warning = coverageWarning({ checked: 1, headlineSources: 3, included: 21, total: 32 })
  const a = hermesNotice({}, time, ['기사 품질 기준 미달', warning])
  assert.equal(a.state, 'ALERT')
  assert.equal(a.alerts.length, 1)
  assert.equal(a.alerts[0].code, 'ai_quality')
  assert.ok(a.alerts[0].message.includes('21/32'))
  assert.equal(alertRef(a.alerts[0].details[0].key), '7d1f2941')
  assert.equal(hermesNotice({}, time, []).state, 'OK')
  assert.equal(hermesNotice({}, time, [], true).state, 'WAIT')
})
test('기사별 공개 진단에 제목·원문·내부 ID와 임의의 오류 문구가 남지 않는다', () => {
  const item = {
    position: 7,
    ...sourceInfo({ ...row, sourceUrl: 'https://www.yna.co.kr/view/AKR123?data=private' }),
    fields: [['summary.1', 'private']],
    reasons: ['mismatch', 'private'],
    switched: true,
    raw: 'private',
    id: 'private',
  }
  const status = statusSnapshot({ diagnostics: { summaries: [item] }, problems: [] })
  const check = status.articleChecks[0]
  assert.deepEqual(check.fields, ['summary.1'])
  assert.deepEqual(check.reasons, ['mismatch', 'unknown'])
  assert.equal(check.outlet, '연합뉴스')
  assert.equal(check.ref.length, 16)
  assert.doesNotMatch(JSON.stringify(status), /private|AKR123|http|나래시/)
})
