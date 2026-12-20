import { diagnoseAccess, retryDeployment, git } from './lib-publish.mjs'
import { recordRecovery, reasonFor, reasons as failureText } from './lib-status.mjs'
// 반드시 같은 작업 잠금을 쓰는 manage.ps1에서 실행한다.
import { join } from 'node:path'
import { mkdtempSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { activeCLI, activate, checkUpdate, installCandidate, runCodex } from './lib-codex.mjs'
import { callCodex, codexVersion } from './lib-ai.mjs'
import { original } from './lib-editor.mjs'
import { repo, saveJson, readJson } from './lib-files.mjs'
import { validateResult } from './lib-quality.mjs'
import { screen } from './lib-review.mjs'

async function verify(name, expected) {
  const version = await runCodex(['--version'], { timeout: 15000 }, name)
  const detected = version.output.match(/codex(?:-cli)?\s+(\d+\.\d+\.\d+)/i)?.[1]
  if (version.code !== 0 || !detected || (expected && expected !== detected)) throw Error('version')
  const auth = await runCodex(['login', 'status'], { timeout: 20000 }, name)
  if (auth.code !== 0) throw Error('ai_login')
  const text =
    '가상의 다솔시는 도서관 신축 예산을 승인했다. 개관은 8월로 예정됐다. 주민들은 도서관이 멀어 불편을 겪었다. 이에 주민들이 청원서를 제출했다.'
  const input =
    '도구와 파일을 사용하지 말고 아래 가상 기사만 읽어 한국어 JSON 객체 하나를 답한다. summary는 예산 승인과 개관 계획을 각각 한 문장으로, background는 기존 불편과 청원을 각각 한 문장으로 쓴다. 숫자와 단위를 유지한다. 각 필드는 두 문장으로 마침표로 끝낸다. importance는 5, category는 사회다. ' +
    text
  const result = await callCodex(input, original, 150000, name)
  if (!result.raw) throw Error(result.reason)
  const row = { id: 'sample', text, category: '사회' }
  let answer
  try {
    answer = JSON.parse(result.raw)
  } catch {
    throw Error('sample')
  }
  const valid = screen(row, validateResult(row, answer))
  if (
    !valid ||
    !valid.summary.includes('8월') ||
    !valid.summary.includes('승인') ||
    !valid.background.includes('청원')
  )
    throw Error('sample')
  const dir = mkdtempSync(join(repo, '.pipeline', 'verify-'))
  try {
    const path = join(dir, 'result.json')
    saveJson(path, valid)
    if (readJson(path).summary !== valid.summary) throw Error('sample')
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 3 })
  }
  console.log('버전, 로그인, 읽기 전용 응답, 샘플 요약 저장 확인', detected)
}

const reasons = {
  version: '버전 불일치',
  sample: '샘플 검증 실패',
  ai_login: '로그인 상태 확인 필요',
  ai_quota: '사용 한도 확인 필요',
  ai_model: '모델 지원 확인 필요',
  ai_missing: '실행 파일 확인 필요',
  registry: '최신 버전 조회 실패',
  install_failed: '전용 폴더 설치 실패',
  no_previous: '이전 버전 기록 없음',
  ai_timeout: '응답 시간 초과',
}
try {
  if (process.env.WITCHHUNT_MAINTENANCE !== 'locked') throw Error('lock')
  const mode = process.argv[2]
  console.log('뉴스 작업 Node.js', process.version)
  if (mode === 'inspect' || mode === 'retrydeploy') {
    if (mode === 'inspect') {
      await diagnoseAccess()
      console.log('Vercel 운영 프로젝트 접근 확인')
    } else {
      const recovered = await retryDeployment()
      if (recovered) {
        console.log('검증본 운영 반영 확인')
        try {
          recordRecovery(JSON.parse(git(['show', 'HEAD:public/feed.json'])))
        } catch {
          console.error('복구 상태 기록 실패')
          process.exit(1)
        }
      } else console.log('재배포 대상 없음')
    }
    process.exit(0)
  }
  const installed = await codexVersion()
  const current = activeCLI()
  if (mode === 'rollback') {
    if (!current.previous) throw Error('no_previous')
    await activate(current.previous, verify)
    console.log('이전 버전 복귀 완료')
  } else if (mode === 'verify') {
    await verify(current.active)
  } else if (mode === 'update' || mode === 'check') {
    const info = await checkUpdate(installed, true)
    console.log('현재 버전', installed || '미확인', 'npm 최신 안정판', info.latest || '미확인')
    if (info.state === 'unknown') throw Error('registry')
    if (mode === 'update' && info.state === 'available') {
      const next = await installCandidate(info.latest)
      await activate(next, (name) => verify(name, info.latest))
      console.log('뉴스 전용 Codex 전환 완료')
    }
  } else throw Error('mode')
} catch (e) {
  console.error(reasons[e.message] || failureText[reasonFor(e, 'unknown')])
  process.exitCode = 1
}
