import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync, mkdirSync, cpSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { execFileSync, spawnSync } from 'node:child_process'
import { extractBody } from '../scripts/lib-article.mjs'
import { generate, classifyAI } from '../scripts/lib-ai.mjs'
import { validateResult } from '../scripts/lib-quality.mjs'
import { publication, matchesLive } from '../scripts/lib-publish.mjs'
import { fetchRetry } from '../scripts/lib-fetch.mjs'
import { readJson, saveJson } from '../scripts/lib-files.mjs'
import { run } from '../scripts/lib-process.mjs'

const summary = {
  summary: '교육위원회가 교원 보호법을 논의했다.',
  background: '교사들의 요구가 이어졌다.',
  category: '사회',
  importance: 5,
}
const row = (id) => ({
  id,
  title: '교원 보호법',
  category: '사회',
  text: '교원 보호 논의',
  sourceUrl: 'https://example.com/' + id,
})
const temp = (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'witchhunt-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}
test('HTML 메뉴, 광고, 잘린 본문과 오류 페이지 제외', () => {
  const body = Array.from({length:250},(_,i)=>i+'번째 학교 교사들이 지원을 요청했다고 전했다. ').join('')
  const text = extractBody(
    '<nav>상단 메뉴</nav><article><header>광고</header><p>' +
      body +
      '</p><aside>관련 기사</aside></article><footer>댓글</footer>',
  )
  assert.ok(text.length > 1600 && text.length <= 4800)
  assert.doesNotMatch(text, /메뉴|광고|관련|댓글/)
  assert.equal(extractBody('<article>로그인이 필요합니다.</article>'), '')
})
test('429, 500 재시도 후 실패 처리, 403 즉시 중단', async (t) => {
  let calls = 0
  t.mock.method(globalThis, 'fetch', async () => new Response('거절', { status: [429, 500, 403][calls++] }))
  await assert.rejects(fetchRetry('fake', {}, { retries: 2, backoffMs: 0 }), /500/)
  await assert.rejects(fetchRetry('fake', {}, { backoffMs: 0 }), /403/)
  assert.equal(calls, 3)
})
test('깨진 글자, 내용 누락, 다른 사건 해설, 예상 밖 필드 차단', () => {
  for (const bad of [
    { summary: '원문…' },
    { background: [] },
    { importance: 12 },
    { summary: '한글???' },
    { category: '오류' },
    { background: '한글�.' },
  ]) {
    assert.equal(validateResult(row('a'), { ...summary, ...bad }), null)
  }
  assert.deepEqual(validateResult(row('a'), { ...summary, url: 'fake' }), summary)
  assert.equal(
    validateResult({ eventId: 'b', category: '정치', mainText: '본문' }, { eventId: 'a', category: '정치' }),
    null,
  )
})
test('4건씩 요청하고 누락만 재요청, 같은 원문만 재사용', async (t) => {
  const dir = temp(t),
    rows = ['a', 'b', 'c', 'd', 'e'].map(row)
  const calls = []
  const askAI = async (batch) => {
    calls.push(batch.map((r) => r.id))
    return {
      raw: JSON.stringify(
        Object.fromEntries(
          batch.filter((r) => calls.length > 1 || !['b', 'd'].includes(r.id)).map((r) => [r.id, summary]),
        ),
      ),
    }
  }
  assert.equal((await generate(rows, false, { askAI, dir })).count, 5)
  assert.deepEqual(calls, [['a', 'b', 'c', 'd'], ['e'], ['b', 'd']])
  rows[0].text = '수정된 원문'
  await generate(rows, false, { askAI, dir })
  assert.deepEqual(calls.slice(3), [['a']])
})
test('중단 후 앞 묶음 보존, 인증 실패 반복 방지', async (t) => {
  const dir = temp(t),
    rows = ['a', 'b', 'c', 'd', 'e'].map(row)
  const askAI = async (batch) => {
    if (batch.length === 1) throw Error('중단')
    return { raw: JSON.stringify(Object.fromEntries(batch.map((r) => [r.id, summary]))) }
  }
  await assert.rejects(generate(rows, false, { askAI, dir }), /중단/)
  assert.equal(Object.keys(readJson(join(dir, '_summaries.json'))).length, 4)
  const result = await generate(rows, false, {
    dir,
    askAI: async () => ({ raw: '', reason: classifyAI('401 Unauthorized') }),
  })
  assert.deepEqual(result, { count: 4, attempts: 1, reason: 'ai_login' })
  assert.equal(classifyAI('usage limit'), 'ai_quota')
  assert.equal(classifyAI('model is not supported'), 'ai_model')
})
test('없는 결과, 빈 결과, 원문 불일치 시각 유지. 적용된 기사만 시각 갱신', (t) => {
  const dir = temp(t)
  mkdirSync(join(dir, 'public'))
  const path = join(dir, 'public/feed.json'),
    out = join(dir, '_summaries.json')
  const rows = ['a', 'b'].map(row)
  const initial = {
    events: rows.map((r) => ({ ...r, _repUrl: r.sourceUrl, articles: [], summarizedAt: 'old' })),
  }
  saveJson(path, initial)
  saveJson(join(dir, '_articles.json'), rows)
  const apply = () =>
    spawnSync(process.execPath, ['scripts/apply-summaries.mjs'], {
      env: { ...process.env, WITCHHUNT_WORK: dir },
    })
  for (const raw of [null, '{}', '{', '{"b":"단순 문자열"}', '{"x":{}}']) {
    if (raw) writeFileSync(out, raw)
    assert.notEqual(apply().status, 0)
    assert.deepEqual(readJson(path), initial)
  }
  rows[1].sourceUrl = 'https://other.com'
  saveJson(join(dir, '_articles.json'), rows)
  saveJson(out, { a: summary, b: summary })
  assert.equal(apply().status, 0)
  const after = readJson(path)
  assert.equal(after.events[0].summarizedAt, after.summarizedAt)
  assert.equal(after.events[1].summarizedAt, 'old')
})
test('19건 차단, 20건부터 완성본만 배포, 같은 수집 시각의 다른 해설도 감지', async (t) => {
  const now = new Date().toISOString()
  const valid = Array.from({ length: 20 }, (_, id) => ({ id, ...summary }))
  const feed = { generatedAt: now, summarizedAt: now, events: [{}, ...valid] }
  assert.throws(() => publication({ ...feed, events: feed.events.slice(0, 20) }), /too_few/)
  assert.deepEqual(publication(feed).events, valid)
  t.mock.method(globalThis, 'fetch', async (url) =>
    Response.json(url.includes('feed.json') ? feed : { issues: [] }),
  )
  assert.equal(await matchesLive(feed, { issues: [{}] }), false)
  assert.equal(await matchesLive(feed, { issues: [] }), true)
})
test('시간을 초과한 자식 작업만 종료', async () => {
  const result = await run(process.execPath, ['-e', 'setTimeout(()=>{},10000)'], { timeout: 150 })
  assert.equal(result.expired, true)
})

test(
  '격리 저장소에서 실패 보류 → 정상 갱신 → 배포 실패 감지 및 복구, 공개 상태 개인정보 제외',
  { skip: process.platform === 'win32' },
  (t) => {
    const base = temp(t),
      dir = join(base, '클로드 뉴스플랫폼'),
      remote = join(base, 'origin.git'),
      bin = join(base, 'bin')
    for (const folder of [dir, bin, join(dir, 'public')]) mkdirSync(folder)
    for (const file of ['scripts', 'shared', 'AGENTS.md', '.gitignore'])
      cpSync(file, join(dir, file), { recursive: true })
    const git = (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: 'pipe' }).trim()
    git('init', '-b', 'master')
    git('config', 'user.email', 'test@example.invalid')
    git('config', 'user.name', 'Test')
    git('init', '--bare', remote)
    git('remote', 'add', 'origin', remote)
    // 복사본에서만 테스트 프로젝트를 허용해 배포용 디렉터리와 CLI 호출을 검증한다.
    const publisher = join(dir, 'scripts/lib-publish.mjs')
    writeFileSync(
      publisher,
      readFileSync(publisher, 'utf8').replace(
        /[0-9a-f]{64}/g,
        createHash('sha256').update('offline').digest('hex'),
      ),
    )
    const now = new Date().toISOString()
    const events = Array.from({ length: 20 }, (_, i) => {
      const title = String.fromCharCode(44032 + i).repeat(14),
        url = 'https://kbs.co.kr/old/' + i
      return {
        ...summary,
        reviewVersion: 2,
        id: 'ev-' + i,
        title,
        _repUrl: url,
        articles: [{ title, url, outlet: 'KBS' }],
        firstSeen: now,
        publishedAt: now,
        outletCount: 1,
      }
    })
    saveJson(join(dir, 'public/feed.json'), { generatedAt: now, events })
    saveJson(join(dir, 'public/issues.json'), { generatedAt: now, issues: [] })
    writeFileSync(join(dir, '.env'), 'NAVER_CLIENT_ID=offline\nNAVER_CLIENT_SECRET=never-export-me\n')
    git('add', '.')
    git('commit', '-m', 'initial')
    git('push', '-u', 'origin', 'master')
    const before = git('rev-parse', 'HEAD')
    const mock = join(base, 'offline.mjs')
    writeFileSync(
      mock,
      `
 import {readFileSync,existsSync} from 'node:fs'
 globalThis.fetch=async input=>{
   const u=new URL(input)
   if(u.hostname==='registry.npmjs.org')return Response.json({name:'@openai/codex',version:'0.179.0'})
   if(u.hostname==='openapi.naver.com'){
     if(process.env.MODE==='recover')return Response.json({items:[]})
     return Response.json({items:['hani.co.kr','sedaily.com','kbs.co.kr'].map((host,i)=>({
       title:'국회 교육위원회 교원 보호 대책 논의',description:'교육위원회 회의',originallink:'https://'+host+'/news/'+process.env.MODE,
       pubDate:new Date(Date.now()-i*60000).toUTCString()
     }))})
   }
   if(u.hostname==='witchhunt-news.vercel.app'){
     if(process.env.MODE==='cli' && !existsSync(process.env.APP+'/.pipeline/deployed') || process.env.MODE==='deploy_fail')return Response.json({generatedAt:'2020-01-01T00:00:00Z',events:[],issues:[]})

     return Response.json(JSON.parse(readFileSync(process.env.APP+'/public'+u.pathname)))
   }
   return new Response('<article>'+'국회 교육위원회는 교원 보호 대책을 논의했다. 폭언 피해가 이어지자 교사들이 지원을 요청했다. 위원회는 교육청과 함께 후속 대책을 논의할 예정이다. 현장에는 교사와 학부모 대표들이 함께 참석했다. '+'</article>')
 }
 `,
    )
    writeFileSync(
      join(bin, 'codex'),
      `#!/usr/bin/env node
 const fs=require('fs')
 if(process.argv.includes('--version')){console.log('codex-cli 0.160.0');process.exit(0)}
 const rows=JSON.parse(fs.readFileSync(0,'utf8').trim().split('\\n').at(-1))
 if(process.env.MODE==='login'){console.error('401 Unauthorized never-export-me');process.exit(1)}
 if(rows.options){fs.writeFileSync('answer.json',JSON.stringify({c0:{supported:true,safe:true,direct:true}}));process.exit(0)}
 if(rows[0].fresh){fs.writeFileSync('answer.json',JSON.stringify([{from:1,first:1,kind:'life',topic:'교원 보호',question:'대책이 확정됐나요?',answer:'교육위원회에서 논의한 단계예요.'}]));process.exit(0)}
 const draft={...${JSON.stringify(summary)},headline:'국회 교육위원회, 교원 보호 대책 논의', summary:'국회 교육위원회는 교원 보호 대책을 논의했다.',background:'폭언 피해가 이어지자 교사들이 지원을 요청했다.'}
 if(!rows[0].drafts){
   const at=process.argv.indexOf('--output-schema')
   if(at<0)process.exit(2)
   const schema=JSON.parse(fs.readFileSync(process.argv[at+1],'utf8'))
   if(schema.required.length!==rows.length||schema.properties[rows[0].id].anyOf[0].properties.summary.minItems!==1)process.exit(3)
   draft.summary=[draft.summary]
 }
 const answer=rows[0].drafts?rows.flatMap(r=>r.drafts.map(d=>[d.key,{facts:true,people:true,numbers:true,context:true,readable:true,score:4,quote:r.source.text.slice(0,23),aligned:true,neutral:true,fix:[],evidence:Object.fromEntries(Object.keys(d.units).map(key=>[key,{source:'text',quote:key.startsWith('background')?draft.background:draft.summary}]))}])):rows.map(r=>[r.id,draft])
 fs.writeFileSync('answer.json',JSON.stringify(Object.fromEntries(answer)))
 `,
      { mode: 0o755 },
    )
    writeFileSync(
      join(bin, 'npx'),
      `#!/bin/sh
 if [ "$3" = project ]; then echo 'offline witchhunt-news'; exit 0; fi
 test -f public/feed.json && test -f public/issues.json && test ! -f .env && test ! -d .pipeline && test "$VERCEL_PROJECT_ID" = offline && touch "$APP/.pipeline/deployed"
 echo "vercel login" >&2
 exit 1
 `,
      { mode: 0o755 },
    )
    const start = (mode) => {
      const result = spawnSync(process.execPath, ['scripts/start.mjs'], {
        cwd: dir,
        encoding: 'utf8',
        timeout: 25000,
        env: {
          ...process.env,
          APP: dir,
          WITCHHUNT_LIMIT_MINUTES: '75',
          PATH: bin + ':' + process.env.PATH,
          MODE: mode,
          NODE_OPTIONS: '--import=' + JSON.stringify(mock),
          VERCEL_PROJECT_ID: '',
          VERCEL_ORG_ID: '',
        },
      })
      const text = git('show', 'origin/automation-status:status.json')
      assert.doesNotMatch(text, /never-export-me|\.env|https:|prompt|기사 본문/)
      const snapshot = JSON.parse(text)
      assert.equal(result.status, ['ok', 'cli'].includes(mode) ? 0 : 1, result.stdout + result.stderr)
      return snapshot
    }
    assert.match(start('login').problems.join(), /로그인/)
    assert.equal(git('rev-parse', 'HEAD'), before)
    // 실제 노트북과 같은 시작 순서다. 다른 PC에서 올린 코드가 다음 회차에 바로 쓰여야 한다.
    const maintainer=join(base,'editor')
    git('clone','--branch','master',remote,maintainer)
    const update=(...args)=>git('-C',maintainer,...args)
    const worker=join(maintainer,'scripts/pipeline.mjs')
    writeFileSync(worker,readFileSync(worker,'utf8')+"\nsaveJson(join(data,'upgrade-check.json'),{revision:report.revision})\n")
    update('add','scripts/pipeline.mjs')
    update('-c','user.email=test@example.invalid','-c','user.name=Test','commit','-m','자동 업데이트 시험')
    update('push','origin','master')
    const revision=update('rev-parse','HEAD')
    assert.notEqual(revision,before)
    const success = start('ok')
    assert.equal(success.revision,revision)
    assert.equal(readJson(join(dir,'.pipeline/work/upgrade-check.json')).revision,revision)
    assert.equal(success.coverage.checked,1)
    assert.equal(success.coverage.total,0)
    assert.ok(existsSync(join(dir,'.pipeline/work/collection.json')))
    assert.ok(existsSync(join(dir,'.pipeline/work/coverage.json')))
    assert.equal(success.live, true)
    assert.equal(success.applied, success.summaries)
    assert.equal(success.update, 'available')
    assert.equal(success.limitMinutes, 65)
    assert.equal(readJson(join(dir, '.pipeline/progress.json')).state, 'ok')
    assert.equal(readJson(join(dir, '.pipeline/status.json')).uploaded, true)
    assert.equal(success.model, 'gpt-6.1-sol')
    assert.equal(success.comparison.ties, 1)
    assert.equal(success.daily.runs, 2)
    assert.equal(success.reviewed, 2)
    const edited = readJson(join(dir, 'public/feed.json')).events.find((r) => r.editorialVersion === 4)
    assert.equal(edited.life[0].basis,edited.summary)
    assert.equal(edited.title, '국회 교육위원회, 교원 보호 대책 논의')
    assert.equal(edited.articles[0].title, '국회 교육위원회 교원 보호 대책 논의')
    assert.equal(success.codexVersion, undefined)
    assert.equal(success.nodeVersion, undefined)
    assert.equal(readJson(join(dir, '.pipeline/status.json')).nodeVersion, process.version)
    assert.equal(readJson(join(dir, '.pipeline/status.json')).codexVersion, '0.160.0')
    assert.ok(readJson(join(dir, 'public/feed.json')).events.every((e) => e.reviewVersion === 2))
    assert.ok(success.summaries >= 1)
    assert.equal(git('status', '--porcelain'), '')
    assert.equal(git('ls-tree', '--name-only', 'origin/automation-status'), 'status.json')
    // 값이 다른 운영 프로젝트로 잘못 배포하는 것도 막아야 한다.
    assert.match(start('deploy_fail').problems.join(), /프로젝트/)
    const marker = join(dir, '_deploy_failed.json')
    assert.ok(existsSync(marker))
    const recovery = start('recover')
    assert.equal(recovery.state, 'failed')
    assert.equal(recovery.recovered, true)
    assert.ok(!existsSync(marker))
    mkdirSync(join(dir, '.vercel'))
    saveJson(join(dir, '.vercel/project.json'), { orgId: 'offline', projectId: 'offline' })
    assert.equal(start('cli').live, true)
    assert.ok(existsSync(join(dir, '.pipeline/deployed')))
  },
)

test('첫 묶음 전체가 깨져도 2건씩 나눠 다시 시도한다', async (t) => {
  const calls = []
  const result = await generate(['a', 'b', 'c', 'd'].map(row), false, {
    dir: temp(t),
    askAI: async (batch) => {
      calls.push(batch.length)
      return {
        raw:
          batch.length > 2
            ? '잘린 응답'
            : JSON.stringify(Object.fromEntries(batch.map((r) => [r.id, summary]))),
      }
    },
  })
  assert.deepEqual(calls, [4, 2, 2])
  assert.equal(result.count, 4)
})
