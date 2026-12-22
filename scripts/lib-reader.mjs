import { deskProblems } from './lib-desk.mjs'
// 독자가 한 화면에서 읽을 때 빠뜨리기 쉬운 시점, 조사 기준, 문장 관계를 점검한다.
const clock = /(?:오전|오후)\s*\d{1,2}시(?:\s*\d{1,2}분)?|(?:[01]?\d|2[0-3]):[0-5]\d/g
const intraday = /장\s*초반|장중|개장|거래되고|거래됐다|시세|상장 첫날|오전\s*\d+시|오후\s*\d+시/
const closed = /종가|마감했|마감된|장[을이]\s*마[쳤감]|거래를\s*마쳤/
const market = /코스피|코스닥|상장|환율|증시|주가|시세|공모가|비트코인|나스닥|다우지수|장중|특징주/
const poll = /여론조사|지지율|지지도|리얼미터|한국갤럽|표본오차|응답자/
const group =
  /유권자|청년|국민|성인|주민|가구|응답자|직장인|근로자|기업|사업체|학생|종사자|소비자|국내|명(?:을|이|에게|의|에|[, ])/
const tracking = /추적|패널|연속|내내|지속률/
const parts = (s) => s.split(/(?<=[.!?])\s+/).filter(Boolean)
const clean = (s) => s.replace(/\s+/g, '')
function ticks(s) {
  return (s.match(clock) || []).map(clean)
}
function quoteAt(text, claim = '') {
  const values = (s) => clean(s.replaceAll(',', '')).match(/\d+(?:\.\d+)?(?:%|원|달러|포인트)/g) || []
  const wanted = values(claim)
  let fallback
  for (const line of parts(text)) {
    if (!/거래|기준|현재|기록|오른|내린|달러|지수/.test(line)) continue
    const times = ticks(line)
    const numbers = values(line)
    if (times.length !== 1 || !numbers.length) continue
    if (wanted.some((value) => numbers.includes(value))) return times[0]
    fallback ??= times[0]
  }
  return fallback
}
const ender =
  /(?:이라고|했다|하였다|됐습니다|했습니다|밝혔다|예고했다|합니다|습니다|됐어요|했어요|입니다|이에요|예요|된다|됐다|이다|한다|다)[.!?]?$/
const core = (s) =>
  s
    .normalize('NFKC')
    .replace(ender, '')
    .replace(/[^가-힣A-Za-z0-9%]/g, '')
function pairs(s) {
  return new Set(Array.from({ length: Math.max(0, s.length - 1) }, (_, i) => s.slice(i, i + 2)))
}
export function echoes(first, second) {
  const a = core(first),
    b = core(second)
  if (!a || !b) return false
  if (a === b) return true
  if (Math.min(a.length, b.length) < 9) return false
  const x = pairs(a),
    y = pairs(b)
  let n = 0
  for (const t of x) if (y.has(t)) n++
  return (2 * n) / (x.size + y.size) >= 0.82
}
export function instructions(row) {
  const text = row.text || ''
  const subject = (row.title || '') + ' ' + (row.sourceTitle || '')
  const info = {}
  if (market.test(subject) && !closed.test(subject) && intraday.test(subject + ' ' + text.slice(0, 600))) {
    info.marketTime = quoteAt(text, subject) || '원문에 정확한 시각이 없으면 명시된 장중 구간만 사용'
  }
  if (poll.test(subject + ' ' + text.slice(0, 350)) && text.includes('%')) {
    info.survey =
      '조사 주체, 대상, 조사 기간, 직전 조사 대비 변화(지난주보다 대신 직전 주 조사보다)와 단위를 본문에 있는 범위에서 명시'
  }
  if (
    tracking.test(subject + ' ' + text) &&
    /\d{4}년/.test(text) &&
    text.includes('%') &&
    /패널|추적|소득층|소득계층/.test(text)
  ) {
    info.cohort = '첫 문장에 기준 연도와 당시 대상 집단, 요약에 추적 종료 시점 및 비교 기준 명시'
  }
  if (row.closing) info.close = '해당 종목·지수 마감 수치만 사용하고 제목과 첫 문장에 마감임을 명시'
  if (row.followup) info.latest = '후속 본문의 확인된 진행 상황으로 쓰고 이전의 예고 시제를 반복하지 않기'
  return info
}
export function readerProblems(row, copy) {
  const bad = new Map()
  const flag = (k, reason) => {
    if (!bad.has(k)) bad.set(k, reason)
  }
  const main = parts(copy.summary),
    bg = parts(copy.background)
  const all = copy.summary + ' ' + copy.background
  const source = row?.text || ''
  const headline = copy.headline || copy.title || ''
  const subject = (row?.title || '') + ' ' + headline
  const info = row ? instructions(row) : {}
  const first = main[0] || ''
  if (info.close) {
    if (!/마감|종가/.test(headline)) flag('headline.0', 'market_time')
    if (!closed.test(first) || /오전|장중|장\s*초반/.test(first)) flag('summary.0', 'market_time')
  }
  if (info.latest) {
    for (const [key, text] of [
      ['headline.0', headline],
      ['summary.0', first],
    ]) {
      if (
        /(?:출범|개소|착수|개최|발표|개관|개통|재?조사|출석|소환|표결|의결|판결|선고|총회|회의)(?:을|를|이|이\s*)?\s*(?:앞두|앞둔|예정)/.test(
          text,
        )
      )
        flag(key, 'outdated')
    }
  }
  if (
    market.test(subject) &&
    !closed.test(headline + ' ' + first) &&
    (info.marketTime || intraday.test(subject + ' ' + first)) &&
    /\d[\d.,]*\s*(?:%|원|달러|포인트)/.test(copy.summary)
  ) {
    const expected = quoteAt(source, first)
    if (expected && ticks(headline).some((t) => t !== expected)) flag('headline.0', 'market_time')
    if (expected && !ticks(first).includes(expected)) flag('summary.0', 'market_time')
    if (!expected && !ticks(first).length && !/장\s*초반|장중|개장\s*(?:직후|초)|오전장|오후장/.test(first))
      flag('summary.0', 'market_time')
    if (!/장\s*초반|장중|개장|오전|오후|\d시|시가/.test(headline) && /\d/.test(headline))
      flag('headline.0', 'market_time')
  }
  if (info.marketTime && closed.test(headline + ' ' + first) && !closed.test(source))
    flag('summary.0', 'market_time')
  if (info.survey || (!row && poll.test(headline) && all.includes('%'))) {
    const range = /(?<!\d)(\d{1,2})일?\s*(?:부터|[~∼–-])\s*(?:\d{1,2}월\s*)?(\d{1,2})일/g
    const period = [...source.matchAll(range)][0]
    const normalized = clean(all)
    const size = source.match(/(?:유권자|성인|응답자|직장인|주민)\s*([\d,천만 ]+명)/)
    if (size && !normalized.replaceAll(',', '').includes(clean(size[1]).replaceAll(',', '')))
      flag('background.0', 'survey')
    if (
      (group.test(source) && !group.test(all)) ||
      (period && ![...all.matchAll(range)].some((m) => +m[1] === +period[1] && +m[2] === +period[2])) ||
      (!row && /지지율|지지도/.test(headline) && !/\d일|\d월|\d주/.test(all))
    )
      flag('background.0', 'survey')
    const delta = source.match(/(?:지난주|전주|직전 조사|지난 조사)(?:보다| 대비)\s*(\d+(?:\.\d+)?%포인트)/)
    if (delta && (!normalized.includes(delta[1]) || !/(?:지난주|전주|직전|지난조사)/.test(normalized)))
      flag('summary.' + (main.length - 1), 'baseline')
  }
  if (
    info.cohort ||
    (!row && tracking.test(all) && /\d{4}년/.test(all) && /추적|패널/.test(all) && all.includes('%'))
  ) {
    const range = (source || all).match(/((?:19|20)\d{2}년)\s*(?:부터|[~∼–-])\s*((?:19|20)\d{2}년)/)
    const years = range
      ? range.slice(1)
      : [...new Set((source || all).match(/(?:19|20)\d{2}년/g) || [])].sort()
    if (
      years.length === 2 &&
      (!first.includes(years[0]) ||
        !all.includes(years[1]) ||
        (group.test(source || all) && !group.test(first)) ||
        (/저소득/.test(headline) && !/저소득/.test(first)) ||
        (/고소득/.test(headline) && !/고소득/.test(first)))
    )
      flag('summary.0', 'cohort')
  }
  if (row?.editorialVersion === 4) {
    deskProblems(row,copy,flag)
    if (
      /조사|응답/.test(source) &&
      /주요 이유|이유로는|이유로 .*꼽/.test(source) &&
      /조사|전망|설문/.test(subject) &&
      !/이유|배경|때문|꼽|요인|우려|원인|영향|근거로/.test(all)
    )
      flag('summary.' + (main.length - 1), 'missing_reason')
    if (/저소득|고소득/.test(subject) && /중위소득/.test(source) && !/중위\s*소득/.test(all))
      flag('background.0', 'definition')
  }
  const seen = []
  for (const [field, lines] of [
    ['summary', main],
    ['background', bg],
  ]) {
    lines.forEach((line, i) => {
      const key = field + '.' + i
      if (/원어치를\s*(?:판|산)\s*금액보다|(?:산|판)\s*금액보다\s*(?:판|산)\s*금액이/.test(line))
        flag(key, 'wording')
      if (seen.some((s) => echoes(s, line)))
        flag(key, field === 'background' ? 'background_repeat' : 'semantic_repeat')
      seen.push(line)
    })
  }
  return bad
}
