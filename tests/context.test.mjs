import test from 'node:test'
import assert from 'node:assert/strict'
import { contextRows, candidates, applyContext, enrich } from '../scripts/lib-context.mjs'

function news() {
  return [
    '시가 버스 요금을 5% 올리자고 제안했다.',
    '시민단체가 시의 버스 요금 인상안을 반박했다.',
    '시는 공원 정비를 시작했다.',
  ].map((summary, i) => ({
    id: 'news-' + i,
    reviewVersion: 2,
    title: '지역 소식',
    category: '사회',
    importance: 6,
    summary,
    background: '지난 회의에서 주민들이 의견을 냈다.',
    summarizedAt: '2026-01-15T03:30:00Z',
    summarySourceUrl: 'https://test.example/' + i,
  }))
}
const link = { from: 1, to: 2, kind: 'reply', first: 1, second: 1 }
const topic = {
  from: 1,
  kind: 'life',
  topic: '버스 요금',
  question: '요금이 오르나요?',
  answer: '5% 인상은 아직 제안 단계예요.',
  first: 1,
}
const ok = { supported: true, safe: true, sameStory: true, direct: true }
test('반론은 직접 반박을 확인한 뒤에만 양방향으로 연결한다', () => {
  const events = news(),
    rows = contextRows(events)
  const options = candidates(rows, [
    link,
    { ...link, to: 1 },
    { ...link, to: 3 },
    { ...link, to: 5 },
    { ...link, first: 0 },
  ])
  assert.equal(options.length, 1)
  for (const field of Object.keys(ok)) {
    applyContext(rows, options, { c0: { ...ok, [field]: false } })
    assert.equal(events[0].related, undefined)
  }
  applyContext(rows, options, { c0: ok })
  assert.equal(events[0].related[0].kind, 'reply')
  assert.equal(events[1].related[0].kind, 'original')
  assert.equal(events[1].related[0].id, events[0].id)
  events[1].summarizedAt = '2026-01-15T04:00:00Z'
  applyContext(rows, [], {})
  assert.equal(events[0].related, undefined)
})
test('생활 영향은 검수된 문장과 수치만 사용하며 작업 문구와 임의 주소를 받지 않는다', () => {
  const events = news(),
    rows = contextRows(events)
  const options = candidates(rows, [
    { ...topic, source: 'https://false.example', basis: '가짜 근거' },
    topic,
    { ...topic, answer: '15% 인상이에요.' },
    { ...topic, first: 2 },
    { ...topic, answer: '제공된 기사에 있어요.' },
    { ...topic, second: 12 },
    { ...topic, answer: '오늘 발표해요.' },
  ])
  assert.equal(options.length, 2)
  applyContext(rows, options, { c0: { ...ok, safe: false } })
  assert.equal(events[0].life, undefined)
  applyContext(rows, options, { c0: ok, c1: ok })
  assert.equal(events[0].life.length, 1)
  assert.equal(events[0].life[0].basis, events[0].summary)
  assert.equal(events[0].life[0].source, undefined)
})
test('시간과 검수본이 없거나 응답이 불완전하면 본래 뉴스만 유지한다', async () => {
  const events = news(),
    report = { aiCalls: 0 }
  const stop = async () => {
    throw Error()
  }
  const fresh = new Set(['news-0'])
  assert.equal(await enrich(events, fresh, stop, report, 0), 'skipped')
  assert.equal(await enrich(events, new Set(), stop, report, Infinity), 'skipped')
  assert.equal(report.aiCalls, 0)
  assert.equal(await enrich(events, fresh, stop, report, Infinity), 'failed')
  const call = async () => ({ raw: report.aiCalls === 2 ? JSON.stringify([link, topic]) : '{}' })
  assert.equal(await enrich(events, fresh, call, report, Infinity), 'failed')
  assert.deepEqual(events, news())
  events[0].reviewVersion = 1
  assert.equal(contextRows(events).length, 2)
})
test('새 기사 한 묶음만 두 번 호출하고 검수한 생활 주제와 연관 기사만 저장한다', async () => {
  const events = news(),
    report = { aiCalls: 0, model: 'test' }
  const call = async (input, model, timeout) => {
    assert.equal(model, 'test')
    assert.ok(timeout <= 120000)
    const data = JSON.parse(input.split('\n').at(-1))
    if (Array.isArray(data))
      return { raw: JSON.stringify([link, topic, { ...topic, from: 3, answer: '공원 정비 소식이에요.' }]) }
    assert.equal(data.options.length, 2)
    return { raw: JSON.stringify({ c0: ok, c1: ok }) }
  }
  assert.equal(await enrich(events, new Set(['news-0']), call, report, Infinity), 'checked')
  assert.deepEqual(report.contextMetrics,{eligible:1,lifeProposed:1,lifeAccepted:1,relatedProposed:1,relatedAccepted:1})
  assert.equal(report.aiCalls, 2)
  assert.equal(events[0].life[0].topic, '버스 요금')
  assert.equal(events[1].related[0].kind, 'original')
  assert.equal(events[2].life, undefined)
})

test('매체 세 곳이 겹쳐도 검수된 반론은 별도로 유지하고 오래된 연결은 병합을 막지 않는다',async()=>{
 const {mergeEvents}=await import('../shared/feed.mjs')
 const pair=news().slice(0,2).map((e,i)=>({...e,id:'ev-'+i,title:e.summary,articles:['SBS','KBS','연합뉴스'].map((outlet,j)=>({outlet,url:'https://example.com/'+j,title:'지방 버스 요금 관련 보도 '+j}))}))
 const rows=contextRows(pair)
 const options=candidates(rows,[link])
 assert.equal(mergeEvents(structuredClone(pair)).length,1)
 applyContext(rows,options,{c0:ok})
 assert.equal(mergeEvents(structuredClone(pair)).length,2)
 const later=structuredClone(pair)
 later[1].summarizedAt='later'
 applyContext(contextRows(later),[],{})
 assert.equal(later[0].related,undefined)
})
