import { conflict } from './identity.mjs'
// 공통 단어만으로 서로 다른 주체·시장·전장을 같은 보도로 세지 않는다.
// 두 대상을 함께 다룬 제목은 일괄 배제하지 않는다.
const conflicts = [
  [
    /(?:정상|첫)회담|첫대면/,
    /국방수권법|NDAA|(?:공습|공격)준비.{0,20}취소|(?:법안|예산안).{0,12}(?:부결|처리무산)/i,
  ],
  [
    /교통통제|차량통행제한|차로통제/,
    /(?:규탄|성명|반발)움직임|정국에등장|교수사회|(?:신문|일보|사설|칼럼|청와대|대통령실|준비학생들)[^“"「]{0,28}[“"「]/,
  ],
  [/고발.{0,12}(?:접수|수사)|병합수사/, /(?:상임위|행안위|국회).{0,6}출석/],
  [/학생총회|대학가|총학생회/, /답변서|재판관회의|법관대표회의|국감선서/],
  [/국감선서|국정감사선서/, /효력정지|답변서|재판관회의/],
  [/행안위|행정안전위원회/, /법사위|법제사법위원회/],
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
    .replace(/(?<!보건)복지부/g, '보건복지부')
    .replace(/행안부/g, '행정안전부')
    .replace(/국토부/g, '국토교통부')
    .replace(/금감원/g, '금융감독원')
    .replace(/금융위(?!원회|기)/g, '금융위원회')
    .replace(/조작수사[·ㆍ및]?기소/g, '조작기소')
}
// 형량·심급·재판 용어만 겹치는 경우에는 같은 피고인이나 사건의 단서가 필요하다.
const trial = /징역|구형|선고|무죄|유죄|항소심|법정구속|벌금|[12]심/
const caseAliases = (s) =>
  s
    .replace(/尹|윤 전 대통령/g, ' 윤석열 ')
    .replace(/前/g, ' 전 ')
    .replace(/런종섭/g, '이종섭')
const trialTerms = (s) =>
  (caseAliases(s).match(/[가-힣A-Za-z]{2,}/g) || [])
    .map((t) => (t.length >= 4 ? t.replace(/(?:에게|으로|에서|에는|이|의|를|을|가|은|는|에|도)$/, '') : t))
    .filter(
      (t) =>
        t.length >= 2 &&
        !/^(?:검찰|특검|법원|재판부|항소심.*|기소|재판|선고.*|구형.*|무죄.*|유죄.*|감형|징역.*|법정구속|집행유예|벌금|혐의.*|실형.*|구속|대법원|파기환송|대통령|장관|대표|회장|판결|오늘|내년|받은|속보|단독|종합|서울|대법|확정|피고인)$/.test(
          t,
        ),
    )
function differentTrial(a, b) {
  const x = trialTerms(a),
    y = trialTerms(b)
  return (
    x.length > 0 &&
    y.length > 0 &&
    !x.some((t) =>
      y.some((u) => t === u || (Math.min(t.length, u.length) >= 3 && (t.includes(u) || u.includes(t)))),
    )
  )
}
function identifiers(s) {
  const names = [
    ...caseAliases(s).matchAll(
      /(?:^|[^가-힣])([김이박최정강조윤장임한오서신권황안송전홍유고문손양배백허남심노하곽성차주우구민진지엄채원천방공현함변염여추도소신][가-힣]{2})\s+(?:전\s*|현\s*)?(?:대통령|장관|대표|의원|시장|지사|총리|회장|후보|교육감|총장|위원장|교육장|대법원장|감독원장)/g,
    ),
  ].map((m) => m[1])
  return new Set(names)
}
export function unrelated(a, b) {
  if (conflict(a, b)) return true
  if (trial.test(a) && trial.test(b) && differentTrial(a, b)) return true
  if (
    /(?:의원|장관|대통령|대표|회장|시장|후보|총장|지사|대법원장|위원장|교육감|총리|감독원장|교육장)/.test(
      a + b,
    )
  ) {
    const left = identifiers(a || ''),
      right = identifiers(b || '')
    if (
      left.size &&
      right.size &&
      ![...left].some((n) => right.has(n)) &&
      ![...left].some((n) => b.includes(n)) &&
      ![...right].some((n) => a.includes(n))
    )
      return true
  }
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
  const agencies = (s) =>
    s.match(
      /교육부|외교부|국방부|통일부|법무부|행정안전부|보건복지부|국토교통부|고용노동부|환경부|문화체육관광부|국가보훈부|중소벤처기업부|농림축산식품부|해양수산부|과학기술정보통신부|공정거래위원회|금융위원회|금융감독원|개인정보보호위원회/g,
    ) || []
  const ax = agencies(x),
    ay = agencies(y)
  if (ax.length && ay.length && !ax.some((n) => ay.includes(n))) return true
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
      .replace(/(?<!보건)복지부/g, '보건복지부')
      .replace(/행안부/g, '행정안전부')
      .replace(/국토부/g, '국토교통부')
      .replace(/금감원/g, '금융감독원')
      .replace(/금융위(?!원회|기)/g, '금융위원회')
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
  if (/표결|의결|본회의|상임위/.test(old) && /법안|개정안|동의안|예산안|결의안/.test(old))
    return /(?:가결|부결|통과|의결|폐기|보류|철회|연기)(?:했|됐|되었|시켰)/.test(text)
  if (/선고|재판|판결/.test(old) && trial.test(old))
    return /선고했|선고됐|선고받|판결했|기각했|파기환송했|선고를 (?:미뤘|연기했)/.test(text)
  if (
    /회의|총회/.test(old) &&
    /(?:회의|총회)(?:를|가)?\s*(?:열었|열고|마쳤|개최했)|의결했|채택했|결정했/.test(text)
  )
    return true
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
      // 제목이 명사형으로 끝나도 후보에 포함한다. 발행은 실제 본문에서 동작을 확인한 뒤에만 한다.
      const outcome =
        /(?:표결|의결|상임위|본회의)/.test(text) &&
        /(?:법안|개정안|동의안|예산안|결의안)/.test(text) &&
        /(?:가결|부결|통과|의결|폐기|철회|보류)(?:$|[.…"”' (])/.test(a.title)
      return (
        (outcome || confirmsFollowup(e, report)) &&
        !prospective.test(a.title) &&
        !/가능성|전망|요구|촉구|불발|목표|될까|여부|관측/.test(a.title)
      )
    })
    .sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt))
}
