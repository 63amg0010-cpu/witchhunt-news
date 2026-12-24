import { fingerprint } from './lib-article-checks.mjs'
import { notice, alertRef } from './lib-notice.mjs'
import { coverageWarning } from './lib-coverage.mjs'
import { advisory, assess } from './lib-monitor.mjs'
import { labels, rejectionMessages } from './lib-diagnostics.mjs'
// 운영 노트북에 접속하거나 예약 작업을 실행하지 않고 상태만 조회한다.
import { fetchRetry } from './lib-fetch.mjs'
import { isPublishable } from './lib-quality.mjs'
import { matchesLive } from './lib-publish.mjs'

const raw = 'https://raw.githubusercontent.com/63amg0010-cpu/witchhunt-news/'
const read = (url) =>
  fetchRetry(
    url + '?t=' + Date.now(),
    { cache: 'no-store' },
    { timeoutMs: 10000, retries: 2, read: (r) => r.json() },
  )
const time = (s) => new Date(s).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' })
const warn = (msg) => {
  console.warn(msg)
  process.exitCode = 1
}
const late = (s) => !Number.isFinite(Date.parse(s)) || Date.now() - Date.parse(s) > 9 * 3600000
let checks = []
try {
  const status = await read(raw + 'automation-status/status.json')
  console.log('마지막 실행 종료 (한국 시간)', time(status.finishedAt))
  console.log('실행 결과', { ok: '정상', partial: '부분 성공', failed: '실패' }[status.state])
  console.log(
    '요약 완료 / 요청',
    status.summaries ?? '-',
    '/',
    status.requested ?? '-',
    '해설 완료',
    status.issues ?? '-',
  )
  for (const message of rejectionMessages(status)) console.log(message)
  checks = status.articleChecks || []
  if (status.groupChecks != null)
    console.log(
      '사건 대조',
      status.groupChecks,
      '쌍, AI 분리',
      status.groupRemoved,
      '건, 이전 연결 분리',
      status.detached,
      '건, 본문 불일치',
      status.bodyMismatch || 0,
      '건, 원문 교체',
      status.sourceSwitches || 0,
      '건, 중복 검수 절약',
      status.duplicateDrafts || 0,
      '건',
    )
  const run = assess(status, null, Date.parse(status.startedAt))
  for (const a of notice(status, run.time, run.flags).alerts)
    if (['low_coverage', 'coverage_missing'].includes(a.code))
      console.log('경고 #' + alertRef(a.key), a.message)
  if (status.coverage) {
    const c = status.coverage
    if ([c.linkedOnly, c.reviewHeld, c.bodyUnavailable, c.noCandidate, c.notSelected].some(Number))
      console.log(
        '주요뉴스 미반영 원인별 건수',
        '검수본에 핵심 내용 부족',
        c.linkedOnly || 0,
        '검수 보류',
        c.reviewHeld || 0,
        '본문 확보 실패',
        c.bodyUnavailable || 0,
        '후보 없음',
        c.noCandidate || 0,
        '기타 미선정',
        c.notSelected || 0,
      )
    if (status.termsRemoved) console.log('해설 재검수 전 제외한 선택 용어', status.termsRemoved, '개')
    console.log(
      '주요뉴스 표본 대조',
      status.live ? '운영 반영' : '배포 전',
      c.included ?? '-',
      '/',
      c.total,
      '일부',
      c.partial ?? '-',
      '누락',
      c.missing ?? '-',
      '주요 기사 단독 재작성',
      status.majorRewrites || 0,
    )
    const warning = coverageWarning(c)
    if (warning && status.live) warn(warning)
  }
  if (status.elapsedSeconds != null)
    console.log(
      '소요 시간',
      Math.ceil(status.elapsedSeconds / 60),
      '분 / 내부 제한',
      status.limitMinutes ?? '-',
      '분',
    )
  if (status.update === 'available') console.log('뉴스용 Codex 새 버전 있음')
  if (status.recovered) console.log('검증본 배포 복구 완료')
  if (status.applied != null) console.log('실제 기사 반영', status.applied, '건')
  if (status.model) console.log('이번 회차 기본 모델', status.model)
  if (status.refreshRequested != null)
    console.log(
      '재작성 대상',
      status.refreshRequested,
      '후속 원문 사용',
      status.followupsUsed ?? 0,
      '발행 전 검사',
      status.readerChecked ?? '-',
      '보류',
      status.readerHeld ?? '-',
    )
  const pairs = status.contrastStats,
    drafts = status.contrastDrafts
  if (pairs)
    console.log(
      '매체 비교 대상 없음',
      pairs.noPair,
      '이전 확인',
      pairs.alreadyChecked,
      '미처리',
      pairs.limit,
      '본문 누락',
      pairs.missingBody,
      '본문 동일',
      pairs.sameBody,
      '확보',
      status.viewPairs,
    )
  if (drafts)
    console.log(
      '비교 대상 기사 검수 실패',
      drafts.articleFailed ?? 0,
      '비교 초안 기준 차이 미제시',
      drafts.noDifference,
      '형식 오류',
      drafts.invalid,
      '사건 불일치',
      drafts.sameEventFailed,
      '발언자만 다름',
      drafts.speakerOnly,
      '관점 차이 부족',
      drafts.notDistinct,
      '인용 근거 미달',
      drafts.proof,
      '통과',
      drafts.approved,
      '실제 표시',
      status.comparisons ?? '-',
    )
  if (status.detailCount)
    console.log(
      '새 상세 요약',
      status.detailCount,
      '건, 평균',
      status.meanSummary,
      '자, 배경',
      status.meanBackground,
      '자, 합계',
      status.meanDetail,
      '자',
    )
  if (status.issueTarget)
    console.log(
      '해설 반영 / 목표',
      status.issues ?? 0,
      '/',
      status.issueTarget,
      '후보 요청',
      status.issueRequests,
    )
  if (status.staleQuotesHeld != null)
    console.log(
      '장중 기사 보류',
      status.staleQuotesHeld,
      '중복 본문 생략',
      status.duplicateBodies ?? 0,
      '대체 매체 쌍 확보',
      status.alternatePairs ?? 0,
    )
  if (status.context?.lifeRepeated || status.context?.lifeRetryTargets)
    console.log(
      '생활 영향 반복',
      status.context.lifeRepeated,
      '재작성 대상',
      status.context.lifeRetryTargets ?? status.context.lifeRepeated,
      '재작성 승인',
      status.context.lifeRewritten || 0,
    )
  if (status.probeSize) console.log('첫 묶음 검수 통과', status.probePassed, '/', status.probeSize)
  if (status.revision) console.log('실행 코드', status.revision.slice(0, 8))
  if (status.next6 != null)
    console.log('보관 기간 기준 6시간·12시간 후 후보', status.next6, status.next12, '건')
  if (status.categories)
    console.log(
      '분야별 후보 → 완성',
      Object.entries(status.categories)
        .map(([k, n]) => k + ' ' + (status.candidates?.[k] ?? '-') + '→' + n)
        .join(', '),
    )
  if (status.summaryExtras != null)
    console.log(
      '추가 기사',
      status.summaryExtras,
      '추가 해설',
      status.issueExtras || 0,
      '검수 재요청',
      status.reviewRetries || 0,
    )
  const ctx = status.context
  if (ctx)
    console.log(
      '부가 정보',
      {
        failed: '실패',
        partial: '일부 검수 누락',
        skipped: ctx.eligible ? '시간 부족 또는 AI 중단' : '대상 없음',
        empty: '적합한 제안 없음',
        checked: '검수 완료',
      }[ctx.state],
      '생활 영향',
      ctx.lifeAccepted,
      '/',
      ctx.lifeProposed,
      '관련 기사',
      ctx.relatedAccepted,
      '/',
      ctx.relatedProposed,
      '현재 표시 기사 수',
      ctx.life,
      ctx.related,
    )
  if (ctx?.reason)
    console.log(
      '부가 정보 사유',
      {
        no_target: '대상 없음',
        blocked: 'AI 작업 중단',
        deadline: '시간 부족',
        draft: '초안 응답 오류',
        review: '검수 응답 오류',
        no_valid: '제안 조건 미충족',
        no_proposal: '제안 없음',
      }[ctx.reason] || ctx.reason,
    )
  const c = status.comparison
  if (c)
    console.log(
      '최근 모델 비교',
      time(c.at),
      c.baseline,
      '과',
      c.model,
      c.unavailable
        ? '비교 결과 없음'
        : `두 초안 확보 ${c.paired}건, 기본 우세 ${c.baselineWins}건, 비교 우세 ${c.candidateWins}건, 동점 ${c.ties}건, 모두 탈락 ${c.neither}건`,
    )
  if (status.trend) {
    const t = status.trend
    const delta = (n) => (Number.isInteger(n) ? (n > 0 ? '+' : '') + n + '%p' : '비교 전')
    console.log(
      '직전',
      t.priorRuns,
      '회 대비 요약',
      delta(t.summaryChange),
      '주요뉴스',
      delta(t.coverageChange),
      '반복 보류',
      t.repeated,
      '건, 반복 장애',
      t.recurringProblems,
      '종류',
    )
    console.log(
      '반복 요청 방지',
      status.repeatSkipped || 0,
      '회, 예비 요약 승인',
      status.backupAccepted || 0,
      '건, 다른 모델 재작성',
      status.crossRequests || 0,
      '회, 승인',
      status.crossAccepted || 0,
      '건, 주요뉴스 보완',
      status.headlineRecovered || 0,
      '/',
      status.headlineRepairs || 0,
    )
  }
  const d = status.daily
  if (d) {
    const pct = (n) => (n === null ? '대상 없음' : n + '%')
    console.log(d.date, '한국 시간 누적', d.runs, '회 중 운영 반영', d.liveRuns, '회')
    console.log(
      '본문 수집률',
      pct(d.bodyPct),
      '요약 완료율',
      pct(d.summaryPct),
      '초안 검수 통과율',
      pct(d.reviewPct),
      '해설 후보 통과율',
      pct(d.issuePct),
      '해설 목표 달성률',
      pct(d.issueGoalPct ?? null),
    )
    console.log(
      '대체 본문',
      d.alternates,
      '건, 중복 제거',
      d.duplicates,
      '건, 근거 부족 비교 제외',
      d.viewsDropped,
      '건',
    )
    if (d.lifeProposed != null)
      console.log(
        '누적 생활 영향 승인',
        d.lifeAccepted,
        '/',
        d.lifeProposed,
        '관련 기사 승인',
        d.relatedAccepted,
        '/',
        d.relatedProposed,
        '처리 오류',
        d.contextFailures,
        '회',
      )
    if (d.warnings.length) console.warn('일일 점검', d.warnings.join(', '))
  }
  if (status.state !== 'ok' && !advisory(status)) warn(status.problems.join(', '))
  if (late(status.finishedAt)) warn('9시간 넘게 실행 소식이 없습니다.')
} catch (e) {
  warn(
    e.message.includes('404')
      ? '아직 노트북에서 새 상태 기록이 올라오지 않았습니다.'
      : '노트북 상태 기록을 조회하지 못했습니다.',
  )
}
try {
  const [feed, issues] = await Promise.all(
    ['feed', 'issues'].map((name) => read(raw + 'master/public/' + name + '.json')),
  )
  const titles = new Map(
    feed.events.flatMap((e) =>
      [...e.articles, ...(e.history || [])].map((a) => [fingerprint(a.url), a.title]),
    ),
  )
  const fields = {
    summary: '요약',
    background: '배경',
    headline: '제목',
    title: '제목',
    oneLine: '한 줄 요약',
    whatHappened: '사건',
    meaning: '의미',
    impact: '영향',
    watch: '관전 지점',
    terms: '용어',
    intents: '해석',
  }
  for (const c of checks) {
    const title = c.ref && titles.get(c.ref)
    const parts = (c.fields || []).map((f) => {
      const [k, i] = f.split('.')
      return fields[k] + ' ' + (Number(i) + 1) + '번'
    })
    console.log(
      [
        c.kind === 'issues' ? '해설' : '기사',
        c.position ? c.position + '번' : '기존 기사',
        c.category,
        c.outlet,
        title || c.ref,
        c.chars && '본문 ' + c.chars + '자',
        c.headlineTarget && '주요뉴스',
        c.followup ? '후속 보도' : c.switched ? '재시도 원문 교체' : c.alternate && '대체 원문',
        c.reasons.map((r) => labels[r] || labels.unknown).join(' → '),
        parts.join(', '),
      ]
        .filter(Boolean)
        .join(' · '),
    )
  }
  const count = feed.events.filter(isPublishable).length
  const verified = feed.events.filter((e) => e.reviewVersion === 2 && isPublishable(e)).length
  console.log('별도 AI 검수 완료', verified, '건')
  if (verified !== feed.events.length) warn('이전 방식으로 작성된 기사가 남아 있습니다.')
  console.log('GitHub 수집 시각 (한국 시간)', time(feed.generatedAt))
  console.log('요약 기준 통과 / 전체', count, '/', feed.events.length)
  if (count < 20 || count !== feed.events.length) warn('요약 품질 기준 미달')
  if (late(feed.generatedAt)) warn('뉴스 수집 후 9시간이 넘었습니다.')
  if (await matchesLive(feed, issues)) console.log('운영 사이트 기사와 해설이 GitHub와 일치합니다.')
  else warn('운영 사이트와 GitHub의 기사·해설 일치를 확인하지 못했습니다.')
} catch {
  warn('GitHub 기사·해설을 확인하지 못했습니다.')
}
