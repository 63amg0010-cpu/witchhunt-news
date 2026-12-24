import { sourceKey, mergeEvents } from '../shared/feed.mjs'
import { unrelated, followups, prospective } from '../shared/story.mjs'
import { differentOutcome } from '../shared/topics.mjs'
import { isPublishable } from './lib-quality.mjs'
import { categories } from './lib-supply.mjs'

export function articleKey(raw) {
  const key = sourceKey(raw)
  if (/^https:\/\/www\.yna\.co\.kr\/view\/AKR\d+/.test(key)) return key.split('?')[0]
  if (/^https:\/\/news\.sbs\.co\.kr\/news\/endPage\.do/.test(key)) {
    const id = new URL(key).searchParams.get('news_id')
    if (id) return 'https://news.sbs.co.kr/news/endPage.do?news_id=' + id
  }
  return key
}
const normalize = (s) =>
  s
    .toLowerCase()
    .replace(/한국은행/g, '한은')
    .replace(/학교\s*폭력/g, '학폭')
    .replace(/항소심/g, '2심')
    .replace(/尹/g, '윤석열')
    .replace(/靑/g, '청와대')
    .replace(/曺/g, '조희대')
    .replace(/피격\s*사건/g, '피격')
    .replace(/민주당|더불어민주당/g, '민주당')
    .replace(/조작\s*기소\s*특검/g, '조작기소 특검')
    .replace(/저소득층/g, '저소득')
    .replace(/대입에/g, '대입')
    .replace(/美/g, '미국')
const compact = (s) => normalize(s).replace(/[^가-힣a-z0-9]/g, '')
const stop =
  /^(?:참고|보도참고자료|보도자료|단독|속보|종합|영상|오늘|내일|오후|오전|기자|전국|대한|이번|올해|내년|관련|따른|위한|발표|추진|입장|결과|예정|지원|기준|개최|실시|대상|대책|검찰|법원|경찰|정부|국회|의원|장관|대통령|회장|대표|논란|가능성|필요|논의|이후|법안에|없어|한다|주도로|공동의|주도|모든|위해|당일|오늘부터|일부|정면|자료|여부|[0-9]+심(?:서|은|도|서도)|징역|선고|구형|[0-9]+(?:심|시|년|월|일|명|건|위|차|기)?)$/
export function topicWords(s) {
  return [
    ...new Set(
      (normalize(s).match(/[가-힣a-z0-9]{2,}/g) || [])
        .map((t) => t.replace(/^(.{2,}?)(?:에서|으로|에게|들은|에는|을|를|에|와|과|는|은)$/, '$1'))
        .filter((t) => !stop.test(t)),
    ),
  ]
}
// 제목에서 두 단서 이상을 요구한다. 반대 결과나 예고를 최종 결과로 세지 않는다.
const outcomes = [
  /답변서/,
  /이익금|출연금/,
  /고발/,
  /학생총회|학생회|대학가/,
  /선서/,
  /법관대표회의/,
  /감면/,
  /선고유예/,
  /체포/,
  /접수/,
  /시행/,
  /반발|반대|비판/,
  /가결|통과|의결/,
  /부결/,
  /법정구속/,
  /구형/,
  /기각/,
  /반박/,
  /철회/,
  /타결/,
  /취소/,
  /확정/,
  /착수|개시|시작|돌입/,
]
export function matchesTopic(row, title, strict = false) {
  if (!title) return false
  if (row.keywords) return row.keywords.every((w) => title.toLowerCase().includes(w.toLowerCase()))
  const s = row.title
  if (s === title) return true
  const y = compact(title)
  const words = topicWords(s)
  const hits = words.filter((w) => y.includes(w))
  const short = words.length <= 3
  if (hits.length < 2 || (!short && hits.length === 2 && hits.join('').length < (strict ? 7 : 6)))
    return false
  if (strict && words.length >= 5 && hits.length < 3 && !hits.some((w) => w.length >= 5)) return false
  if (unrelated(s, title) || differentOutcome(s, title)) return false
  const focus = compact(s)
  if (strict && outcomes.some((re) => re.test(focus) && !re.test(y))) return false
  return !strict || !prospective.test(title.split(/[.!?]/)[0]) || prospective.test(s)
}
export function impact(title) {
  if (
    /대피|재난|경보|도로 통제|교통 통제|단수|정전|운행 중단|리콜|감염병|산불|지진|폭우|폭설|한파|침수/.test(
      title,
    )
  )
    return 24
  if (
    /취득세|소득세|세액공제|연말정산|세제|감면|연금|건강보험|보험료|전세|월세|대출|기준금리|전기료|공공요금|교통비|지원금|최저임금|실업급여|육아|돌봄|대입|수능|학폭|학교폭력|의료비|물가|개인정보 유출|보이스피싱|파업/.test(
      title,
    )
  )
    return 17
  return 0
}
export function linksTo(row, e) {
  if (unrelated(row.title, e.title)) return false
  const key = articleKey(row.url)
  return (
    (key && [...e.articles, ...(e.history || [])].some((a) => articleKey(a.url) === key)) ||
    matchesTopic(row, e.title) ||
    e.articles.some((a) => matchesTopic(row, a.title))
  )
}
export function covered(row, e) {
  // 연결 목록만 일치하면 최신 요약으로 인정하지 않는다.
  const text = e.title + ' ' + e.summary
  return matchesTopic(row, e.title, true) || matchesTopic(row, text, true)
}
// 같은 사건을 다시 편집할 때 기존 주요 사실을 잃거나 새 사실을 보완하지 못하면 이전 검수본을 유지한다.
export function improvedCoverage(headlines, old, next, slots) {
  return (
    slots.some((i) => headlines[i] && !covered(headlines[i], old) && covered(headlines[i], next)) &&
    headlines.every((h) => !covered(h, old) || covered(h, next))
  )
}
export const candidateLimit = 120
export function selectCandidates(events, signals, now = Date.now()) {
  const priorities = {}
  const bySignal = signals.headlines.map((row) => ({ ...row, ids: [] }))
  const rows = events.slice()
  for (const e of rows) {
    const follow = followups(e).length > 0
    const minutes = (now - Date.parse(e.publishedAt)) / 60000
    const breaking =
      minutes >= 0 && minutes <= 360 && [e, ...e.articles].some((a) => /\[(속보|단독)\]/.test(a.title))
    const urls = new Set(e.articles.map((a) => articleKey(a.url)).filter(Boolean))
    const headlines = bySignal.filter(
      (row) =>
        !unrelated(row.title, e.title) &&
        (matchesTopic(row, e.title) ||
          urls.has(articleKey(row.url)) ||
          e.articles.some((a) => matchesTopic(row, a.title, true))),
    )
    for (const row of headlines) row.ids.push(e.id)
    const official = signals.official.some((row) => matchesTopic(row, e.title))
    const foreign = signals.foreign.some((row) => matchesTopic(row, e.title))
    const life = impact(e.title)
    const major = follow || breaking || life >= 17 || official
    const score =
      (follow ? 65 : 0) +
      (breaking ? 21 : 0) +
      life +
      (official ? 17 : 0) +
      (foreign ? 12 : 0) +
      Math.min(e.outletCount || 0, 10) * 2 +
      (minutes <= 360 ? 10 : minutes <= 720 ? 5 : 0) +
      (e.importance || 0)
    priorities[e.id] = { score, major, follow, breaking, life, official, foreign, headlines: 0 }
  }
  // 한 사건의 연관 기사 여러 개가 다른 사건의 요약 자리를 밀어내지 않도록 한다.
  for (const [slot, h] of bySignal.entries()) {
    const key = articleKey(h.url)
    const members = rows.filter((e) => h.ids.includes(e.id))
    if (
      members.some(
        (e) => e.reviewVersion === 2 && isPublishable(e) && covered(h, e) && !priorities[e.id].follow,
      )
    )
      continue
    const affinity = (e) =>
      (key && articleKey(e._repUrl) === key ? 100 : 0) +
      (matchesTopic(h, e.title, true) ? 50 : 0) +
      (key && e.articles.some((a) => articleKey(a.url) === key) ? 25 : 0) +
      (e.articles.some((a) => matchesTopic(h, a.title, true)) ? 20 : 0) +
      (matchesTopic(h, e.title) ? 15 : 0) +
      Math.min(e.articles.length, 10)
    const ranked = members
      .filter((e) => (!isPublishable(e) || priorities[e.id].follow) && affinity(e) > 10)
      .sort((a, b) => affinity(b) - affinity(a))
    const best = ranked[0]
    if (!best) {
      // 이미 검수된 요약이 보도 링크에만 있는 주요 사실을 놓쳤다면 원문을 지정해 보완한다.
      for (const e of members
        .filter((e) => e.reviewVersion === 2 && isPublishable(e))
        .sort((a, b) => affinity(b) - affinity(a))) {
        const p = priorities[e.id]
        const linked = e.articles.find(
          (a) =>
            matchesTopic(h, a.title, true) &&
            !unrelated(e.title, a.title) &&
            !differentOutcome(e.title, a.title) &&
            (matchesTopic(h, e.title) || matchesTopic({ title: e.title }, a.title)),
        )
        if (!linked || p.follow || p.source) continue
        Object.assign(p, {
          revisit: true,
          major: true,
          source: linked.url,
          headlineFocus: h.title,
          headlines: 1,
          slots: [slot],
        })
        p.score += 40
        break
      }
      continue
    }
    const priority = priorities[best.id]
    // 연결 원문에만 등장한 세부 소식이라면 일치하는 원문을 직접 읽는다.
    const source =
      best.articles.find((a) => key && articleKey(a.url) === key) ||
      best.articles.find((a) => matchesTopic(h, a.title, true))
    if (
      source &&
      !unrelated(source.title, best.title) &&
      !priority.source &&
      !priority.follow &&
      !best.summarySourceUrl
    ) {
      priority.source = source.url
      priority.headlineFocus = h.title
    }
    if (!priority.headlines) priority.score += 50
    priority.headlines++
    ;(priority.slots ??= []).push(slot)
    const backup = ranked.slice(1).find((e) => matchesTopic(h, e.title, true))
    if (backup) (priorities[backup.id].backups ??= []).push(slot)
    priority.major = true
  }
  rows.sort((a, b) => priorities[b.id].score - priorities[a.id].score)
  const picked = new Set()
  const take = (e) => {
    if (e && picked.size < candidateLimit) picked.add(e)
  }
  // 대표 기사부터 확보하고 기존 검수본과 분야별 예비 후보를 남긴다.
  rows.filter((e) => priorities[e.id].headlines).forEach(take)
  for (const c of categories)
    rows
      .filter((e) => e.category === c)
      .slice(0, 6)
      .forEach(take)
  rows.filter(isPublishable).slice(0, 45).forEach(take)
  rows.filter((e) => priorities[e.id].backups).forEach(take)
  rows.forEach(take)
  return { events: [...picked], priorities, headlines: bySignal }
}

export function auditCoverage(plan, events, rows = [], diagnostics = [], bodies = {}, complete = true) {
  const visible = mergeEvents(
    structuredClone(events.filter((e) => e.reviewVersion === 2 && isPublishable(e))),
  )
  const failures = new Map(diagnostics.map((x) => [rows[x.position - 1]?.id, x.reasons]))
  const chosen = new Set(rows.map((r) => r.id))
  const decisions = events.map((e) => {
    const reasons = failures.get(e.id)
    const stage =
      e.reviewVersion === 2 && isPublishable(e)
        ? 'approved'
        : reasons?.length
          ? 'rejected'
          : chosen.has(e.id)
            ? 'unfinished'
            : bodies[e.id] || 'capacity'
    return { id: e.id, title: e.title, stage, reasons }
  })
  const outcomes = plan.headlines.map((h) => {
    const direct = visible.find((e) => covered(h, e))
    const partial = visible.find((e) => linksTo(h, e))
    const matched = decisions.filter((d) => h.ids.includes(d.id))
    const stage = direct
      ? 'covered'
      : partial
        ? 'partial'
        : !h.ids.length
          ? h.outlets < 2
            ? 'few_sources'
            : 'no_match'
          : !matched.length
            ? 'capacity'
            : 'held'
    return {
      ...h,
      stage,
      matched: matched.map(({ id, stage, reasons }) => ({ id, stage, reasons })),
      eventId: (direct || partial)?.id,
    }
  })
  const total = outcomes.length
  const included = outcomes.filter((o) => o.stage === 'covered').length
  const partial = outcomes.filter((o) => o.stage === 'partial').length
  const stats = {
    ...plan.stats,
    total,
    included,
    partial,
    missing: total - included - partial,
    ...(total ? { percent: Math.round((100 * included) / total) } : {}),
    checked: complete ? 1 : 0,
  }
  // 한 헤드라인에 후보가 여럿이면 가장 진행된 단계를 한 번만 센다.
  for (const o of outcomes) {
    if (o.stage === 'covered') continue
    const steps = o.matched.map((m) => m.stage)
    const cause = steps.includes('approved')
      ? 'linkedOnly'
      : steps.includes('rejected')
        ? 'reviewHeld'
        : steps.some((s) => s === 'body_mismatch' || s === 'body_missing')
          ? 'bodyUnavailable'
          : !o.ids.length
            ? 'noCandidate'
            : 'notSelected'
    stats[cause] = (stats[cause] || 0) + 1
  }
  return { stats, decisions, outcomes }
}
export function coverageWarning(stats) {
  if (!stats?.checked) return ''
  if (!stats.total || stats.headlineSources < 2) return '주요뉴스 대조 자료 부족'
  if (stats.included / stats.total < 0.7)
    return '주요뉴스 반영률 70% 미만 (' + stats.included + '/' + stats.total + ')'
  return ''
}
