// GitHub에서 노트북의 완료 기록만 확인한다. AI 실행·배포·상태 쓰기는 하지 않는다.
import { heartbeat } from './lib-monitor.mjs'
import { setTimeout as wait } from 'node:timers/promises'

const url =
  'https://api.github.com/repos/63amg0010-cpu/witchhunt-news/contents/status.json?ref=automation-status'
for (let i = 0; i < 3; i++) {
  try {
    const headers = { Accept: 'application/vnd.github.raw+json' }
    if (process.env.GH_TOKEN) headers.Authorization = 'Bearer ' + process.env.GH_TOKEN
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(12000), redirect: 'error' })
    if (!res.ok) throw Error()
    const status = await res.json()
    if (!heartbeat(status)) {
      console.error(
        '::error::WitchHunt 예약 완료 기록 누락 또는 지연. 노트북 전원·인터넷·예약·상태 업로드를 확인하세요.',
      )
      process.exitCode = 1
    } else console.log('예약 완료 기록 확인. 기사 품질과 배포 결과는 별도 점검합니다.')
    break
  } catch {
    if (i < 2) await wait(10000)
    else {
      console.error('::error::WitchHunt 원격 상태 조회 실패')
      process.exitCode = 1
    }
  }
}
