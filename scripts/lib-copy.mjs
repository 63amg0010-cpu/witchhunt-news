import { accurateQuotes, closingRate } from './lib-desk.mjs'
import { depth } from './lib-depth.mjs'
import { readerProblems } from './lib-reader.mjs'
import { decimal, groundedNumbers, hasRelative, datedText } from './lib-dates.mjs'

export const sentences = (s) =>
  s
    .split(/(?<=[.!?])\s+/)
    .map((x) => x.trim())
    .filter(Boolean)
export const updated = (row) => [3, 4].includes(row.editorialVersion)
export function limits(row, importance) {
  if (!updated(row)) return { main: importance >= 8 ? [3, 4] : [2, 3], bg: [2, 3], max: Infinity }
  if (row.editorialVersion === 4) return depth(row)
  const n = row.text.length
  if (n <= 450) return { main: [1, 2], bg: [1, 1], max: Math.max(110, Math.min(170, Math.floor(n * 0.6))) }
  if (n <= 1000) return { main: [2, 3], bg: [1, 2], max: 245 }
  return { main: importance >= 8 ? [3, 4] : [2, 3], bg: [1, 2], max: 320 }
}
export const biased =
  /특권의식|초유의 참사|호구 외교|퍼주기|발칵|경악|화들짝|충격적|대참사|초토화|난리 났|[!?…]|\[.{1,12}\]/
export const jargon =
  /전작권|순매도|순매수|용적률|긴축(?:적| 기조)?|신병을? 확보|웨탄|양형|억지력|전관예우|리츠/
export const unexplained = (s) =>
  s
    .split(/(?<=[.!?])\s+/)
    .some((line) => jargon.test(line) && !/[(（]|뜻|말하|의미|쉽게|보다 (?:더 )?(?:많이|적게)/.test(line))
export function evidenceUnits(v) {
  const parts = {}
  if ('headline' in v && !v.headline) parts['headline.0'] = ''
  for (const field of [
    'headline',
    'title',
    'summary',
    'background',
    'oneLine',
    'whatHappened',
    'meaning',
    'impact',
    'watch',
  ]) {
    if (v[field]) sentences(v[field]).forEach((line, i) => (parts[field + '.' + i] = line))
  }
  for (const [i, x] of (v.terms || []).entries()) parts['terms.' + i] = x.word + ' ' + x.desc
  for (const [i, x] of (v.intents || []).entries()) parts['intents.' + i] = x.label + ' ' + x.text
  return parts
}
export function groundedLine(row, line) {
  const sources = row.eventId
    ? [
        [row.mainText, row.dates],
        [row.otherText, row.otherDates],
      ]
    : [[row.text, row.dates]]
  return sources.some(([text, dates]) => text && groundedNumbers(line, datedText(text, dates)))
}
export function keyNumbers(title, source) {
  // 실제 본문에서 확인되는 표제의 백분율과 인원 등만 요구한다. 반올림된 비율은 원문의 정밀값을 우선한다.
  const key =
    (title || '').replace(/(\d),(?=\d{3}\b)/g, '$1').match(/\d+(?:\.\d+)?\s*(?:%|명|건|가구|척|거래일)/g) ||
    []
  const rate = key.filter((t) => t.endsWith('%')).length === 1 ? closingRate(title, source) : null
  return [
    ...new Set(
      key.flatMap((token) => {
        const unit = token.replace(/[\s\d.]/g, '')
        const all = (
          source.replace(/(\d),(?=\d{3}\b)/g, '$1').match(/\d+(?:\.\d+)?\s*(?:%|명|건|가구|척|거래일)/g) || []
        ).map((t) => t.replace(/\s/g, ''))
        const exact = token.replace(/\s/g, '')
        if (unit === '%' && rate) {
          const value = Math.abs(parseFloat(rate))
          if (
            value === parseFloat(exact) ||
            (!exact.includes('.') && [Math.floor(value), Math.round(value)].includes(parseFloat(exact)))
          )
            return [rate]
        }
        const same = all.find((t) => decimal(t) === decimal(exact))
        if (same) return [same]
        const close = all.filter(
          (t) =>
            unit === '%' &&
            t.endsWith('%') &&
            !exact.includes('.') &&
            Math.round(parseFloat(t)) === parseFloat(exact),
        )
        return new Set(close).size === 1 ? [close[0]] : []
      }),
    ),
  ]
}
export function matchesTitle(row, v) {
  const clean = (s) => s.replace(/(\d),(?=\d{3}\b)/g, '$1').replace(/\s+/g, '')
  const found =
    clean(v.summary)
      .replace(/−/g, '-')
      .match(/[+-]?\d+(?:\.\d+)?(?:%|명|건|가구|척|거래일)/g) || []
  return keyNumbers(row.title, row.text).every((token) =>
    found.some((t) => decimal(/^[+-]/.test(token) ? t : t.replace(/^[+-]/, '')) === decimal(token)),
  )
}
export function validHeadline(v) {
  return (
    typeof v.headline === 'string' &&
    /[가-힣]/.test(v.headline) &&
    v.headline.length >= 6 &&
    v.headline.length <= 55 &&
    !biased.test(v.headline) &&
    !hasRelative(v.headline)
  )
}

export function preflight(row, v, noise) {
  const bad = new Map()
  const units = evidenceUnits(v)
  for (const [key, line] of Object.entries(units)) {
    if (
      noise.test(line) ||
      /제공된 자료|주어진 (?:정보|내용)|원문에(?:서|는|도)|기사에 (?:없|나오지)|확인할 수 없|추론할 수 없|입력 자료|자료만으로|작업 지침/.test(
        line,
      )
    )
      bad.set(key, 'noise')
    else if (row.eventId && ![row.mainText, row.otherText].some((s) => s && accurateQuotes(line, s)))
      bad.set(key, 'evidence')
    else if (hasRelative(line)) bad.set(key, 'relative')
    else if (!groundedLine(row, line))
      bad.set(key, /\d\s*[년월일]|[0-9][./-][0-9]/.test(line) ? 'date' : 'units')
    else if (line.length > 90 && !key.startsWith('intents.')) bad.set(key, 'length')
    else if (
      !/^(terms|headline|title)\./.test(key) &&
      unexplained(line) &&
      !v.terms?.some((t) => line.includes(t.word))
    )
      bad.set(key, 'jargon')
  }
  if (row.eventId && !bad.has('title.0') && biased.test(v.title)) bad.set('title.0', 'headline')
  if (!row.eventId) {
    if (!bad.has('headline.0') && !validHeadline(v)) bad.set('headline.0', 'headline')
    if (!matchesTitle(row, v) && (!bad.has('summary.0') || bad.get('summary.0') === 'length'))
      bad.set('summary.0', 'coverage')
    if (!bad.has('summary.0') && sentences(v.summary)[0].length > 65) bad.set('summary.0', 'length')
    for (const [field, why] of readerProblems(row, v)) if (!bad.has(field)) bad.set(field, why)
    if (v.summary.length + v.background.length > limits(row, v.importance).max) {
      const longest = Object.entries(units)
        .filter(([k]) => !k.startsWith('headline.'))
        .sort((a, b) => b[1].length - a[1].length)[0]
      if (longest && !bad.has(longest[0])) bad.set(longest[0], 'length')
    }
  }
  return bad
}

export function missingEvidence(row, v, verdict, anchored) {
  const units = evidenceUnits(v)
  return Object.keys(units).filter((key) => {
    const evidence = verdict.evidence?.[key]
    const secondary = evidence?.source === 'otherText'
    if (
      !evidence ||
      (!row.eventId && evidence.source !== 'text') ||
      (row.eventId && !['mainText', 'otherText'].includes(evidence.source))
    )
      return true
    const text = secondary ? row.otherText : row.mainText || row.text
    const dates = secondary ? row.otherDates : row.dates
    const quotes = Array.isArray(evidence.quote) ? evidence.quote : [evidence.quote]
    return (
      !text ||
      !quotes.length ||
      quotes.length > 3 ||
      quotes.some((q) => !anchored(q, text)) ||
      !accurateQuotes(units[key], text) ||
      !accurateQuotes(units[key], quotes.join(' ; '), true) ||
      !groundedNumbers(units[key], datedText(quotes.join(' ; '), dates))
    )
  })
}
