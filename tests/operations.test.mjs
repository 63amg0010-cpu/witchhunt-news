import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { mkdtempSync, mkdirSync, cpSync, writeFileSync, readdirSync, existsSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { budget, allowance, minute, orderedMap } from '../scripts/lib-budget.mjs'
import { assess, slot } from '../scripts/lib-monitor.mjs'
import { newer, activate, cliCommand } from '../scripts/lib-codex.mjs'
import { readJson, saveJson } from '../scripts/lib-files.mjs'
import { deploy, deploymentError, liveState } from '../scripts/lib-publish.mjs'

function tmp(t) {
  const dir = mkdtempSync(join(tmpdir(), '뉴스 자동화-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return dir
}

test('실제 예약 제한시간과 배포·상태 기록 여유 시간을 적용한다', () => {
  const old = budget(0, 40),
    newer = budget(0, 75)
  assert.equal(old.minutes, 35)
  assert.equal(newer.minutes, 65)
  assert.equal(old.editEnd, 24 * minute)
  assert.equal(newer.editEnd, 49 * minute)
  assert.equal(budget(0, 'unknown').minutes, 35)
  assert.throws(() => budget(0, 10), /short_schedule/)
  assert.throws(() => allowance(Date.now() - 1, 60 * minute), /pipeline_timeout/)
  assert.equal(allowance(Infinity, 15000), 15000)
})
test('동시 수집은 제한하고 기사 순서를 유지한다', async () => {
  let busy = 0,
    peak = 0
  const outputs = await orderedMap([5, 3, 1, 2], 2, async (n) => {
    busy++
    peak = Math.max(peak, busy)
    await new Promise((r) => setTimeout(r, n))
    busy--
    return n
  })
  assert.deepEqual(outputs, [5, 3, 1, 2])
  assert.equal(peak, 2)
})
test('버전 비교는 숫자를 사용하고 배포 후보와 경로 입력은 거부한다', () => {
  assert.equal(newer('0.179.0', '0.163.0'), true)
  assert.equal(newer('0.100.1', '0.99.1'), true)
  assert.equal(newer('0.179.0-alpha.1', '0.163.0'), false)
  assert.equal(newer('0.163.0', '0.179.0'), false)
  assert.throws(() => cliCommand('../../other'), /ai_missing/)
})
test('저장 검증에 실패한 후보는 선택되지 않으며 이전 버전으로 복귀할 수 있다', async (t) => {
  const file = join(tmp(t), 'selection.json')
  const reject = async () => {
    throw Error('sample')
  }
  await assert.rejects(activate('0.179.0-abcdef', reject, file), /sample/)
  assert.equal(existsSync(file), false)
  const ok = async () => {}
  await activate('0.179.0-abcdef', ok, file)
  assert.equal(readJson(file).previous, 'system')
  await assert.rejects(activate('0.180.0-abcdef', reject, file), /sample/)
  assert.equal(readJson(file).active, '0.179.0-abcdef')
  await activate(readJson(file).previous, ok, file)
  assert.equal(readJson(file).active, 'system')
})
test('인증 거부, 연결 실패, 빌드 오류 및 제한을 구분한다', () => {
  for (const [text, expected] of [
    ['Not authorized', 'access'],
    ['403 forbidden', 'access'],
    ['No existing credentials', 'login'],
    ['Token is not valid', 'login'],
    ['link_required', 'project'],
    ['429 too many requests', 'rate'],
    ['build failed', 'build'],
    ['EAI_AGAIN', 'network'],
    ['unknown', 'cli'],
  ]) {
    assert.equal(deploymentError({ output: text }), 'vercel_' + expected)
  }
  assert.equal(deploymentError({ expired: true }), 'vercel_timeout')
})
test('기존 운영본이 더 최신이면 재배포 금지, 일치할 때는 프로젝트 연결 없이 종료', async (t) => {
  const e = {
    summary: '공공 도서관 공사가 시작됐다.',
    background: '시의회가 예산을 승인했다.',
    category: '사회',
    importance: 4,
    reviewVersion: 2,
  }
  const feed = {
    generatedAt: '2026-12-20T03:00:00Z',
    events: Array.from({ length: 20 }, (_, id) => ({ ...e, id })),
  }
  const issues = { generatedAt: feed.generatedAt, issues: [] }
  let live = feed
  t.mock.method(globalThis, 'fetch', async (url) => Response.json(url.includes('feed.json') ? live : issues))
  await deploy(feed, issues)
  live = { ...feed, generatedAt: '2026-12-20T04:00:00Z' }
  await assert.rejects(deploy(feed, issues), /newer_live/)
  live = {}
  assert.equal(await liveState(feed, issues), 'unreachable')
})
test('한국 시각 기준 00:05 회차 누락, 시간 초과, 부분 성공과 정상 무대상을 구분한다', () => {
  const now = Date.parse('2026-12-19T16:30:00Z')
  assert.equal(new Date(slot(now)).toISOString(), '2026-12-19T15:05:00.000Z')
  const startedAt = '2026-12-19T15:05:32Z'
  const status = {
    state: 'ok',
    startedAt,
    github: true,
    live: true,
    requested: 0,
    issueRequests: 0,
    uploaded: true,
  }
  assert.equal(assess(null, null, now - 70 * minute).pending, true)
  assert.equal(assess(null, null, now).flags.length, 1)
  assert.equal(assess(status, null, now).flags.length, 0)
  assert.ok(assess({ ...status, uploaded: false }, null, now).flags.length)
  assert.ok(assess({ ...status, requested: 10, summaries: 0 }, null, now).flags.includes('요약 누락'))
  assert.ok(
    assess(null, { state: 'running', startedAt, limitMinutes: 65 }, now).flags.includes(
      '작업 종료 기록 누락',
    ),
  )
  assert.equal(
    assess(null, { state: 'running', startedAt, limitMinutes: 65 }, now - 40 * minute).pending,
    true,
  )
})
test('격리된 CLI에서 원본 파일 없이 표준 출력으로 복구하고 권한·로그인 오류 시 전환을 거부한다', (t) => {
  const dir = tmp(t)
  cpSync('scripts', join(dir, 'scripts'), { recursive: true })
  cpSync('shared', join(dir, 'shared'), { recursive: true })
  const version = '0.179.0-abcdef'
  const bin = join(dir, '.pipeline', 'codex', version, 'node_modules', '@openai', 'codex', 'bin')
  mkdirSync(bin, { recursive: true })
  saveJson(join(dir, '.pipeline', 'codex-active.json'), { active: version })
  writeFileSync(
    join(bin, 'codex.js'),
    `
 if(process.argv.includes('--version'))console.log('codex-cli 0.179.0')
 else if(process.argv.includes('login'))process.exitCode=process.env.FAIL==='login'?1:0
 else if(!process.argv.includes('read-only'))process.exitCode=1
 else if(process.env.FAIL==='empty')console.error('file permissions denied')
 else if(process.env.FAIL==='json')console.log('unexpected log')
 else console.log(JSON.stringify({summary:'다솔시가 도서관 신축 예산을 승인했다. 개관은 8월로 예정됐다.',background:'도서관이 멀어 주민이 불편을 겪었다. 주민들이 청원서를 제출했다.',importance:5,category:'사회'}))
 `,
  )
  for (const fail of ['', 'login', 'empty', 'json']) {
    const result = spawnSync(process.execPath, ['scripts/cli-maintenance.mjs', 'verify'], {
      cwd: dir,
      env: { ...process.env, WITCHHUNT_MAINTENANCE: 'locked', FAIL: fail },
      encoding: 'utf8',
    })
    assert.equal(result.status, fail ? 1 : 0, result.stderr)
    assert.doesNotMatch(result.stdout + result.stderr, /다솔시|permissions denied|unexpected log/)
    assert.deepEqual(
      readdirSync(join(dir, '.pipeline')).filter((s) => s.startsWith('verify-')),
      [],
    )
  }
})

test(
  '로그인과 프로젝트 연결 실패를 구분하며 계정 정보를 남기지 않는다',
  { skip: process.platform === 'win32' },
  (t) => {
    const dir = tmp(t)
    cpSync('scripts', join(dir, 'scripts'), { recursive: true })
    cpSync('shared', join(dir, 'shared'), { recursive: true })
    writeFileSync(
      join(dir, 'npx'),
      `#!/bin/sh
test "$3" = whoami || exit 2
echo private-user
if [ "$CASE" = login ]; then echo 'No existing credentials' >&2; exit 1; fi
exit 0
`,
      { mode: 0o755 },
    )
    for (const mode of ['login', 'project']) {
      const result = spawnSync(process.execPath, ['scripts/cli-maintenance.mjs', 'inspect'], {
        cwd: dir,
        encoding: 'utf8',
        env: {
          ...process.env,
          PATH: dir + ':' + process.env.PATH,
          CASE: mode,
          WITCHHUNT_MAINTENANCE: 'locked',
          VERCEL_PROJECT_ID: '',
          VERCEL_ORG_ID: '',
        },
      })
      assert.equal(result.status, 1)
      assert.match(result.stderr, mode === 'login' ? /로그인 확인 필요/ : /프로젝트 연결 확인 필요/)
      assert.equal(result.stdout.includes('로그인 확인 완료'), mode === 'project')
      assert.doesNotMatch(result.stdout + result.stderr, /private-user/)
    }
  },
)
