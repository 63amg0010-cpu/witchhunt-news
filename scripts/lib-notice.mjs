import { createHash } from 'node:crypto'
import { rejectionEntries } from './lib-diagnostics.mjs'
import { reasons } from './lib-status.mjs'

const codes = new Map(
  Object.entries({
    ...reasons,
    missing_run: '이번 회차 실행 기록 없음',
    missing_finish: '작업 종료 기록 누락',
    before_publish: '배포 전 중단',
    check_summary: '요약 단계 점검 필요',
    run_failed: '실행 실패',
    github_pending: 'GitHub 미반영',
    live_pending: '운영 반영 미확인',
    missing_summary: '요약 누락',
    missing_issue: '해설 누락',
    status_upload: '원격 상태 기록 실패',
    deployment_pending: '미완료 배포 있음',
    review_data: '검수 자료 확인 필요',
    live_unavailable: '운영 사이트 조회 실패',
    live_diff: '운영 기사 또는 해설 불일치',
    coverage_missing: '주요뉴스 대조 자료 부족',
    monitor_failed: '뉴스 상태 점검 오류',
  }).map(([key, text]) => [text, key]),
)

// 기존 텍스트 출력은 유지한다. 중복 방지는 건수와 문구가 아니라 회차와 분류로 한다.
export function notice(status, time, flags, pending = false) {
  const known = new Map(rejectionEntries(status).map((r) => [r.message, r]))
  const alerts = [...new Set(flags)].map((message) => {
    const entry = known.get(message)
    const code =
      entry?.code ||
      codes.get(message) ||
      (message.startsWith('주요뉴스 반영률') && 'low_coverage') ||
      (message.startsWith('요약 완료율')
        ? 'low_summary'
        : message.startsWith('신규 요약 0/')
          ? 'zero_summary'
          : 'unclassified.' + createHash('sha256').update(message).digest('hex').slice(0, 16))
    return { code, key: time + '|' + code, message, ...(entry ? { count: entry.count } : {}) }
  })
  return { version: 1, state: pending ? 'WAIT' : alerts.length ? 'ALERT' : 'OK', time, alerts }
}
