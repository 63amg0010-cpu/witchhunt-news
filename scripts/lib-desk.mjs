// 문맥 판단은 독립 검수에 맡기고, 원문에서 재현할 수 있는 오류만 문장 단위로 돌려보낸다.
const lines = (text) => text.split(/(?<=[.!?])\s+/).filter(Boolean)
const compact = (text) => text.normalize('NFKC').replace(/\s/g, '')
const quoted = (text) => [...text.matchAll(/["“]([^"“”]+)["”]/g)].map((m) => compact(m[1]))

export function accurateQuotes(copy, source, fragment = false) {
  const claims = quoted(copy)
  if ((copy.match(/["“”]/g) || []).length !== claims.length * 2) return false
  if (!claims.length) return true
  // 근거 발췌문은 여닫는 따옴표 밖에서 잘릴 수 있다. 전체 원문에서는 실제 인용 범위 안이어야 한다.
  const originals = fragment ? [compact(source)] : quoted(source)
  return claims.every((q) => q && originals.some((s) => s.includes(q)))
}

const percent = /[+−-]?\d+\.\d+\s*%(?!\s*(?:포인트|p))/gi
export function closingRate(title, text) {
  const indices = (s) => [...new Set(s.match(/코스피|코스닥/g))]
  const [index, other] = indices(title || '')
  if (!index || other || !/마감|종가|장\s*마쳐/.test(title) || /전망|예상|특징주/.test(title)) return
  const rates = new Set()
  for (const line of lines(text)) {
    if (
      !line.includes(index) ||
      indices(line).length !== 1 ||
      !/전장|전\s*거래일|전일/.test(line) ||
      !/장[을이]\s*마[쳤감]|마감했|거래를\s*마쳤/.test(line) ||
      /장중|시초가|개장/.test(line)
    )
      continue
    const values = line.match(percent) || []
    if (values.length === 1 && (line.match(/%/g) || []).length === 1)
      rates.add(compact(values[0]).replace('−', '-'))
  }
  if (rates.size === 1) return [...rates][0]
}

const exclusion = /법인.{0,12}피의자.{0,12}(?:아니|아닌|아니다|제외|빠졌|포함되지\s*않|들지\s*않)/
const policy = /지원금|급여\s*신청|수당|보조금|장려금/
const finance = /대출|대환|금리|서민금융/
const reply =
  /(?:이에|그러자|반면|대해)\s*[^.]{0,35}?(위원장|장관|총리|대변인|대표|의원|청장)(?:은|는|이|가)\s*["“][^"”]{8,300}["”](?:이?라고|고|라며)?\s*(?:답했|반박했|해명했|맞섰)/
const national = /전국\s*(\d+)\s*개\s*(구간|지역|사업|시군구|지자체|노선|도시)/
const agendas = [
  /공직자|공직사회|국정\s*수행/,
  /정상회담|외교\s*협상|한미회담/,
  /민생범죄|범죄\s*예방|범죄수익/,
  /주택\s*공급|전월세|부동산\s*대책/,
  /서민금융|채무조정|대출\s*규제/,
  /의료\s*개혁|의대\s*정원|의료\s*수가/,
]
const debate = /무제한\s*토론|필리버스터/
const amount = (s) =>
  compact(s)
    .replace(/(\d),(?=\d)/g, '$1')
    .match(/\d+(?:\.\d+)?(?:만원|억원|%)/g) || []

function products(text) {
  const list = [...text.matchAll(/(\d+)단계(?:인|는|로|의)?\s*(?:은행권\s*)?[‘'"“]([^’'”"]{2,24})[’'”"]/g)]
  return list.map((m, i) => {
    const section = text.slice(m.index, list[i + 1]?.index).split(/(?<=[.!?])\s+/)
    // 한도·금리가 소개된 구간만 사용해 뒤에 등장한 별도 사업의 조건과 섞지 않는다.
    const detail = section.slice(0, i + 1 === list.length ? 1 : 2).join(' ')
    return { stage: m[1], name: m[2], values: amount(detail) }
  })
}

export function deskFocus(row) {
  const text = row.text || row.mainText || ''
  const title = [row.title, row.sourceTitle].join(' ')
  const tips = []
  if (finance.test(title)) {
    const names = products(text).map((p) => p.stage + '단계 ' + p.name)
    tips.push(
      '상품별 이름·금리·한도·가입 대상과 다음 단계 상환 조건을 연결한다. 한 상품의 자동 증액처럼 쓰지 않는다. 소득·신용 조건은 앞 세 문장 안에 담고 예외도 확인한다. ' +
        names.join(', '),
    )
  }
  if (policy.test(title + ' ' + text.slice(0, 150)))
    tips.push(
      '대상과 기준일을 먼저, 신청 기간·지급 시점·예외와 예정 여부를 구분한다. 혼인과 혼인신고 등 다른 기사에만 있는 조건은 빌려오지 않는다.',
    )
  if (/압수수색|피의자|입건/.test(text))
    tips.push(
      '압수수색 장소와 실제 피의자를 구분한다. 법인이 제외됐다면 요약 앞부분에 명시하고 혐의를 사실로 단정하지 않는다.',
    )
  if (/대통령|국회|장관|여야|위원장/.test(title + ' ' + text.slice(0, 150)))
    tips.push(
      '상대방의 직접 답변·반론이 핵심 쟁점을 바꾸면 발언자와 요지를 함께 담는다. 발언과 정부 확정 조치를 구분한다.',
    )
  if (national.test(text.slice(0, 220)))
    tips.push('전국 단위 사업은 전체 규모와 조치를 제목과 첫 문장에 쓰고 개별 지역은 예시로 설명한다.')
  if (/본회의|국무회의|간담회|[（(]종합|브리핑/.test(title + ' ' + text.slice(0, 450)))
    tips.push(
      '종합 보도는 한 가지 중심 의제와 직접 연결된 경위에 집중한다. 세 가지 이상 서로 다른 의제를 섞지 않는다. 두 축이 필수라면 양쪽을 제목에 담고 발언 나열은 피한다.',
    )
  const responder = text.match(reply)?.[1]
  if (responder) tips.push(responder + '의 직접 답변과 그 이유를 확인한다. 질문과 답변의 주체를 구별한다.')
  const rate = closingRate(title, text)
  if (rate)
    tips.push(
      '지수 마감 등락률은 부호까지 ' +
        rate +
        ' 그대로 쓴다. 반올림된 제목 수치나 장중 등락률로 대체하지 않는다.',
    )
  return tips
}

function loanChecks(text, main, flag) {
  const plans = products(text)
  if (plans.length < 2) return
  const all = main.join(' ')
  for (const [i, line] of main.entries()) {
    // 한 문장에 여러 상품이 나오면 상품마다 따로 대조한다.
    const names = plans.map((p) => p.name).filter((n) => line.includes(n))
    const offsets = [...new Set(names.map((n) => line.indexOf(n)))].sort((a, b) => a - b)
    const chunks = offsets.length < 2 ? [line] : offsets.map((start, k) => line.slice(start, offsets[k + 1]))
    for (const chunk of chunks) {
      const named = plans.filter((p) => chunk.includes(p.name))
      for (const value of amount(chunk)) {
        const owners = plans.filter((p) => p.values.includes(value))
        if (owners.length !== 1) continue
        const owner = owners[0]
        if (named.length === 1 && named[0] !== owner && !chunk.includes(owner.stage + '단계'))
          flag('summary.' + i, 'evidence')
        if (!all.includes(owner.name) && /만원|억원/.test(value) && /한도|최대|빌리|빌릴|대출/.test(line))
          flag('summary.' + i, 'coverage')
      }
    }
  }
  if (
    /신용점수\s*하위/.test(text) &&
    /연소득.{0,20}이하/.test(text) &&
    !/신용점수|연소득/.test(main.slice(0, 3).join(' '))
  )
    flag('summary.' + Math.min(1, main.length - 1), 'coverage')
}

function policyChecks(text, main, flag) {
  const lead = lines(text).slice(0, 7)
  const projects = new Set(lead.join(' ').match(/[가-힣]{2,}(?:지원금|수당|장려금|보조금)/g))
  if (projects.size > 1) return
  // 각각 하나로 확인되는 시점만 대조한다. 다른 사업의 신청·지급일을 끌어오지 않는다.
  const field = /(\d{1,2}월\s*\d{1,2}일|[상하]반기)(?:부터|에|까지)?\s*(신청|지급)/g
  const dates = (s) => [...s.matchAll(field)].map((m) => [compact(m[1]), m[2]])
  const passage = lead.join(' ')
  const cutoff = passage.match(/(\d{1,2}월\s*\d{1,2}일)\s*(이후|이전)\s*(혼인신고|혼인|출생|출산|입주|전입)/)
  if (cutoff) {
    const first = compact(main.slice(0, 3).join(' '))
    if (
      !first.includes(compact(cutoff[1])) ||
      !first.includes(cutoff[3]) ||
      (cutoff[3] === '혼인' && !passage.includes('혼인신고') && first.includes('혼인신고')) ||
      first.includes(compact(cutoff[1]) + (cutoff[2] === '이후' ? '이전' : '이후'))
    )
      flag('summary.' + Math.min(1, main.length - 1), 'coverage')
  }
  const facts = dates(passage)
  if (!facts.length || lead.filter((s) => policy.test(s)).some((s) => /별도|또 다른/.test(s))) return
  const printed = dates(main.join(' '))
  for (const [date, step] of facts) {
    if (facts.filter((x) => x[1] === step).length !== 1) continue
    const i = main.findIndex((s) => s.includes(step))
    if (
      !printed.some((x) => x[0] === date && x[1] === step) &&
      (printed.some((x) => x[1] === step) || !main.some((s) => s.includes(step) && compact(s).includes(date)))
    )
      flag('summary.' + (i < 0 ? main.length - 1 : i), 'coverage')
  }
}

function repeatedFacts(a, b) {
  const words = (s) =>
    new Set(
      (s.match(/[가-힣\dA-Za-z%]+/g) || [])
        .map((t) => t.replace(/(?:에서|으로|은|는|이|가|을|를|에|의|도)$/, ''))
        .filter(
          (t) =>
            t.length >= 2 && !/^(?:정부|이번|관련|통해|위해|밝혔다|설명했다|전했다|했다|추진한다)$/.test(t),
        ),
    )
  const x = words(a),
    y = words(b)
  return y.size >= 5 && [...y].every((t) => x.has(t))
}

export function deskProblems(row, copy, flag) {
  const text = row.text || ''
  const headline = copy.headline || copy.title || ''
  const main = lines(copy.summary),
    bg = lines(copy.background)
  const title = [row.title, row.sourceTitle].join(' ')
  for (const [field, items] of [
    ['headline', [headline]],
    ['summary', main],
    ['background', bg],
  ]) {
    items.forEach((s, i) => {
      if (!accurateQuotes(s, text)) flag(field + '.' + i, 'evidence')
      if (/부담\s*개선(?!안)|(이에|이어|또한|그러나)\s+\1/.test(s)) flag(field + '.' + i, 'wording')
    })
  }
  if (finance.test(title)) loanChecks(text, main, flag)
  if (policy.test(title + ' ' + headline)) policyChecks(text, main, flag)
  if (
    exclusion.test(text) &&
    /압수수색|수사|혐의/.test(title + headline) &&
    !main.slice(0, 3).some((s) => exclusion.test(s) || /법인.{0,12}(?:입건되지 않|수사 대상이 아니)/.test(s))
  ) {
    flag('summary.' + Math.min(1, main.length - 1), 'context')
    bg.forEach((s, i) => {
      if (exclusion.test(s)) flag('background.' + i, 'background_repeat')
    })
  }
  const rate = closingRate(title, text)
  if (
    rate &&
    /%/.test(main[0] || '') &&
    !(
      compact(main[0])
        .replace(/−/g, '-')
        .match(/[+-]?\d+(?:\.\d+)?%/g) || []
    ).includes(rate)
  )
    flag('summary.0', 'coverage')
  const scope = text.slice(0, 200).match(national)
  if (
    scope &&
    compact(row.sourceTitle || '').includes('전국' + scope[1] + '개') &&
    /계획|추진|선정|사업/.test(text)
  ) {
    const count = scope[1] + '개'
    if (!/전국/.test(headline) && !compact(headline).includes(count)) flag('headline.0', 'headline')
    if (!compact(main[0] || '').includes(count)) flag('summary.0', 'coverage')
  }
  const speaker = text.match(reply)?.[1]
  if (
    speaker &&
    /대통령|국회|장관|위원장/.test(title) &&
    !(copy.summary + ' ' + copy.background).includes(speaker)
  )
    flag('summary.' + (main.length - 1), 'context')
  if (
    debate.test(text) &&
    /본회의/.test(text) &&
    main.filter((s) => debate.test(s) || /토론/.test(s)).length > main.length / 2 &&
    !debate.test(headline) &&
    !/토론/.test(headline)
  )
    flag('headline.0', 'headline')
  // 회의 하나에서 세 의제 이상을 섞은 경우만 자동 교정한다. 관련성 판단이 모호하면 별도 검수에 맡긴다.
  const central = agendas.filter((re) => re.test(headline))
  if (
    /국무회의|정책\s*브리핑/.test(text) &&
    central.length === 1 &&
    agendas.filter((re) => re.test(copy.summary)).length >= 3
  ) {
    main.forEach((line, i) => {
      if (!central[0].test(line) && agendas.some((re) => re.test(line))) flag('summary.' + i, 'context')
    })
  }
  const subjects = new Map()
  const endings = main.map((s) => s.match(/(강조했다|지적했다|설명했다|밝혔다|주장했다)\.$/)?.[1])
  const mechanical = endings.filter(Boolean).length >= 4 && new Set(endings.filter(Boolean)).size <= 3
  main.forEach((s, i) => {
    const subject = s.match(/^([가-힣]{1,4}\s*(?:대통령|장관|위원장|대표|총리|의원|시장|총장)[은는])\s/)?.[1]
    if (subject) {
      subjects.set(subject, (subjects.get(subject) || 0) + 1)
      if (subjects.get(subject) >= 3) flag('summary.' + i, 'wording')
    }
    const end = endings[i]
    if (end && main.slice(0, i).filter((t) => t.endsWith(end + '.')).length >= (mechanical ? 1 : 2))
      flag('summary.' + i, 'wording')
  })
  bg.forEach((s, i) => {
    if (main.some((m) => repeatedFacts(m, s))) flag('background.' + i, 'background_repeat')
  })
}
