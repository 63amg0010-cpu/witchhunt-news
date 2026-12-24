// 보도 종류에 따라 독자가 확인할 점이 다르다. 분량을 채우기 위한 추측은 허용하지 않는다.
const formats = {
  재판: {
    ranges: [
      [2, 5],
      [2, 5],
      [1, 3],
      [1, 3],
    ],
    guide:
      '혐의·심급·판단과 그 이유를 구분한다. 영향은 당사자에게 생긴 법적 변화만, 관전 지점은 남은 절차나 확정된 범위만 쓴다. 무관한 생활 영향을 만들지 않는다.',
  },
  외교: {
    ranges: [
      [2, 5],
      [2, 5],
      [1, 4],
      [1, 3],
    ],
    guide:
      '당사자별 입장과 합의 여부를 구분한다. 영향은 관련 당사자의 변화, 관전 지점은 미합의 사안이나 다음 회의로 한정한다.',
  },
  정책: {
    ranges: [
      [3, 5],
      [2, 6],
      [2, 5],
      [1, 4],
    ],
    guide: '대상·신청·시행·지급과 예외를 구분한다. 관전 지점은 시행 조건이나 확정까지 필요한 절차로 쓴다.',
  },
  일반: {
    ranges: [
      [3, 5],
      [3, 6],
      [1, 5],
      [1, 4],
    ],
    guide: '원인과 결과를 구분하고 당사자에게 생긴 변화와 남은 쟁점만 설명한다.',
  },
}
export function issuePlan(row) {
  const subject = row.title || row.sourceTitle || ''
  const kind = /선고|재판|기소|무죄|유죄|항소|헌재|가처분|판결|재판관/.test(subject)
    ? '재판'
    : /정상회담|정상 회담|외교|휴전|전쟁|정상.{0,12}회동|(?:총리|대통령).{0,10}첫 회동|정상회의/.test(subject)
      ? '외교'
      : /신청|지급|대출|지원금|세금|법안|지원책|시행|예산|요금|제도/.test(subject)
        ? '정책'
        : '일반'
  const { ranges, guide } = formats[kind]
  return {
    kind,
    guide,
    ...Object.fromEntries(['whatHappened', 'meaning', 'impact', 'watch'].map((k, i) => [k, ranges[i]])),
  }
}
export function issueEvidence(row) {
  const { kind } = issuePlan(row)
  const text = [row.mainText, row.otherText].filter(Boolean).join(' ')
  const dimensions = [
    /때문|배경|이유|판단|근거|취지|따라|설명|위해|판시|입증|쟁점|목적/,
    kind === '재판'
      ? /선고|유죄|무죄|구속|석방|직무정지|기각|인용|파기환송/
      : kind === '외교'
        ? /합의|협력|제재|거부|중단|철수|공격|지원|협상|대응/
        : /혜택|대상|부담|적용|지원|신청|피해|면제|영향|줄어|늘어/,
    /예정|방침|계획|시행|절차|기한|항소|상고|확정|재심|남았|보류|추후|미정|검토|논의|협상|결정할|발표할/,
  ]
  const parts = [
    ...new Set(
      text
        .split(/(?<=[.!?])\s+/)
        .map((s) => s.replace(/\s/g, ''))
        .filter((s) => s.length >= 10),
    ),
  ]
  const signals = dimensions.map((re) => parts.filter((s) => re.test(s)))
  return {
    complete: signals.every((lines) => lines.length > 0) && new Set(signals.flat()).size >= 3,
    signals: signals.filter((lines) => lines.length).length,
    lines: parts.length,
  }
}
