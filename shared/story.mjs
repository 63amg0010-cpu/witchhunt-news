// 공통 단어만으로 서로 다른 주체·시장·전장을 같은 보도로 세지 않는다.
// 두 대상을 함께 다룬 제목은 일괄 배제하지 않는다.
const conflicts = [
  [/한국은행|한은/, /기업은행|IBK/],
  [/코스닥|KOSDAQ/i, /코스피|KOSPI/i],
  [/사우디|후티|예멘|제다/, /크름|크림대교|우크라|러시아|모스크바/],
  [/가자지구|이스라엘|하마스/, /크름|크림대교|우크라/],
  [/지방이전|본점이전/, /이익금|의무출연|서민금융/],
  [/여론조사|리얼미터|지지율\d/, /귀국행사|공항영접/],
  [/조작기소특검/, /선관위특검|내란특검|채상병특검/],
]
function normalize(s = '') {
  return String(s || '')
    .replace(/\s+/g, '')
    .replace(/한국은행/g, '한은')
    .replace(/조작수사[·ㆍ및]?기소/g, '조작기소')
}
export function unrelated(a, b) {
  const x = normalize(a),
    y = normalize(b)
  for (const [left, right] of conflicts) {
    if (
      ((left.test(x) && right.test(y)) || (right.test(x) && left.test(y))) &&
      left.test(x) !== left.test(y) &&
      right.test(x) !== right.test(y)
    )
      return true
  }
  // 파업·이전 같은 공통 쟁점에서도 기관명이 서로 다르면 합치지 않는다.
  const banks = (s) =>
    new Set(
      s
        .match(
          /한은|(?:중소기업|기업|산업|수출입|국민|우리|신한|하나|농협|부산|광주|대구|제주|전북|경남|카카오|토스|케이)은행/g,
        )
        ?.map((name) => name.replace('중소기업은행', '기업은행')),
    )
  if (/은행|한은/.test(x) && /은행|한은/.test(y)) {
    const aBanks = banks(x),
      bBanks = banks(y)
    if (aBanks.size && bBanks.size && ![...aBanks].some((name) => bBanks.has(name))) return true
  }
  const index = /코스닥(?:지수)?[^\d]{0,15}\d|코스닥(?:지수)?[^\d]{0,15}(?:상승|하락|강세|약세)/
  const single = /특징주|삼성전자|SK하이닉스/
  return [
    [x, y],
    [y, x],
  ].some(([main, other]) => index.test(main) && single.test(other) && !/코스닥/.test(other))
}

// 같은 고유명이나 충분한 길이의 공통 주제어가 있는 후속 보도만 원문 교체에 사용한다.
const common =
  /^(?:정부|국회|대통령|장관|오늘|내일|정식|공식|발표|출범|개최|예정|착수|결정|서울|오전|오후|전망|속보|종합|단독|기자|검찰|경찰|특검|위원회|수사|첫날|개시|관련|이후|논란|준비|시작)$/
function terms(s = '') {
  return new Set(
    s
      .replace(/한국은행/g, '한은')
      .match(/[가-힣A-Za-z]{2,}/g)
      ?.filter((t) => !common.test(t)) || [],
  )
}
export function sameSubject(a, b) {
  if (unrelated(a, b)) return false
  const x = terms(a),
    y = terms(b)
  const shared = [...x].filter((t) => y.has(t))
  if (
    /코스닥|코스피/.test(a) &&
    /코스닥|코스피/.test(b) &&
    /지수|장중|장 초반|개장/.test(a) &&
    /지수|마감|종가/.test(b)
  )
    return true
  return (
    shared.length >= 2 ||
    shared.some((t) => t.length >= 4) ||
    (/조작기소특검/.test(normalize(a)) && /조작기소특검/.test(normalize(b)))
  )
}
export const prospective = /예정|앞두|앞뒀|앞둔|계획|예고|출범한다|열린다|열기로|나설|닻\s*올리는|오늘\s*출범/
const occurred =
  /출범했|출범했다|출범한|개소식에서|개소식을\s*열고|현판식을\s*열고|수사에\s*(?:착수했|돌입했|돌입하면서)|개최했|개막했|개통했|개관했|발표했|가결됐|부결됐|통과됐|취소됐|취소했다|연기됐|연기했다|확정됐/
const launched =
  /출범했|출범한(?:\s|$)|개소식에서|(?:개소식|현판식)을\s*열(?:고|었)|수사에\s*(?:착수했|돌입했|돌입하면서)|출범(?:을|이|식이)?\s*(?:취소|연기)(?:했|됐)/
const closing = /마감했다|마감했으며|마감했습니다|장을\s*마쳤|거래를\s*마쳤/
export function confirmsFollowup(e, text) {
  const old = [e.title, e.summary].join(' ')
  if (/장\s*초반|장중|거래되고|상장 첫날/.test(old)) return closing.test(text)
  if (/출범|개소식|현판식/.test(old)) return launched.test(text)
  if (
    /(?:재?조사|소환|출석)(?:를|을)?\s*(?:예정|앞두|앞둔|한다)/.test(old) &&
    /특검|경찰|검찰|피의자/.test(old)
  )
    return /소환했|출석했|조사하고\s*있|조사받고\s*있|조사(?:에\s*착수했|를\s*마쳤)|(?:조사|소환)(?:가|이|을|를)?\s*(?:연기|취소)(?:했|됐)/.test(
      text,
    )
  if (/개통|개관|개막|개최/.test(e.title)) {
    const action = e.title.match(/개통|개관|개막|개최/)[0]
    return new RegExp(action + '(?:했|됐|(?:을|이)?\\s*(?:취소|연기)(?:했|됐))').test(text)
  }
  return occurred.test(text)
}
export function followups(e) {
  const items = e.articles || []
  const original = [...items, ...(e.history || [])].find((a) => a.url === (e.summarySourceUrl || e._repUrl))
  const prior = Date.parse(original?.publishedAt || e.publishedAt)
  if (!Number.isFinite(prior)) return []
  const text = [e.title, e.summary].join(' ')
  const pending = prospective.test(text)
  const intraday = /장\s*초반|장중|거래되고|상장 첫날/.test(text)
  if (!pending && !intraday) return []
  return items
    .filter((a) => {
      const age = Date.parse(a.publishedAt) - prior
      if (!(age > 0 && age <= 36 * 3600000) || !sameSubject(e.title, a.title)) return false
      if (intraday)
        return (
          /마감|종가/.test(a.title) &&
          !prospective.test(a.title) &&
          Math.floor((prior + 9 * 3600000) / 86400000) === Math.floor((prior + age + 9 * 3600000) / 86400000)
        )
      if (!pending) return false
      const report = a.title + ' ' + (a.summary || '')
      return confirmsFollowup(e, report) && !prospective.test(a.title)
    })
    .sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt))
}
