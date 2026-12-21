import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { isPrediction, linkedEvent, mergeEvents, prepareEvent, sourceKey, verifyViews } from '../shared/feed.mjs'
import { outlets } from '../shared/outlets.mjs'

function article(outlet, n, title = '국회 교육위원회에서 교원 보호 대책을 논의') {
  return { id: 'old-' + n, outlet, title, lean: outlets.get(outlet), url: 'https://example.com/news/' + n,
    publishedAt: new Date(1700000000000 + 1000 * n).toISOString() }
}
const event = (articles, title = articles[0].title) => ({
  id: 'p1-c0', title, articles, _repUrl: articles[0].url, category: '정치', outletCount: articles.length
})

test('번호가 재사용돼도 원문이 다르면 해설과 연결하지 않는다', () => {
  const a = prepareEvent(event([article('한겨레', 1)]))
  const b = prepareEvent(event([article('경향신문', 2)]))
  assert.notEqual(a.id, b.id)
  const old = { eventId: b.id, imageSourceUrl: a._repUrl + '?utm_source=x' }
  assert.equal(linkedEvent(old, [b]), undefined)
  assert.equal(linkedEvent(old, [b,a]), a)
  assert.equal(linkedEvent({eventId:b.id}, [b]), undefined)
  assert.equal(sourceKey('javascript:void(0)'), '')
})
test('같은 번호에 다른 매체나 같은 매체의 다른 원문이 오면 논조를 제거한다', () => {
  const left = article('한겨레', 1), right = article('서울경제', 2)
  const view = a => ({ lean:a.lean, outlet:a.outlet, articleId:a.id, text:'본문' })
  const e = event([left, right])
  e.views = { left:view(left), right:view(right) }
  prepareEvent(e)
  assert.equal(e.views.left.articleId, e.articles[0].id)
  const bad = structuredClone(e)
  bad.articles[0].url += '/other'
  verifyViews(bad)
  assert.equal(bad.views, undefined)
  e.articles[0].outlet = '경향신문'
  verifyViews(e)
  assert.equal(e.views, undefined)
})
test('후속 기사는 시간순 기록에 보존하고 한 매체를 중복 집계하지 않는다', () => {
  const a = prepareEvent(event([article('한겨레', 1),article('서울경제', 2)]))
  const id = a.id
  const b = event([article('한겨레', 3),article('서울경제', 2),article('SBS', 4)])
  const merged = mergeEvents([b,a])
  assert.equal(merged.length, 1)
  assert.equal(merged[0].id, id)
  assert.equal(merged[0].articles.length, 3)
  assert.equal(merged[0].history.length, 1)
  assert.equal(merged[0].history[0].url, article('한겨레',1).url)
  assert.deepEqual(mergeEvents(structuredClone(merged)), merged)
})
test('예측시장과 관광지 소식을 구분하고 분류표를 공유한다', () => {
  assert(!isPrediction('봉화 산타마을 테마파크 개장'))
  assert(isPrediction('Kalshi의 새 예측 계약'))
  assert(isPrediction('폴리마켓 거래'))
  for (const outlet of ['이투데이','디지털데일리','아주경제','뉴스핌']) assert.equal(outlets.get(outlet), 'center')
})
test('무관한 사건은 기사 하나가 중복되어도 묶지 않는다', () => {
  const a = event([article('한겨레', 1,'일본은행 금리 인상과 엔화 환율 변화'),article('SBS', 3)])
  const b = event([article('경향신문', 2,'미국 소비자 심리 지표가 열 달 만에 최고'),article('SBS', 3)])
  assert.equal(mergeEvents([a,b]).length, 2)
})
test('같은 발표의 제목 표기 차이와 중복을 처리한다', () => {
  const a = event([article('한겨레',1,'靑 "한미 정상 골프라운딩 준비하고 있지 않아"'),article('SBS',2,'청와대 한미 정상 골프 회동 계획된 일정 없어')])
  const b = event([article('경향신문',3,'청와대 “한미정상 골프 회동, 계획된 일정 없어”'),article('뉴스1',4,'한미 정상 골프 회동 계획된 일정 없어')])
  assert.equal(mergeEvents([a,b]).length,1)
})

test('격리된 파일에서 수집 → 비교 → 해설까지 원문 주소가 유지된다', t => {
  const root = mkdtempSync(join(tmpdir(), 'witchhunt-test-'))
  t.after(() => rmSync(root, { recursive:true, force:true }))
  for (const dir of ['scripts','shared']) cpSync(dir, join(root, dir), {recursive:true})
  mkdirSync(join(root, 'public'))
  const write = (file, data) => writeFileSync(join(root, file), JSON.stringify(data))
  const read = file => JSON.parse(readFileSync(join(root, file), 'utf8'))
  writeFileSync(join(root,'.env'), 'NAVER_CLIENT_ID=test\nNAVER_CLIENT_SECRET=test\n')
  // 모든 네트워크 응답을 이 테스트 전용 자료로 대체한다.
  writeFileSync(join(root,'offline.mjs'), `
    globalThis.fetch = async input => {
      const u = new URL(input)
      if (u.hostname === 'openapi.naver.com') {
        const domains = ['hani.co.kr','sedaily.com','kbs.co.kr','hani.co.kr']
        const items = domains.map((host,i) => ({
          title:'국회 교육위원회 교원 보호 대책 논의', description:'교원 보호 대책을 논의했다.',
          originallink:'https://' + host + '/news/' + i, pubDate:new Date(Date.now()-(i+1)*60000).toUTCString()
        }))
        return Response.json({items})
      }
      return new Response('<html><article>'+u.hostname+(u.hostname==='hani.co.kr'?' 교원 보호에 대한 현장의 요구와 피해 신고 절차가 논의됐다. 교사들은 상담 지원 창구 확대가 시급하다고 강조했다. ':' 학교 예산과 지자체 지원 계획에 초점을 맞췄다. 교육 예산의 편성 절차도 쟁점으로 다뤄졌다. ')+' 국회 교육위원회가 교원 보호를 위한 대책을 논의했다. 학교 현장에서 교사들이 보호 제도를 마련해 달라고 요청했다. 교육청은 피해 신고 창구를 마련했다. 학생과 학부모도 회의에 참여했다. 위원회는 추가 의견을 들을 예정이다. 후속 대책은 다음 회의에서 다시 논의한다. '+'</article></html>')
    }
  `)
  const run = name => execFileSync(process.execPath, ['--import','./offline.mjs','scripts/'+name+'.mjs'],{cwd:root})
  run('build-feed')
  const [e] = read('public/feed.json').events
  assert.match(e.id, /^ev-/)
  assert.equal(e.articles.length,3)
  assert.equal(e.history.length,1)
  run('dump-articles')
  write('_summaries.json',{[e.id]:{summary:'교원 보호를 논의했다.',background:'교육위원회가 열렸다.',importance:8,viewLeft:'보호 대책을 강조했다.',viewRight:'실행 계획을 소개했다.'}})
  run('apply-summaries')
  const after=read('public/feed.json').events[0]
  assert.equal(after.views.left.sourceUrl, 'https://hani.co.kr/news/0')
  run('build-issues')
  const [row] = read('_issue_in.json')
  write('_issue_out.json',[{eventId:row.eventId,title:'교원 보호 논의',oneLine:'논의했어요.',whatHappened:'회의를 열었어요.',meaning:'논의 중이에요.',intents:[{label:'보호',text:'교원을 보호해요.'}],impact:'아직 미정이에요.',watch:'결과를 기다려요.'}])
  run('apply-issues')
  const [issue] = read('public/issues.json').issues
  assert.equal(issue.sourceUrl,e._repUrl)
  assert.equal(linkedEvent(issue,[after]),after)
  run('build-feed')
  const next=read('public/feed.json').events[0]
  assert.equal(next.id,e.id)
  assert.equal(next.views.left.sourceUrl,after.views.left.sourceUrl)
})

test('같은 쟁점의 후속 표결이나 집계가 달라졌으면 별도 사건으로 남긴다', () => {
  for (const [one, two] of [['가결','부결'],['12억원','13억원']]) {
    const a = event([article('한겨레', 51, '국회 교육위원회 교원 보호 추가 예산안 '+one)])
    const b = event([article('서울경제', 52, '국회 교육위원회 교원 보호 추가 예산안 '+two)])
    assert.equal(mergeEvents([a,b]).length,2)
  }
})
