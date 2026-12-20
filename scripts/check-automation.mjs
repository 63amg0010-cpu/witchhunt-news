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
  if (status.state !== 'ok') warn(status.problems.join(', '))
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
  const count = feed.events.filter(isPublishable).length
  console.log('GitHub 수집 시각 (한국 시간)', time(feed.generatedAt))
  console.log('요약 기준 통과 / 전체', count, '/', feed.events.length)
  if (count < 20 || count !== feed.events.length) warn('요약 품질 기준 미달')
  if (late(feed.generatedAt)) warn('뉴스 수집 후 9시간이 넘었습니다.')
  if (await matchesLive(feed, issues)) console.log('운영 사이트 기사와 해설이 GitHub와 일치합니다.')
  else warn('운영 사이트와 GitHub의 기사·해설 일치를 확인하지 못했습니다.')
} catch {
  warn('GitHub 기사·해설을 확인하지 못했습니다.')
}
