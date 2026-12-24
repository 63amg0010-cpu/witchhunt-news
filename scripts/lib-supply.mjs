import { issueEvidence } from './lib-issue-plan.mjs'
import { distinctBodies } from './lib-contrast.mjs'
import { differentOutcome } from '../shared/topics.mjs'
import { affinity } from '../shared/identity.mjs'
import { isPublishable } from './lib-quality.mjs'
import { isPrediction, sourceKey, sameStatement } from '../shared/feed.mjs'

export const categories = ['정치', '경제', '사회', '국제', '주식', '크립토', '예측시장']
export const minimum = 20
export const maxAgeMs = (e) => (({ 주식: 3, 크립토: 3, 예측시장: 5 })[e.category] ?? 1.5) * 86400000
export function inWindow(e, now) {
  return [e.firstSeen, e.publishedAt].every((t) => !t || now - Date.parse(t) <= maxAgeMs(e))
}
export function categoryCounts(events) {
  return Object.fromEntries(categories.map((c) => [c, events.filter((e) => e.category === c).length]))
}
export function supply(events, now = Date.now()) {
  const ready = events.filter(isPublishable)
  const remaining = (hours) => ready.filter((e) => inWindow(e, now + hours * 3600000)).length
  return { categories: categoryCounts(ready), next6: remaining(6), next12: remaining(12) }
}
// 검수한 기사만 목표 수량에 포함한다. 확보할 원문이 없을 때는 검수 기준을 유지한다.
export const targets = { 정치: 2, 경제: 3, 사회: 3, 국제: 2, 주식: 2, 크립토: 1, 예측시장: 1 }
function needsSlots(rows, counts) {
  const needed = new Set()
  for (let i = 0; i < 3; i++)
    for (const c of categories) {
      if ((counts[c] || 0) + i >= targets[c]) continue
      const next = rows.find((r) => r.category === c && !needed.has(r))
      if (next) needed.add(next)
    }
  return needed
}
// 먼저 빈 분야를 한 건씩 채운 뒤 기존 기사 순서를 유지한다.
export function prioritize(rows, counts) {
  const first = new Set()
  for (const c of categories) {
    if (counts[c]) continue
    const row = rows.find((r) => r.category === c)
    if (row) first.add(row)
  }
  return [...first, ...rows.filter((r) => !first.has(r))]
}
// 이미 완성된 기사에 관점 비교만 추가할 때는 새 기사로 세지 않는다.
export function refill(events, reserve, now = Date.now(), coveredSlot, target = 0) {
  const current = new Map(events.map((e) => [e.id, e]))
  return (accepted) => {
    const updated = new Map(current)
    let added = 0
    for (const [id, v] of accepted) {
      const e = current.get(id)
      if (!e) continue
      if (!isPublishable(e)) added++
      const next = { ...e, ...v, title: v.headline || e.title }
      if (isPrediction(next.title)) next.category = '예측시장'
      if (next.category === '예측시장' && !isPrediction(v.headline || e.title, v.summary))
        next.category = '사회'
      updated.set(id, next)
    }
    const { categories: counts, next12 } = supply([...updated.values()], now)
    const used = new Set()
    const ready = [...updated.values()].filter(isPublishable)
    const head = reserve.filter((r) => {
      if (!coveredSlot || !r.headlineSlots?.length) return r.headlineTarget
      const missing = r.headlineSlots.filter((i) => !used.has(i) && !ready.some((e) => coveredSlot(i, e)))
      for (const i of missing) used.add(i)
      return missing.length > 0
    })
    const slots = needsSlots([...new Set([...head, ...reserve])], counts)
    const choices = [
      ...new Set([...head.slice(0, 2), ...prioritize([...slots], counts), ...head, ...reserve]),
    ]
    const required = new Set([...slots, ...head])
    const count = Math.min(4, Math.max(target - added, minimum - next12, required.size, added ? 0 : 1))
    const batch = choices.slice(0, count)
    for (const r of batch) reserve.splice(reserve.indexOf(r), 1)
    return batch
  }
}

export function candidateOrder(missing, counts, priorities = {}) {
  const queue = prioritize(
    [...missing].sort(
      (a, b) =>
        (priorities[b.id]?.score || 0) - (priorities[a.id]?.score || 0) ||
        Number(!!b.summarySourceUrl) - Number(!!a.summarySourceUrl),
    ),
    counts,
  )
  const chosen = new Set()
  // 빈 분야의 두 번째 후보는 우선 처리하되 다른 분야의 첫 후보를 밀어내지 않는다.
  for (let turn = 0; turn < 2; turn++)
    for (const category of categories) {
      if (counts[category]) continue
      const ev = queue.find((e) => e.category === category && !chosen.has(e))
      if (ev) chosen.add(ev)
    }
  const slots = needsSlots(queue, counts)
  // 여러 편집국에서 같은 분야만 헤드라인으로 다뤄도 긴급 소식과 공식 발표가 밀리지 않게 한다.
  const seats = new Set([...chosen, ...slots])
  for (const key of ['follow', 'breaking', 'life', 'official', 'foreign']) {
    if ([...seats].some((e) => priorities[e.id]?.[key])) continue
    const top = queue.find((e) => priorities[e.id]?.[key])
    if (top) seats.add(top)
  }
  return [...new Set([...seats, ...queue])]
}
// 장중 수치, 다른 거래일, 예고와 의결을 같은 결과로 세지 않는다.
// 제목만 비슷해서는 제외하지 않고 두 본문에서 동일한 최종 사실을 확인한다.
function closingFact({ sourceTitle = '', text }) {
  const index = sourceTitle.match(/코스피|코스닥/)?.[0]
  if (!index || !/마감|종가/.test(sourceTitle) || /장중|예상|전망|시간외|특징주/.test(sourceTitle)) return
  const lead = text.slice(0, 500).replace(/(\d),(?=\d{3}\b)/g, '$1')
  const paragraph = lead
    .split(/(?<=[.!?])\s+/)
    .slice(0, 3)
    .join(' ')
  if (!paragraph.includes(index) || paragraph.includes(index === '코스피' ? '코스닥' : '코스피')) return
  const price = paragraph.match(
    /(?<![\d.])(\d{3,5}\.\d{1,2})(?:에|로|으로|을|를|선에서)\s*(?:거래를\s*마쳤|장을\s*마쳤|마감했|마감됐)/,
  )
  if (price) return index + price[1]
}
function sameDecision(a, b) {
  const t = Date.parse(a.publishedAt),
    u = Date.parse(b.publishedAt)
  if (
    !Number.isFinite(t) ||
    !Number.isFinite(u) ||
    Math.abs(t - u) > 12 * 3600000 ||
    !a.sourceTitle ||
    !b.sourceTitle ||
    differentOutcome(a.sourceTitle, b.sourceTitle)
  )
    return false
  const session = (ms) => Math.floor((ms + 9 * 3600000) / 86400000)
  const close = closingFact(a)
  if (close && session(t) === session(u) && close === closingFact(b)) return true
  return [a, b].every(({ sourceTitle, text }) => {
    const lead = text.slice(0, 650)
    return (
      isPrediction(sourceTitle) &&
      /전쟁|암살/.test(sourceTitle) &&
      /통과|가결/.test(sourceTitle) &&
      !/예정|전망|부결|거부권|발효했다|서명했다/.test(sourceTitle) &&
      /(?:미국|미|美)\s*의회/.test(lead) &&
      /전쟁/.test(lead) &&
      /암살|사망/.test(lead) &&
      /금지/.test(lead) &&
      /대통령|트럼프/.test(lead) &&
      /서명(?:만|을)?\s*(?:남|하면|할 경우)/.test(lead)
    )
  })
}
export function duplicateSource(a, b) {
  const url = sourceKey(a.sourceUrl)
  if (url && url === sourceKey(b.sourceUrl)) return true
  if (sameDecision(a, b)) return true
  const normalize = (s) => s.replace(/\s+/g, '')
  if (a.text.length >= 100 && normalize(a.text) === normalize(b.text)) return true
  if (
    Math.min(a.text.length, b.text.length) >= 250 &&
    affinity(a.sourceTitle, b.sourceTitle) > 0 &&
    !differentOutcome(a.sourceTitle, b.sourceTitle) &&
    (a.text.match(/\d+(?:[.,]\d+)*/g) || []).join('|') ===
      (b.text.match(/\d+(?:[.,]\d+)*/g) || []).join('|') &&
    !distinctBodies(a.text, b.text)
  )
    return true
  return (
    Math.abs(Date.parse(a.publishedAt) - Date.parse(b.publishedAt)) <= 4 * 3600000 &&
    sameStatement(a.sourceTitle, b.sourceTitle)
  )
}
export function issueStrength(row) {
  const text = row.mainText
  const distinct = new Set(text.split(/(?<=[.!?])\s+/).filter((s) => s.length >= 12))
  // 충분한 원문 중에서도 배경·대상·향후 일정이 명시된 사건이 해설에 적합하다.
  const source = text + ' ' + (row.otherText || '')
  const dimensions = [
    /배경|이유|원인|목적|때문|위해|취지/,
    /대상|가구|부담|해당|신청|피해|혜택|영향|적용/,
    /시행|예정|계획|기한|절차|심의|발표할|결정할/,
  ]
  const points =
    distinct.size >= 6
      ? dimensions.filter((re) => re.test(source)).length * 200 + (row.otherText ? 150 : 0)
      : 0
  const evidence = issueEvidence(row)
  return (
    Math.min(22, distinct.size) * 100 +
    Math.min(1980, text.length) / 20 +
    points +
    (distinct.size >= 6 ? evidence.signals * 180 + (evidence.complete ? 3000 : 0) : 0)
  )
}
