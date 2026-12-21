import { diagnoseAccess, retryDeployment, git } from './lib-publish.mjs'
import { recordRecovery, reasonFor, reasons as failureText } from './lib-status.mjs'
// 반드시 같은 작업 잠금을 쓰는 manage.ps1에서 실행한다.
import { join } from 'node:path'
import { mkdtempSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { activeCLI, activate, checkUpdate, installCandidate, runCodex } from './lib-codex.mjs'
import { callCodex, codexVersion } from './lib-ai.mjs'
import { verifyProduction } from './lib-verify.mjs'
import { repo } from './lib-files.mjs'
async function verify(name, expected) {
  const version = await runCodex(['--version'], { timeout: 15000 }, name)
  const detected = version.output.match(/codex(?:-cli)?\s+(\d+\.\d+\.\d+)/i)?.[1]
  if (version.code !== 0 || !detected || (expected && expected !== detected)) throw Error('version')
  const auth = await runCodex(['login', 'status'], { timeout: 20000 }, name)
  if (auth.code !== 0) throw Error('ai_login')
  const dir = mkdtempSync(join(repo, '.pipeline', 'verify-'))
  try {
    await verifyProduction(dir, (input, model, timeout, schema) =>
      callCodex(input, model, timeout, name, schema),
    )
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 3 })
  }
  console.log('버전, 로그인, 단신·중간·장문 요약 3건과 해설 1건 독립 검수 및 저장 확인', detected)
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
