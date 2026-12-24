// 제목의 사건 단서와 보도 절차를 분리한다. 수집기와 화면에서 같은 충돌 규칙을 쓴다.
const aliases = (s) =>
  String(s || '')
    .toLowerCase()
    .normalize('NFKC')
    .replace(/尹|윤 전 대통령/g, ' 윤석열 ')
    .replace(/靑/g, ' 청와대 ')
    .replace(/韓銀|한국은행/g, '한은')
    .replace(/美(?=의회|상원|하원|군)/g, '미 ')
    .replace(/북한|北/g, ' 북한 ')
    .replace(/ai\s*(?:칩|반도체)/g, ' ai반도체 ')
    .replace(/수출\s*(?:통제|규제)(?:법|강화법)?/g, ' 수출통제 ')
    .replace(
      /(?:전쟁|사망|테러)[·ㆍ과\s]*(?:전쟁|사망|테러)?[·ㆍ과\s]*(?:전쟁|사망|테러)?\s*(?:베팅|내기)/g,
      ' 전쟁베팅 ',
    )
    .replace(/예측\s*시장|prediction markets?/g, ' 예측시장 ')
    .replace(/polymarket/g, '폴리마켓')
    .replace(/kalshi|칼씨/g, '칼시')
    .replace(/가상\s*자산|암호화폐|가상화폐/g, ' 가상자산 ')
    .replace(/(?:총학생회|학생\s*총회)/g, ' 학생총회 ')
    .replace(/포항공(?:과)?대(?:학교)?|포스텍|postech/gi, ' 포항공대 ')
    .replace(/曺(?=탄핵|대법원장)/g, '조희대 ')
    .replace(/학교\s*폭력/g, '학폭')
    .replace(/(?<=[가-힣])(?:대학교|대학)(?!생|가)(?=[가-힣]{0,2}(?:\s|$|[,·]))/g, '대')

const generic =
  /^(?:단독|종합\d*보?|속보|포토|뉴스|이슈|기자|전문|사진|영상|사설|발표|공개|공개한|안해|강화|시작|충족|논란|지적|최초|첫날|추진|추가|확대|신청|결정|대책|회의|전망|소집|절차|논의|소식|예정|이번|내년|올해|지난해|시간|관련|공식|정부|대통령|의원|의회|하원도?|상원도?|국회|장관|대법원장|국정|주장|대표|회장|대상|지원|계획|발언|문제|상황|가결|의결|통과.*|발의.*|처리|법안.*|서명.*|남아.*|법률|촉구|대응|만장일치|공격|개최|필요|사건|결과|소송|징역|구형|재판|항소심|무죄|판결|선고.*|확정|서울|국내|미국|한국|중국|국제|오후|오전|오늘|내일|어제|최근|때문|전국|대한|이후|가능성|위해|상승|하락|급락|급등|경기|시장|증시|지수|가격|외신|해외|\d+(?:심.*|년|일|시|명|건|월|만|위|원|억원|차|분)?)$/
export function clues(s) {
  return new Set(
    (
      aliases(s)
        .replace(/\[[^\]]{0,25}\]/g, ' ')
        .match(/[가-힣a-z0-9]{2,}/g) || []
    )
      .map((w) =>
        w.replace(/^(.{2,}?)(?:에서|으로|에게|에는|만의|에도|에선|을|를|은|는|와|과|로|에|도)$/, '$1'),
      )
      .filter((w) => !generic.test(w)),
  )
}
const campus = (s) =>
  [...s.matchAll(/(?:^|[^가-힣])([가-힣]{2,6}대)(?=[가-힣]{0,2}(?:$|[^가-힣]))/g)]
    .map((m) => m[1])
    .filter(
      (w) =>
        !/(?:조희대|대법원장|청와대|역대|시대|최대|의대|연대|반대|군부대|기대|현대|전국대|지방대|국립대|사립대|대학가)$/.test(
          w,
        ),
    )
const regions =
  /서울|부산|인천|대구|울산|대전|광주|제주|전남|전북|경북|경남|강원|세종|충북|충남|경기도|수원|성남|남양주|포항|평택|구미|원주|춘천|강릉|여수|청주|천안/g
const disjoint = (a, b) => a.length > 0 && b.length > 0 && !a.some((t) => b.includes(t))
const laws = [
  /ai반도체|수출통제|반도체|엔비디아/,
  /전쟁베팅|예측시장|베팅금지|폴리마켓|칼시/,
  /국방수권법|주한미군/,
  /이민법|이민자/,
  /총기규제/,
  /조세특례|취득세|지방세/,
  /의료법|의대정원/,
  /노동조합법|노란봉투법/,
  /학교폭력|학폭|초중등교육법/,
]
const topics = (s) => laws.flatMap((re, i) => (re.test(s) ? [i] : []))
const opposite = (x, y, a, b) =>
  (a.test(x) && !b.test(x) && b.test(y) && !a.test(y)) || (a.test(y) && !b.test(y) && b.test(x) && !a.test(x))
// 같은 쟁점을 두고 다른 주체가 한 별개 행동은 분리한다. 양쪽을 모두 다룬 제목은 추가 판정으로 넘긴다.
const roles = [
  /학생총회|대학생|대학가|학생회|대학생집회/,
  /판사회의|판사들|판사단|법관회의|법관대표회의|(?<!대)법관들/,
  /헌재(?!에)|헌법재판소(?!에)|재판관|변론준비/,
  /국회소추단|탄핵소추단(?!호)|국회측|국회대리인단|소추위원/,
]
const movement = /시세|종가|급락|하락|급등|상승|추락|거래가|장중|마감|돌파/
function distinctActors(left, right) {
  const x = left.replace(/\s/g, ''),
    y = right.replace(/\s/g, '')
  const groups = (s) => roles.flatMap((re, i) => (re.test(s) ? [i] : []))
  const campusesMatch = campus(left).some((n) => campus(right).includes(n))
  if (
    /탄핵|소추|직무정지|결의안/.test(x + y) &&
    !campusesMatch &&
    disjoint(groups(x), groups(y)) &&
    ![x, y].some((s) => /양측|양쪽|공동성명/.test(s))
  )
    return true
  if (opposite(x, y, /학생총회|학생회|대학가/, /판사회의|법관대표회의|판사들|법원판사|헌재답변서|취소결의안/))
    return true
  if (opposite(x, y, /학생총회.{0,35}(?:결의|표결|가결|투표)/, /행진|가두집회|총궐기/)) return true
  if (opposite(x, y, /비트코인|이더리움|가상자산/, /반도체|나스닥|수출통제|주가지수/) && movement.test(x + y))
    return true
  if (
    opposite(
      x,
      y,
      /(?:뉴욕증시|코스피|코스닥|나스닥).{0,24}(?:상승|하락|마감|폭락)/,
      /(?:수출통제|반도체).{0,30}(?:회의|법안|대응논의)/,
    )
  )
    return true
  if (
    /조례|지원금|예산안|교통통제|대피명령|단수|정전/.test(x) &&
    /조례|지원금|예산안|교통통제|대피명령|단수|정전/.test(y) &&
    disjoint(x.match(regions) || [], y.match(regions) || [])
  )
    return true
  const courts = (s) =>
    s
      .match(/(?:서울(?:중앙|동부|남부|서부|북부)|수원|인천|대전|대구|부산|광주|울산|제주)(?:지법|지방법원)/g)
      ?.map((t) => t.replace('지방법원', '지법')) || []
  return /판사회의|법관회의/.test(x + y) && disjoint(courts(x), courts(y))
}
export function conflict(a, b) {
  if (!a || !b || a === b) return false
  const left = aliases(a),
    right = aliases(b)
  if (distinctActors(left, right)) return true
  if (
    !/학생|대학|총회|기숙사|교수|조리원|전원회의|법안|법률|가결|의회|통과|베팅|규제|금지법|예측시장|폴리마켓|칼시|공격|미사일|공습|화재|산불|충돌|사고|폭발|침수|지진|붕괴|추락|실종/.test(
      a + b,
    )
  )
    return false
  if (/학생|총회|기숙사|교수/.test(left + right) && disjoint(campus(left), campus(right))) return true
  const x = left.replace(/\s/g, ''),
    y = right.replace(/\s/g, '')
  if (
    /법안|법률|가결|의회|통과|베팅|규제|금지법|예측시장|폴리마켓|칼시/.test(x + y) &&
    disjoint(topics(x), topics(y))
  )
    return true
  if (opposite(x, y, /산후조리원/, /전원회의|북한/)) return true
  if (opposite(x, y, /쿠웨이트|미군기지/, /네타냐후|이스라엘/)) return true
  const accident = /화재|산불|사고|폭발|침수|지진|붕괴|추락|실종/
  if (accident.test(x) && accident.test(y) && disjoint(left.match(regions) || [], right.match(regions) || []))
    return true
  return false
}
export function commonClues(a, b) {
  const common = []
  for (const word of a) if (b.has(word)) common.push(word)
  return common
}
// 이름이나 행정 절차 한 가지만으로는 사건이 특정되지 않는다.
export function affinity(a, b, left = clues(a), right = clues(b)) {
  if (!a || !b || conflict(a, b)) return 0
  if (a === b && left.size) return 10
  const shared = commonClues(left, right)
  if (!shared.length) return 0
  const specific = shared.filter((t) => t.length >= 3)
  if (shared.length >= 2 && (specific.length || shared.length >= 3))
    return 2 + shared.length + specific.length
  const x = aliases(a).replace(/[^가-힣a-z0-9]/g, ''),
    y = aliases(b).replace(/[^가-힣a-z0-9]/g, '')
  const grams = new Set()
  for (let i = 0; i + 3 <= x.length; i++) {
    const g = x.slice(i, i + 3)
    if (y.includes(g)) grams.add(g)
  }
  if (grams.size >= 4 && grams.size >= Math.min(x.length, y.length) * 0.18) return 3
  return 0
}
export function bodyFits(title, text) {
  if (!text || !title) return false
  const parts = clues(title)
  if (!parts.size) return false
  const body = aliases(text.slice(0, 2200)).replace(/\s/g, '')
  const matches = [...parts].filter((t) => body.includes(t))
  return matches.length >= 2 || matches.some((t) => t.length >= 3 && (parts.size < 4 || t.length >= 5))
}
