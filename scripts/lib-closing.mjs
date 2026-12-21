// 한국 장중 기사만 대상으로 한다. 해외 종목, 24시간 거래, 추정 종가는 제외한다.
const day = (t) => Math.floor((t + 9 * 3600000) / 86400000)
const finish = /마감|종가|장[을이]\s*마쳤|거래를\s*마쳤/
const opening = /장\s*초반|오전\s*\d+시|오후\s*\d+시|장중|개장|상장\s*첫날|출발/
export function quoteSubject(e) {
  const title = e.title.replace(/^\[[^\]]*\]\s*/, '').trim()
  if (/나스닥|뉴욕증시|비트코인|가상자산|상장 예정/.test(title)) return ''
  if (/상장\s*첫날|공모가/.test(title)) {
    const name = title.match(/^([가-힣A-Za-z0-9]{2,20})(?=,|\s)/)?.[1]
    if (name && !/코스[피닥]|상장|공모가|특징주/.test(name)) return name
  }
  return title.match(/코스피|코스닥/)?.[0] || ''
}
export function quoteTime(e) {
  const src = [...(e.articles || []), ...(e.history || [])].find(
    (a) => a.url === (e.summarySourceUrl || e._repUrl),
  )
  return Date.parse(src?.publishedAt || e.publishedAt)
}
export function staleQuote(e, now = Date.now()) {
  const text = e.title + ' ' + (e.summary || '').split(/(?<=[.!?])\s+/)[0]
  if (
    !quoteSubject(e) ||
    !opening.test(text) ||
    finish.test(e.title) ||
    /마감했|장[을이]\s*마쳤|거래를\s*마쳤/.test(text) ||
    !/\d[\d.,]*\s*(?:%|원|포인트)|상승|하락|급등|급락/.test(text)
  )
    return false
  const t = quoteTime(e)
  // 오후 4시 이후부터 장중 기사를 과거 자료로 취급한다. 폐장 시각 자체는 추론하지 않는다.
  return Number.isFinite(t) && now >= day(t) * 86400000 + 7 * 3600000
}
export function closingFor(e, a) {
  const key = quoteSubject(e)
  const t = Date.parse(a.publishedAt)
  if (
    !key ||
    !a.title.includes(key) ||
    !finish.test(a.title) ||
    /예상|전망|예정|마감\s*전|장\s*중|장\s*초반|시간외/.test(a.title)
  )
    return false
  if (key.startsWith('코스') && /특징주|상장 첫날/.test(a.title)) return false
  return day(t) === day(quoteTime(e)) && t > quoteTime(e) && t >= day(t) * 86400000 + 6 * 3600000
}
export function hasClosingProof(e, text) {
  const key = quoteSubject(e)
  return text
    .split(/(?<=[.!?])\s+/)
    .some(
      (s) =>
        s.includes(key) &&
        /\d/.test(s) &&
        /마감했|마감됐|장을\s*마쳤|거래를\s*마쳤|종가(?:는|가|로)/.test(s) &&
        !/예상|전망|전날\s*종가|전\s*거래일\s*종가로/.test(s),
    )
}
export async function addClosings(events, search, now = Date.now()) {
  const cache = new Map()
  for (const e of events) {
    if (!staleQuote(e, now) || e.articles.some((a) => closingFor(e, a))) continue
    const key = quoteSubject(e)
    if (!cache.has(key)) {
      if (cache.size >= 6 || Number(process.env.WITCHHUNT_STEP_END) - Date.now() < 45000) continue
      try {
        cache.set(key, await search(key + ' 마감'))
      } catch {
        cache.set(key, [])
        console.warn('마감 보도 추가 조회 실패')
      }
    }
    const rows = cache
      .get(key)
      .filter(
        (a) =>
          a.outlet &&
          a.lean !== 'unknown' &&
          /^https?:\/\//.test(a.url) &&
          Number.isFinite(Date.parse(a.pubDate)),
      )
      .map((a) => ({
        outlet: a.outlet,
        url: a.url,
        lean: a.lean,
        publishedAt: new Date(a.pubDate).toISOString(),
        title: a.title,
        summary: a.summary,
      }))
      .filter((a) => closingFor(e, a) && !e.articles.some((b) => b.url === a.url))
    e.articles.push(...rows.slice(0, 4))
  }
}
