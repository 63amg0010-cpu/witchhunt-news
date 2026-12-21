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
  cpSync('AGENTS.md', join(dir, 'AGENTS.md'))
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
 else {
   const rows=JSON.parse(require('fs').readFileSync(0,'utf8').trim().split('\\n').at(-1))
   let result={}
   if(rows[0].drafts){
     for(const {source,drafts} of rows)for(const d of drafts){
       const quote=source.mainText||source.text
       const evidence=Object.fromEntries(Object.keys(d.units).map(k=>[k,{source:source.mainText?'mainText':'text',quote}]))
       result[d.key]={facts:process.env.FAIL!=='review',people:true,numbers:true,context:true,readable:true,
         aligned:true,neutral:true,score:4,fix:[],quote:quote.slice(0,24),evidence}
     }
   } else if(rows[0].eventId){
     result=[{eventId:rows[0].eventId,title:'나래시 저녁 돌봄 교실 운영',oneLine:'나래시가 저녁 돌봄 교실을 열어요.',
       whatHappened:'기존 교실은 일찍 문을 닫았어요. 학부모가 의견을 냈어요. 시의회는 예산을 의결했어요.',
       meaning:'운영 시간이 길어져요. 학교 공간을 활용해요. 새 건물은 짓지 않아요. 준비 기간을 줄일 수 있어요.',
       impact:'보호자가 아이를 데리러 가야 해요. 이용료는 없어요. 식사를 제공해요.',
       watch:'대기 인원을 공개할 예정이에요. 추가 개설 여부는 이후 검토해요.',
       intents:[{label:'퇴근 전 돌봄',text:'부모가 일하는 동안 아이를 돌보기 위해서예요.'}],terms:[]}]
   } else {
     for(const row of rows){
       const lines=row.text.split(/(?<=\\.) /)
       result[row.id]={headline:row.title,summary:lines.slice(0,row.summaryCount),background:lines.slice(row.summaryCount,row.summaryCount+row.backgroundCount),importance:6,category:'사회'}
     }
   }
   console.log(JSON.stringify(result))
 }
 `,
  )
  for (const fail of ['', 'login', 'empty', 'json', 'review']) {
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
test('과거 응답은 회차와 입력이 일치할 때만 재검사하고 원문과 계정 정보는 출력하지 않는다', (t) => {
  const dir = tmp(t)
  cpSync('scripts', join(dir, 'scripts'), { recursive: true })
  const root = join(dir, '.pipeline', 'audit-1533')
  for (const name of ['work', 'responses']) mkdirSync(join(root, name), { recursive: true })
  const summary = { id: 'private123', text: '원래 본문', category: '사회' }
  const issue = { eventId: 'private456', mainText: '비공개 자료', category: '사회' }
  const timestamp = '2026-12-20T06:22:45Z'
  saveJson(join(root, 'status.json'), {
    startedAt: '2026-12-20T06:21:00Z',
    finishedAt: '2026-12-20T06:33:00Z',
    requested: 1,
    summaries: 0,
    issueRequests: 1,
    issues: 0,
    aiCalls: 2,
  })
  for (const [name, value] of Object.entries({
    _articles: [summary],
    _summaries: {},
    _issue_in: [issue],
    _issue_out: [],
  }))
    saveJson(join(root, 'work', name + '.json'), value)
  const sample = (name, rows, reply, when = timestamp, review = false) => {
    const events = [
      { type: 'session_meta', payload: { cwd: 'C:\\Temp\\witchhunt-ai-abcdef' } },
      {
        type: 'event_msg',
        payload: {
          type: 'user_message',
          message:
            (review ? '독립적인 한국어 뉴스 데스크 검수' : '뉴스 편집 작업. 도구 사용') +
            '\n' +
            JSON.stringify(rows),
        },
      },
      {
        type: 'response_item',
        payload: {
          type: 'message',
          role: 'assistant',
          phase: 'final_answer',
          content: [{ text: JSON.stringify(reply) }],
        },
      },
    ]
    writeFileSync(
      join(root, 'responses', name + '.jsonl'),
      events.map((e) => JSON.stringify({ ...e, timestamp: when })).join('\n'),
    )
  }
  sample('draft', [summary], {})
  sample(
    'verdict',
    [{ source: issue, drafts: [{ key: 'k0', copy: {} }] }],
    { k0: { facts: false } },
    timestamp,
    true,
  )
  sample('unrelated', [{ ...summary, text: '다른 본문' }], {})
  sample('old', [summary], {}, '2026-12-20T05:33:00Z')
  const result = spawnSync(process.execPath, ['scripts/audit-rejections.mjs', 'audit-1533'], {
    cwd: dir,
    encoding: 'utf8',
  })
  assert.equal(result.status, 0, result.stderr)
  assert.doesNotMatch(result.stdout, /private|원래 본문|비공개 자료|다른 본문/)
  const audit = JSON.parse(result.stdout)
  assert.deepEqual(
    audit.results.map((x) => x.matched),
    [1, 1],
  )
  assert.match(audit.results[0].observed[0], /누락/)
  assert.match(audit.results[1].observed[0], /사실관계/)
  // 요약에서 멈춘 회차에는 이전 실행의 이슈 파일이 남아 있다.
  const stopped = readJson(join(root, 'status.json'))
  delete stopped.issueRequests
  delete stopped.issues
  saveJson(join(root, 'status.json'), stopped)
  const v3 = { ...summary, editorialVersion: 3, title: '새 도서관 예산 승인' }
  saveJson(join(root, 'work', '_articles.json'), [v3])
  sample(
    'draft',
    [
      {
        ...v3,
        summaryCount: [1, 2],
        importantCount: [1, 2],
        backgroundCount: [1, 1],
        maxChars: 110,
        requiredNumbers: [],
      },
    ],
    {
      [summary.id]: {
        headline: v3.title,
        summary: ['시의회가 도서관 예산을 승인했다.'],
        background: '주민들이 청원서를 제출했다.',
        importance: 6,
      },
    },
    timestamp,
  )
  const retry = spawnSync(process.execPath, ['scripts/audit-rejections.mjs', 'audit-1533'], {
    cwd: dir,
    encoding: 'utf8',
  })
  assert.equal(retry.status, 0, retry.stderr)
  const rows = JSON.parse(retry.stdout).results
  assert.equal(rows.length, 1)
  assert.equal(rows[0].arrayDraftsParsed, 1)
  assert.doesNotMatch(retry.stdout, /private|도서관|청원서/)
})
