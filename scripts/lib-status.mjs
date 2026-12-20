import { join } from 'node:path'
import { saveJson, repo } from './lib-files.mjs'
import { daily, counters } from './lib-daily.mjs'
import { models } from './lib-editor.mjs'
import { git } from './lib-publish.mjs'

// 공개 저장소에는 정해진 상태 코드와 숫자만 기록한다. 예외 메시지와 실행 로그는 제외한다.
export const reasons = {
  sync: '최신 코드 동기화 실패',
  git_dirty: '작업 중인 Git 변경 확인 필요',
  collect: '기사 수집 실패',
  articles: '원문 수집 실패',
  no_body: '요약 가능한 본문 없음',
  ai_login: 'Codex 로그인 확인 필요',
  ai_missing: 'Codex 실행 파일 확인 필요',
  ai_model: '모델 사용 가능 여부 확인 필요',
  ai_quota: 'Codex 사용량 제한',
  ai_timeout: 'AI 시간 초과',
  ai_quality: '기사 품질 기준 미달',
  review_failed: '별도 AI 검수 응답 실패',
  ai_response: 'AI 응답 누락 또는 형식 오류',
  summaries: '요약 처리 실패',
  no_summary: '신규 요약 적용 실패',
  issues: '이슈 해설 실패',
  quality: '배포 전 검사 실패',
  too_few: '완성된 기사 20건 미만',
  github: 'GitHub 저장 실패',
  deploy: '배포 실행 실패',
  vercel_project: '운영 프로젝트 연결 확인 필요',
  vercel_login: 'Vercel 로그인 확인 필요',
  live_mismatch: '운영 사이트 반영 미확인',
  pipeline_timeout: '전체 작업 시간 초과',
  unknown: '실행 오류',
}
export function reasonFor(error, stage) {
  return Object.hasOwn(reasons, error.message)
    ? error.message
    : Object.hasOwn(reasons, stage)
      ? stage
      : 'unknown'
}
export function statusSnapshot(report) {
  const result = {
    startedAt: report.startedAt,
    finishedAt: new Date().toISOString(),
    state: report.state,
    stage: report.stage,
    github: !!report.github,
    live: !!report.live,
  }
  for (const k of [...counters, 'collected', 'attempts', 'ready', 'published', 'pending', 'comparisons']) {
    if (Number.isSafeInteger(report[k]) && report[k] >= 0) result[k] = report[k]
  }
  if (models.includes(report.model)) result.model = report.model
  const c = report.comparison
  if (c && models.includes(c.model)) {
    result.comparison = { model: c.model, unavailable: c.unavailable === true }
    if (models.includes(c.baseline)) result.comparison.baseline = c.baseline
    for (const key of ['at', 'sample', 'paired', 'baselineWins', 'candidateWins', 'ties', 'neither']) {
      if (Number.isSafeInteger(c[key])) result.comparison[key] = c[key]
    }
  }
  result.problems = [
    ...new Set(report.problems.filter((p) => Object.hasOwn(reasons, p)).map((p) => reasons[p])),
  ]
  return result
}
export function record(report) {
  const status = statusSnapshot(report)
  status.daily = daily(status)
  // 설치 버전은 노트북 안에서만 보관한다.
  saveJson(join(repo, '.pipeline', 'status.json'), { ...status, codexVersion: report.codexVersion })
  console.log(JSON.stringify(status))
  // 독립된 기록을 만들어 master에 불필요한 배포나 병합을 일으키지 않는다.
  const ref = 'refs/heads/automation-status'
  const parents = []
  if (git(['ls-remote', '--heads', 'origin', ref])) {
    git(['fetch', '--quiet', '--no-tags', 'origin', ref])
    parents.push('-p', git(['rev-parse', 'FETCH_HEAD']))
  }
  const blob = git(['hash-object', '-w', '--stdin'], JSON.stringify(status, null, 2) + '\n')
  const tree = git(['mktree'], `100644 blob ${blob}\tstatus.json\n`)
  const commit = git([
    '-c',
    'user.name=WitchHunt',
    '-c',
    'user.email=automation@users.noreply.github.com',
    'commit-tree',
    tree,
    ...parents,
    '-m',
    '자동화 상태',
  ])
  git(['push', 'origin', commit + ':' + ref])
}
