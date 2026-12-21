// 원문·응답·ID는 전송하지 않는다. 정해진 원인별 최종 미완료 건수만 공개한다.
export const labels = Object.freeze({
  outdated: '후속 보도와 사건 진행 단계 불일치',
  market_time: '장중 수치의 원문 기준 시각 또는 장중 표시 누락·불일치',
  survey: '조사 대상 또는 기간 누락',
  baseline: '직전 조사 대비 변화 또는 비교 기준 누락',
  cohort: '추적 통계의 기준 연도·대상 또는 종료 시점 누락',
  wording: '금액과 비교 대상이 모호한 한국어 표현',
  semantic_repeat: '같은 의미의 요약 문장 반복',
  missing_reason: '조사 결과의 구체적인 이유 누락',
  definition: '통계 대상의 분류 기준 누락',
  background_repeat: '배경 설명이 요약을 반복함',
  insufficient: '원문 근거 부족으로 명시적 보류',
  mismatch: '사건 불일치로 명시적 보류',
  uncertain: '사실 확인이 어려워 명시적 보류',
  headline: '제목 편향 또는 핵심 내용 불일치',
  coverage: '제목의 핵심 사실·수치 누락',
  evidence: '문장별 원문 근거 미확인',
  length: '원문 대비 과도한 길이',
  jargon: '전문용어 설명 부족',
  patch: '지정 문장 수정 형식 오류',
  date: '날짜 근거 불일치',
  missing: '응답에서 항목 누락 또는 ID 불일치',
  format: '응답 형식 오류',
  fields: '필수 항목 또는 내용 형식 오류',
  intents: '해석 항목 누락 또는 형식 오류',
  terms: '용어 풀이 형식 오류',
  summary_type: '요약 누락 또는 문장 형식 오류',
  summary_invalid: '요약 글자 깨짐 또는 잘린 문장',
  summary_end: '요약 문장 끝맺음 누락',
  summary_short: '요약 문장 수 부족',
  summary_long: '요약 문장 수 초과',
  background_type: '배경 누락 또는 문장 형식 오류',
  background_invalid: '배경 글자 깨짐 또는 잘린 문장',
  background_end: '배경 문장 끝맺음 누락',
  background_short: '배경 문장 수 부족',
  background_long: '배경 문장 수 초과',
  summary: '요약 내용·문장 수 또는 종결 오류',
  background: '배경 내용·문장 수 또는 종결 오류',
  oneLine: '한 줄 요약 분량 오류',
  whatHappened: '사건 설명 분량 오류',
  meaning: '의미 설명 분량 오류',
  impact: '영향 설명 분량 오류',
  watch: '관전 지점 분량 오류',
  noise: '작업 문구 또는 광고',
  relative: '상대 날짜',
  units: '원문과 수치·단위 불일치',
  style: '해설 문체 또는 종결 오류',
  repeat: '중복 문장 또는 해석',
  facts: '사실관계 검수 미통과',
  people: '인물·기관 검수 미통과',
  numbers: '수치 검수 미통과',
  context: '근거·맥락 검수 미통과',
  readable: '가독성 검수 미통과',
  score: '검수 점수 미달 또는 오류',
  quote: '원문 인용 근거 불일치',
  verdict: '검수 응답 누락 또는 형식 오류',
  ai_model: '모델 지원 문제',
  ai_login: '로그인 실패',
  ai_quota: '사용량 제한',
  ai_missing: '실행 파일 없음',
  ai_timeout: '시간 초과',
  ai_output: '응답 저장 실패',
  ai_response: '응답 없음',
  skipped: '처리 전 중단',
  unknown: '기록 부족',
})
export const code = (value) => (Object.hasOwn(labels, value) ? value : 'unknown')
export function failureCounts(rows) {
  const counts = {}
  for (const row of rows) {
    const key = code(row.reasons.at(-1) || 'skipped')
    counts[key] = (counts[key] || 0) + 1
  }
  return counts
}
export function publicFailures(diagnostics) {
  const result = {}
  for (const type of ['summaries', 'issues']) {
    const rows = diagnostics?.[type]
    if (Array.isArray(rows) && rows.length) result[type] = failureCounts(rows)
  }
  return result
}

export function rejectionEntries(record) {
  const messages = []
  for (const key of ['summaries', 'issues']) {
    for (const [reason, count] of Object.entries(record?.rejections?.[key] || {})) {
      if (Number.isSafeInteger(count) && count > 0)
        messages.push({
          code: key + '.' + code(reason),
          count,
          message: [key === 'issues' ? '해설 보류' : '요약 보류', labels[code(reason)], count + '건'].join(
            ' ',
          ),
        })
    }
  }
  return messages
}

export function rejectionMessages(record) {
  return rejectionEntries(record).map((x) => x.message)
}
