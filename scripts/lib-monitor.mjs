import { coverageWarning } from './lib-coverage.mjs'
import { rejectionMessages } from './lib-diagnostics.mjs'
const hour = 3600000
const kst = 9 * hour
export function slot(now) {
  const offset = kst - 5 * 60000
  return Math.floor((now + offset) / (6 * hour)) * 6 * hour - offset
}
export function assess(status, progress, now = Date.now()) {
  const due = slot(now)
  const time = new Date(due + kst).toISOString().slice(0, 16).replace('T', ' ')
  const started = Date.parse(status?.startedAt)
  const active = Date.parse(progress?.startedAt)
  const flags = []
  if (progress?.state === 'running' && active >= due && (!started || active >= started)) {
    if (now - active < ((progress.limitMinutes || 65) + 5) * 60000) return { time, pending: true, flags }
    flags.push('작업 종료 기록 누락')
  }
  if (!(started >= due && started <= now)) {
    if (now - due < 80 * 60000 && !flags.length) return { time, pending: true, flags }
    flags.push('이번 회차 실행 기록 없음')
  } else {
    const none = status.requested > 0 && !(status.summaries > 0)
    const stopped =
      status.state === 'failed' && status.stage === 'summaries' && none && !status.github && !status.live
    const reasons = rejectionMessages(status)
    // 수집·요약 단계에서 멈췄다면 뒤 단계는 시도하지 않았다. 별도 인증 장애처럼 알리지 않는다.
    if (stopped) {
      flags.push('신규 요약 0/' + status.requested + '건으로 배포 전 중단')
      const cause = (status.problems || []).filter(
        (s) => !['기사 품질 기준 미달', '신규 요약 적용 실패'].includes(s),
      )
      flags.push(...cause, ...reasons)
      if (!cause.length && !reasons.length) flags.push('요약 단계 점검 필요')
    } else if (
      status.state === 'failed' &&
      ['sync', 'collect', 'articles', 'summaries', 'quality', 'issues'].includes(status.stage)
    ) {
      flags.push(...(status.problems?.length ? status.problems : ['배포 전 중단']), ...reasons)
    } else if (!advisory(status)) {
      if (status.state !== 'ok') flags.push(...(status.problems?.length ? status.problems : ['실행 실패']))
      if (status.state !== 'ok' || none) flags.push(...reasons)
      if (!status.github) flags.push('GitHub 미반영')
      if (!status.live) flags.push('운영 반영 미확인')
      if (none) flags.push('요약 누락')
      if (status.issueRequests > 0 && !(status.issues > 0)) flags.push('해설 누락')
    }
    if (status.live && status.requested && status.summaries && status.summaries / status.requested < 0.9)
      flags.push('요약 완료율 90% 미만 (' + status.summaries + '/' + status.requested + ')')
    const warning = coverageWarning(status.coverage)
    if (status.live && warning) flags.push(warning)
    if (status.uploaded === false) flags.push('원격 상태 기록 실패')
  }
  return { time, flags: [...new Set(flags)], pending: false }
}

// 외부 감시는 완료 기록이 제시간에 도착했는지를 본다. 회차 실패 자체는 노트북에서 알린다.
export function heartbeat(status, now = Date.now()) {
  const due = slot(now - 80 * 60000)
  const start = Date.parse(status?.startedAt)
  const finish = Date.parse(status?.finishedAt)
  return (
    start >= due && start <= finish && finish <= now && ['ok', 'failed', 'partial'].includes(status?.state)
  )
}

// 소수 기사 보류와 보조 기능의 상태는 일일 집계로 남긴다.
export function advisory(status) {
  return (
    status.state === 'partial' &&
    status.github &&
    status.live &&
    status.problems?.length > 0 &&
    status.problems.every((p) => p === '기사 품질 기준 미달') &&
    (!status.requested || status.summaries / status.requested >= 0.9) &&
    (!status.issueRequests || status.issues > 0)
  )
}

// 상태 점검은 매번 실행한다. 정기 보고로 옮길 수 있는 것은 배포가 확인된 편집 주의뿐이다.
export function delivered(status) {
  return !!(
    status?.github &&
    status.live &&
    ['ok', 'partial'].includes(status.state) &&
    (!status.requested || status.summaries / status.requested >= 0.5) &&
    (status.state === 'ok' || status.problems?.length > 0) &&
    (status.problems || []).every((p) => ['기사 품질 기준 미달', '이슈 해설 목표 미달'].includes(p))
  )
}
export function delivery(status, time, flags) {
  if (!delivered(status) || status.uploaded === false) return flags
  const editorial = new Set([
    '기사 품질 기준 미달',
    '이슈 해설 목표 미달',
    '해설 누락',
    '주요뉴스 대조 자료 부족',
    ...rejectionMessages(status),
  ])
  const immediate = flags.filter(
    (f) => !editorial.has(f) && !f.startsWith('주요뉴스 반영률') && !f.startsWith('요약 완료율'),
  )
  const d = status.daily
  if (!d || d.date !== time.slice(0, 10)) return flags
  if (!time.endsWith('18:05')) return immediate
  const attention =
    d.partial ||
    d.failed ||
    d.coverageLow ||
    d.issueShort ||
    d.contextFailures ||
    (d.summaryPct != null && d.summaryPct < 90) ||
    (d.reviewPct != null && d.reviewPct < 80) ||
    immediate.length < flags.length
  if (!attention) return immediate
  const parts = [
    '하루 품질 점검',
    '운영 반영 ' + d.liveRuns + '/' + d.runs + '회',
    '요약 ' + d.summaries + '/' + d.requested + '건',
  ]
  if (d.issueTarget) parts.push('해설 ' + d.issues + '/' + d.issueTarget + '건')
  if (d.headlines) parts.push('주요뉴스 ' + d.included + '/' + d.headlines + '건')
  if (d.mismatches) parts.push('사건 불일치 ' + d.mismatches + '건')
  if (d.repeatSkipped) parts.push('반복 요청 방지 ' + d.repeatSkipped + '회')
  if (d.coverageUnavailable) parts.push('주요뉴스 대조 불가 ' + d.coverageUnavailable + '회')
  if (d.contextFailures) parts.push('관련 기사·생활 설명 처리 오류 ' + d.contextFailures + '회')
  return [...immediate, parts.join(' · ')]
}
