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
    } else {
      if (status.state !== 'ok') flags.push(...(status.problems?.length ? status.problems : ['실행 실패']))
      flags.push(...reasons)
      if (!status.github) flags.push('GitHub 미반영')
      if (!status.live) flags.push('운영 반영 미확인')
      if (none) flags.push('요약 누락')
      if (status.issueRequests > 0 && !(status.issues > 0)) flags.push('해설 누락')
    }
    if (status.uploaded === false) flags.push('원격 상태 기록 실패')
  }
  return { time, flags: [...new Set(flags)], pending: false }
}
