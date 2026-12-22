// 뉴스 수집기와 브라우저가 같은 기준으로 원문을 대조한다.
import { affinity } from './identity.mjs'
import { unrelated } from './story.mjs'
import { differentOutcome, similarTitle } from './topics.mjs'
import { outlets } from './outlets.mjs'

export function isPrediction(title, summary = '') {
  return /예측\s*시장|(?:전쟁|사망|테러)[·ㆍ\s]*(?:테러|전쟁|사망)?[·ㆍ\s]*(?:전쟁|사망|테러)?\s*베팅\s*금지|폴리마켓|polymarket|kalshi|칼시|칼씨|프[레리]딕션\s*마켓/i.test(title + ' ' + summary)
}

// 검색 순번은 회차마다 바뀐다. 원문 주소로 식별하고 병합 시 기존 사건 번호를 보존한다.
export function sourceKey(raw) {
  try {
    const url = new URL(typeof raw === 'string' ? raw.replace(/&amp;(?=[\w.-]+=)/gi, '&') : raw)
    if (!['https:', 'http:'].includes(url.protocol)) return ''
    url.hash = ''
    for (const k of [...url.searchParams.keys()]) {
      if (/^(utm_.*|fbclid|gclid)$/i.test(k) || (k === 'ref' && url.searchParams.get(k) === 'naver')) url.searchParams.delete(k)
    }
    return url.href
  } catch { return '' }
}

function sourceId(prefix, url) {
  // 두 32비트 값을 사용해 긴 주소를 짧은 표시용 키로 만든다. 원문 대조는 주소 전체로 한다.
  let a = 2166136261, b = 5381
  for (const ch of url) {
    a = Math.imul(a ^ ch.charCodeAt(0), 16777619)
    b = Math.imul(b, 33) ^ ch.charCodeAt(0)
  }
  return prefix + (a >>> 0).toString(36) + '-' + (b >>> 0).toString(36)
}

// 수동 표지를 사용했던 구형 해설은 작성 시점의 저장본에서 원문을 복구했다.
// 번호가 재사용되므로 생성 시각과 함께 일치할 때만 사용한다.
const restoredSources = new Map([
  ['2026-12-18T21:11:48.636Z|p5-c0-b', 'https://news.kbs.co.kr/news/pc/view/view.do?ncd=8742630&ref=A'],
  ['2026-12-18T03:12:28.186Z|i7-c0', 'https://news.kbs.co.kr/news/pc/view/view.do?ncd=8742612&ref=A'],
])

export function issueSource(issue) {
  return sourceKey(issue.sourceUrl || issue.imageSourceUrl || restoredSources.get(issue.createdAt + '|' + issue.eventId))
}

export function linkedEvent(issue, events) {
  const key = issueSource(issue)
  if (!key) return undefined
  const matches = events.filter(e => key === sourceKey(e._repUrl) || key === sourceKey(e.imageSourceUrl)
    || [...e.articles, ...(e.history || [])].some(a => sourceKey(a.url) === key))
  return matches.find(e => e.id === issue.eventId) || (matches.length === 1 ? matches[0] : undefined)
}

export function verifyViews(event) {
  if (!event.views) return
  for (const [side, lean] of [['left', 'prog'], ['right', 'cons']]) {
    const v = event.views[side]
    const article = [...event.articles, ...(event.history || [])].find(a => a.lean === lean && v?.lean === lean && a.outlet === v.outlet
      && (v.sourceUrl ? sourceKey(v.sourceUrl) && sourceKey(v.sourceUrl) === sourceKey(a.url) : a.id === v.articleId))
    if (!article || !v.text?.trim()) {
      delete event.views
      return
    }
    v.articleId = article.id
    v.sourceUrl = article.url
  }
}

export function prepareEvent(event) {
  // 옛 자료는 번호를 다시 매기기 전에 매체와 기존 번호를 모두 확인한다.
  verifyViews(event)
  const byOutlet = new Map()
  const archive = new Map()
  const articles = [...event.articles, ...(event.history || [])]
  let excluded = false
  for (const article of articles) {
    if (unrelated(event.title, article.title)) {
      excluded = true
      continue
    }
    const key = sourceKey(article.url)
    const lean = outlets.get(article.outlet)
    if (!key || !lean || !article.title || archive.has(key)) continue
    const a = { ...article, lean, id: sourceId('a-', key),
      title: article.title.replace(/(?:&(?:amp;)?)?hellip;/gi, '…'),
      url: article.url.replace(/&amp;(?=[\w.-]+=)/gi, '&') }
    archive.set(key, a)
    const prev = byOutlet.get(a.outlet)
    if (!prev || (Date.parse(a.publishedAt) || 0) > (Date.parse(prev.publishedAt) || 0)) byOutlet.set(a.outlet, a)
  }
  event.articles = [...byOutlet.values()]
  const earlier = [...archive.values()].filter(a => a !== byOutlet.get(a.outlet))
    .sort((a, b) => (Date.parse(a.publishedAt) || 0) - (Date.parse(b.publishedAt) || 0))
  if (earlier.length) {
    event.history = (earlier.length > 80 ? [earlier[0], ...earlier.slice(-79)] : earlier).map(({id, title, outlet, url, lean, publishedAt}) => ({id, title, outlet, url, lean, publishedAt}))
  } else delete event.history
  if (!event.id?.startsWith('ev-')) {
    const source = sourceKey(event._repUrl) || sourceKey(event.imageSourceUrl) || sourceKey(event.articles[0]?.url)
    event.id = sourceId('ev-', source || event.title)
  }
  if (event.category === '예측시장' && !isPrediction(event.title, event.summary)) event.category = '사회'
  event.outletCount = excluded ? event.articles.length : Math.max(event.articles.length, event.outletCount || 0)
  verifyViews(event)
  if (event.life) {
    const sources = new Set([...event.articles, ...(event.history || [])].map(a => sourceKey(a.url)))
    event.life = event.life.filter(item => !item.sourceUrl || sources.has(sourceKey(item.sourceUrl)))
    if (!event.life.length) delete event.life
  }
  return event
}

// 표기와 띄어쓰기가 달라도 일치하는지 확인한다. 한 매체의 겹치는 단어 두 개만으로 합치지 않는다.
function compact(title) {
  return title.toLowerCase().replace(/\[(?:속보|단독|종합)\]/g, '')
    .replace(/靑/g, '청와대').replace(/한미\s*정상/g, '한미정상').replace(/골프\s*라운딩/g, '골프회동')
    .replace(/ecb/g, '유럽중앙은행').replace(/세\s*번째/g, '3번째')
    .replace(/[^가-힣a-z0-9]/g, '')
}
function signature(e) {
  const titles = [e.title, ...e.articles.map(a => a.title)].map(compact)
  const texts = new Set(titles.filter(t => t.length >= 12))
  const urls = new Set([e._repUrl, ...e.articles.map(a => a.url)].map(sourceKey).filter(Boolean))
  const pieces = new Set()
  for (const title of texts) {
    for (let i = 0; i <= title.length - 4; i++) pieces.add(title.slice(i, i+4))
  }
  return { urls, texts, pieces, raw: e.title, primary: titles[0], date: Date.parse(e.publishedAt) }
}
function overlap(a, b) {
  let shared = 0
  for (const item of a) if (b.has(item)) shared++
  return shared
}
// 같은 날 같은 발언을 서로 다른 분야의 제목으로 실은 경우에도 원문은 모두 보존한다.
export function sameStatement(a,b) {
  if(!a||!b||unrelated(a,b)||differentOutcome(a,b))return false
  const words=s=>new Set(s.replace(/^\[[^\]]*\]/,'').replace(/조인트팩트시트|공동\s*설명자료/gi,'JFS')
    .match(/[가-힣A-Za-z]{2,}/g)?.filter(t=>!/^(?:종합|속보|단독|관련|대한|공식|대통령|정부|국회|위원장|오늘|장관|기자|위한|핵심|최대|지원|발표|의원|결정|논란|이후)$/.test(t))||[])
  const x=[...words(a)],y=words(b)
  const common=x.filter(w=>y.has(w))
  // 같은 이름과 구체적 쟁점을 공유하는 인용 기사로 제한한다.
  return /["“”]/.test(a)&&/["“”]/.test(b)&&x[0]?.length>=3&&x[0]===[...y][0]&&
    common.length>=4&&common.some(w=>w!==x[0]&&w.length>=4)&&
    !/(?:반박|반대|철회|취소|재판|표결|선고)/.test(a+b)&&
    (a.match(/\d+/g)||[]).join()===(b.match(/\d+/g)||[]).join()
}
function sameEvent(a, b) {
  if (unrelated(a.raw, b.raw)) return false
  const sharedUrls = overlap(a.urls, b.urls)
  if (sharedUrls >= 3 || (sharedUrls >= 2 && !differentOutcome(a.raw,b.raw) && affinity(a.raw,b.raw)>0)) return true
  if (Math.abs(a.date - b.date) > 36 * 3600000) return false
  if (differentOutcome(a.raw, b.raw)) return false
  if (Math.abs(a.date - b.date) <= 4*3600000 && sameStatement(a.raw,b.raw)) return true
  if (a.primary.length >= 12 && a.primary === b.primary) return true
  if (overlap(a.texts, b.texts) >= 2) return true
  const n = Math.min(a.pieces.size, b.pieces.size)
  if (a.primary.slice(0, 3) === b.primary.slice(0, 3) && n >= 4 && similarTitle(a.raw,b.raw)) return true
  if (n < 8) return false
  const shared = overlap(a.pieces, b.pieces)
  const sharedMain = Array.from({length: a.primary.length - 3}, (_, i) => a.primary.slice(i,i+4)).filter(t => b.primary.includes(t)).length
  if (sharedMain < 3) return false
  return shared >= Math.max(8, n * 0.35) ||
    (shared >= 10 && shared >= n * 0.16 && a.primary.slice(0, 8) === b.primary.slice(0, 8))
}

// 관련 기사나 반론으로 따로 검수된 사건은 일부 매체가 겹쳐도 합치지 않는다.
function connected(a, b) {
  return a.related?.some(link => link.id === b.id && link.at && link.at === b.summarizedAt &&
    link.source && link.source === b.summarySourceUrl && link.source !== a.summarySourceUrl)
}

// 검수된 한 편을 통째로 선택한다. 문장을 다른 원문에 옮겨 붙이지 않는다.
function copyRank(e) {
  if (!e.background || !e.summary) return 0
  if (e.reviewVersion !== 2 || !sourceKey(e.summarySourceUrl)) return 1
  const body = e.summary + ' ' + e.background
  const change = /기존|현재는|종전|이전에는/.test(body) && /시행되면|바뀌|달라|앞으로|확대/.test(body)
  const stage = /예정|계획|시행|승인|서명|확정|의결|마감/.test(e.summary)
  const scope = /대상|적용|예외|제외|한도|조건|전국/.test(e.summary)
  const precise = /\d+\.\d+%/.test(e.summary)
  return 10 + (e.editorialVersion === 4 ? 4 : 0) + 2 * Number(change) + Number(stage) + Number(scope) + Number(precise)
}
function carryContext(target, other) {
  if (target.reviewVersion !== 2 || other.reviewVersion !== 2) return
  if (!target.views && other.views) target.views = other.views
  for (const item of other.life || []) {
    const url = sourceKey(item.sourceUrl || other.summarySourceUrl)
    const life = target.life || []
    if (!url || !item.basis || !item.topic || !item.question || !item.answer || life.length >= 2 ||
        life.some(x => x.topic === item.topic || x.question === item.question || x.answer === item.answer)) continue
    target.life = [...life, { ...item, sourceUrl: url }]
  }
}

export function mergeEvents(events) {
  const groups = []
  // 검수·출처와 설명의 완성도를 먼저 보고 동점일 때 기존 사건 번호를 우선한다.
  const rank = e => 4 * copyRank(e) + (e.id?.startsWith('ev-') ? 2 : 0) + (e.views ? 1 : 0)
  for (const event of [...events].sort((a,b) => rank(b)-rank(a) || b.outletCount-a.outletCount)) {
    const ev = prepareEvent(event)
    if (!ev.articles.length) continue
    const sig = signature(ev)
    const match = groups.find(g => g.event.id === ev.id ||
      (!connected(g.event, ev) && !connected(ev, g.event) && sameEvent(g.sig, sig)))
    if (!match) {
      groups.push({ event: ev, sig })
      continue
    }
    const target = match.event
    target.articles.push(...ev.articles)
    target.history = [...(target.history || []), ...(ev.history || [])]
    target.outletCount = Math.max(target.outletCount, ev.outletCount)
    carryContext(target, ev)
    if (ev.importance) target.importance = Math.max(target.importance || 0, ev.importance)
    for (const field of ['firstSeen', 'publishedAt']) {
      if (ev[field] && (!target[field] || ev[field] < target[field])) target[field] = ev[field]
    }
    prepareEvent(target)
    for (const url of sig.urls) match.sig.urls.add(url)
  }
  return groups.map(g => g.event)
}
