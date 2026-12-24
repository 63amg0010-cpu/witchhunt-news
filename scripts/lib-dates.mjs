// 수집 시각이나 다른 매체의 날짜는 기준일로 쓰지 않는다.
const dayOffsets = { 그제: -2, 그저께: -2, 어제: -1, 오늘: 0, 내일: 1, 모레: 2 }
const monthOffsets = { 이달: 0, 지난달: -1, 이번달: 0, 다음달: 1 }
const yearOffsets = { 금년: 0, 지난해: -1, 작년: -1, 올해: 0, 내년: 1 }
const relative =
  /(?<![가-힣])(?:내일모레|그저께|그제|어제|오늘|내일|모레|이달(?!의|[가-힣]씨)|금년|지난\s*해(?!외|운|양|결|당|설|체|고|제|방)|작년|올해|내년|(?:지난|이번|다음)\s*달)(?!모레|신문|날|해)/g
export const hasRelative = (text) =>
  !!text.match(relative) || /(?:이번|다음|지난)\s*주(?!택|식|요)/.test(text)
export function dateMap(text = '', publishedAt) {
  const ms = Date.parse(publishedAt)
  if (!Number.isFinite(ms) || !/(?:Z|[+-]\d\d:\d\d)$/.test(publishedAt) || /현지\s*(?:시간|시각)/.test(text))
    return {}
  const base = new Date(ms + 9 * 3600000)
  const result = {}
  // 직접 인용문에서의 상대 날짜는 발언 날짜가 달라질 수 있다.
  const unquoted = text.replace(/“[^”]*”|"[^"]*"|‘[^’]*’/g, '')
  for (const word of unquoted.match(relative) || []) {
    const k = word.replace(/\s/g, '')
    if (k === '내일모레') continue
    const d = new Date(base)
    if (k in dayOffsets) d.setUTCDate(d.getUTCDate() + dayOffsets[k])
    else if (k in monthOffsets) d.setUTCMonth(d.getUTCMonth() + monthOffsets[k], 1)
    const y = d.getUTCFullYear(),
      m = d.getUTCMonth() + 1
    result[k] =
      k in yearOffsets
        ? y + yearOffsets[k] + '년'
        : y + '년 ' + m + '월' + (k in dayOffsets ? ' ' + d.getUTCDate() + '일' : '')
  }
  return result
}
// 날짜 중간의 마침표를 문장 경계로 세지 않는다.
export function formatDates(text) {
  return text.replace(
    /(?<!\d)(\d{4})\s*[-./]\s*(\d{1,2})\s*[-./]\s*(\d{1,2})(?!\d)(?:일(?!본|정|반|부|자리)|\s+일(?![가-힣]))?/g,
    (_, year, month, day) => year + '년 ' + Number(month) + '월 ' + Number(day) + '일',
  )
}
export function resolveDates(text, dates = {}) {
  return text.replace(relative, (match) => dates[match.replace(/\s/g, '')] || match)
}

// 연·월·일을 한 묶음으로 비교해 서로 다른 날짜를 조합하는 오류를 막는다.
// 부동소수점 변환 없이 끝자리 0만 제거한다. 부호와 단위는 그대로 둔다.
export function decimal(text) {
  return text.replace(/(\d+)\.(\d+)/g, (_, whole, fraction) => {
    const rest = fraction.replace(/0+$/, '')
    return rest ? whole + '.' + rest : whole
  })
}
function tokens(text, source = false) {
  const values = []
  let normalized = text.normalize('NFKC').replace(/(\d),(?=\d{3}(?:\D|$))/g, '$1')
  normalized = formatDates(normalized)
    .replace(/(?:−|마이너스\s*)(?=\d)/g, '-')
    .replace(/(\d)\s*퍼센트\s*포인트/g, '$1%p')
    .replace(/(%|퍼센트)\s*(?:포인트|[pP](?![a-zA-Z]))/g, '%p')
    .replace(/(\d)\s*퍼센트/g, '$1%')
    // 같은 날짜의 괄호 표기와 수치의 표기 단위만 정규화한다. 기사 발행일을 근거로 날짜를 만들지 않는다.
    .replace(/(?<![\d.])(\d+)\s*천\s*(?=만\s*원)/g, (_, n) => n + '000')
    .replace(/(\d)\s*(킬로미터|킬로그램)/g, (_, n, u) => n + { 킬로미터: 'km', 킬로그램: 'kg' }[u])
    .replace(
      /((?:\d{4}\s*년\s*)?\d{1,2}\s*월\s*)(\d{1,2})일(?:\s*\([월화수목금토일](?:요일)?\))?\s*(?:부터|[~∼～–])\s*(\d{1,2})일(?=\s*(?:까지|사이|에|[.,]|$))/g,
      (raw, prefix, a, b) => (Number(b) >= Number(a) ? prefix + a + '일 ' + prefix + b + '일' : raw),
    )
    // 같은 달임이 명시된 범위의 양 끝만 허용한다.
    .replace(
      /((?:\d{4}\s*년\s*)?\d{1,2}\s*월\s*)(\d{1,2})일?\s*[~∼～]\s*(\d{1,2})일/g,
      (raw, prefix, a, b) => (Number(b) >= Number(a) ? prefix + a + '일 ' + prefix + b + '일' : raw),
    )
    .replace(/(\d+)\s*일(?=\s*(?:동안|간(?![가-힣])|째|만에|이내|이상|이하|가량|걸|소요|연속))/g, (_, n) => {
      values.push('기간' + n + '일')
      return ' '
    })
  const short = /(?<!\d)(?:(\d{4})\s*년\s*(\d{1,2})\s*월|(\d{1,2})\s*월\s*(\d{1,2})\s*일)/g
  function add(y, m, d) {
    const date = new Date(Date.UTC(y || 2000, m - 1, d || 1))
    if (m < 1 || m > 12 || d < 0 || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== (d || 1)) {
      if (!source) values.push('invalid')
      return ' '
    }
    const ym = y + '년' + m + '월',
      md = m + '월' + d + '일'
    values.push(y && d ? ym + d + '일' : y ? ym : md)
    if (source) {
      values.push(m + '월')
      if (y) values.push(y + '년', ym)
      if (d) values.push(d + '일', md)
    }
    return ' '
  }
  normalized = normalized
    .replace(/(?<!\d)(\d{4})\s*년\s*(\d{1,2})\s*월\s*(\d{1,2})\s*일/g, (_, y, m, d) => add(+y, +m, +d || -1))

    .replace(short, (_, y, m, month, d) => add(+y || 0, +(m || month), d === undefined ? 0 : +d || -1))
    .replace(/(\d)\s+(?=[%가-힣])/g, '$1')
    .replace(/(억|만|조)\s+(?=원|달러)/g, '$1')
  const rest =
    normalized.match(
      /[-+]?\d+(?:\.\d+)?(?:%포인트|%p|%|조원|억원|만원|억달러|만달러|달러|원|조|억|만|명|건|년|월|일|회|위|배|대|점|개월|개|시간|시|분기|분|초|km|kg|가구|척|거래일|주|곳|세|차)?/gi,
    ) || []
  return values.concat(
    rest.map((s) =>
      decimal(s)
        .replace(/(?:KM|KG)$/gi, (u) => u.toLowerCase())
        .replace(/^0+(?=\d+[월일]$)/, ''),
    ),
  )
}
export function groundedNumbers(copy, source) {
  const known = new Set(tokens(source, true))
  return tokens(copy).every((t) => known.has(t))
}
export function datedText(text, dates = {}) {
  const normalized = resolveDates(text, dates)
  return normalized === text ? text : text + ' ; ' + normalized
}
export function fromSource(text, publishedAt) {
  return { publishedAt, dates: dateMap(text, publishedAt) }
}
