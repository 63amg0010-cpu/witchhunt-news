// 예약 회차의 실제 산출물만 읽는다. 배포나 알림 전송은 하지 않는다.
import { join } from 'node:path'
import { existsSync } from 'node:fs'
import { repo, readJson } from './lib-files.mjs'
import { hermesNotice as notice } from './lib-notice.mjs'
import { assess, delivery } from './lib-monitor.mjs'
import { git, liveState } from './lib-publish.mjs'
import { isPublishable } from './lib-quality.mjs'
const read = (name) => {
  const path = join(repo, '.pipeline', name + '.json')
  return existsSync(path) ? readJson(path) : null
}
const json = process.argv.includes('--json')
try {
  const status = read('status')
  const { time, flags, pending } = assess(status, read('progress'))
  if (pending)
    console.log(
      json ? JSON.stringify(notice(status, time, [], true)) : 'WAIT ' + time + ' 실행 중 또는 점검 전',
    )
  else {
    if (existsSync(join(repo, '_deploy_failed.json'))) flags.push('미완료 배포 있음')
    if (status?.live) {
      const feed = JSON.parse(git(['show', 'HEAD:public/feed.json']))
      const issues = JSON.parse(git(['show', 'HEAD:public/issues.json']))
      if (feed.events.length < 20 || feed.events.some((e) => e.reviewVersion !== 2 || !isPublishable(e)))
        flags.push('검수 자료 확인 필요')
      const current = await liveState(feed, issues)
      if (current === 'unreachable') flags.push('운영 사이트 조회 실패')
      else if (current !== 'match') flags.push('운영 기사 또는 해설 불일치')
    }
    const messages = delivery(status, time, flags)
    if (messages.length) {
      console.log(
        json ? JSON.stringify(notice(status, time, messages)) : 'ALERT ' + time + ' ' + messages.join(', '),
      )
      process.exitCode = 1
    } else if (json) console.log(JSON.stringify(notice(status, time, messages)))
    else
      console.log(
        'OK',
        time,
        '요약',
        status.summaries,
        '/',
        status.requested,
        '해설',
        status.issues ?? 0,
        '/',
        status.issueRequests ?? 0,
        '배포',
        status.published,
      )
  }
} catch {
  console.log(
    json
      ? JSON.stringify(notice(null, assess(null, null).time, ['뉴스 상태 점검 오류']))
      : 'ALERT 뉴스 상태 점검 오류',
  )
  process.exitCode = 1
}
