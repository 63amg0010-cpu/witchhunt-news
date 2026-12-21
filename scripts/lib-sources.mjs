// 편집국이 고른 기사와 공식 발표는 검색의 출발점이다. 보도 매체 수에 더하지 않는다.
import { decodeEntities } from './lib-quality.mjs'
import { fetchRetry } from './lib-fetch.mjs'
import { orderedMap } from './lib-budget.mjs'
import { topicWords, matchesTopic, articleKey, impact } from './lib-coverage.mjs'

const pages = {
  연합뉴스: 'https://www.yna.co.kr/',
  SBS: 'https://news.sbs.co.kr/news/newsMain.do',
  정부: 'https://www.korea.kr/briefing/pressReleaseList.do',
  국회: 'https://www.assembly.go.kr/portal/bbs/B0000051/list.do?menuNo=600101',
  한국은행: 'https://www.bok.or.kr/portal/bbs/B0000552/news.rss?menuNo=200690',
  BBC: 'https://feeds.bbci.co.uk/news/world/rss.xml',
  CNBC: 'https://www.cnbc.com/id/100003114/device/rss/rss.html',
}
const hour = 3600000
const clean = (text) =>
  decodeEntities(text.replace(/<!\[CDATA\[|\]\]>/g, '').replace(/<[^>]*>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim()
export function parseRss(xml, outlet) {
  const items = []
  for (const block of xml.split(/<item[\s>]/i).slice(1)) {
    const seg = block.split(/<\/item>/i)[0]
    const pick = (tag) =>
      clean(seg.match(new RegExp('<' + tag + '(?:\\s[^>]*)?>([\\s\\S]*?)</' + tag + '>', 'i'))?.[1] || '')
    const title = pick('title')
    const url = pick('link') || decodeEntities(seg.match(/<link[^>]*href=["']([^"']+)/i)?.[1] || '')
    if (title && /^https?:\/\//i.test(url))
      items.push({
        title,
        url,
        outlet,
        pubDate: pick('pubDate') || pick('dc:date'),
        summary: pick('description'),
      })
  }
  return items
}

export function pageRows(source, html) {
  const rows = []
  function add(title, url, pubDate) {
    title = clean(title || '')
    if (title.length >= 6 && title.length <= 240) rows.push({ title, url, outlet: source, pubDate })
  }
  if (source === '헤드라인') {
    for (const part of html.split(/<p[^>]*>\s*■\s*/i).slice(1)) {
      const url = part.match(/href=["'](https:\/\/www\.yna\.co\.kr\/view\/AKR\d+)/)?.[1]
      if (url) add(part.split(/<br|<\/p>/i)[0], url)
    }
    return rows.slice(0, 10)
  }
  if (['BBC', 'CNBC', '한국은행'].includes(source))
    return parseRss(html, source).map(({ title, url, outlet, pubDate }) => ({ title, url, outlet, pubDate }))
  for (const anchor of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
    const [tag, attrs, body] = anchor
    let id
    if (
      source === '연합뉴스' &&
      /data-stat-code="topnews0[12]"/.test(attrs) &&
      (id = attrs.match(/\/view\/(AKR\d+)/)?.[1])
    )
      add(body, 'https://www.yna.co.kr/view/' + id)
    if (
      source === 'SBS' &&
      /plink=TOP(?:HEAD|LINE|NEWS)\b/.test(attrs) &&
      (id = attrs.match(/news_id=(N\d+)/)?.[1])
    )
      add(
        body.match(/<strong[^>]*>([\s\S]*?)<\/strong>/)?.[1],
        'https://news.sbs.co.kr/news/endPage.do?news_id=' + id,
      )
    if (source === '정부' && (id = attrs.match(/pressReleaseView\.do\?newsId=(\d+)/)?.[1])) {
      const day = body.match(/class="source"[^>]*>\s*<span>(\d{4}\.\d\d\.\d\d)/)?.[1]
      if (day)
        add(
          body.match(/<strong[^>]*>([\s\S]*?)<\/strong>/)?.[1],
          'https://www.korea.kr/briefing/pressReleaseView.do?newsId=' + id,
          day.replaceAll('.', '-') + 'T00:00:00+09:00',
        )
    }
    if (source === '국회' && (id = attrs.match(/B0000051\/view\.do\?nttId=(\d+)/)?.[1])) {
      const when = html
        .slice(anchor.index + tag.length, anchor.index + tag.length + 260)
        .match(/\d{4}-\d\d-\d\d \d\d:\d\d/)?.[0]
      if (when)
        add(
          body,
          'https://www.assembly.go.kr/portal/bbs/B0000051/view.do?nttId=' + id + '&menuNo=600101',
          when.replace(' ', 'T') + ':00+09:00',
        )
    }
  }
  return rows
}

const translation = {
  china: '중국',
  chinese: '중국',
  russia: '러시아',
  ukraine: '우크라이나',
  iran: '이란',
  israel: '이스라엘',
  japan: '일본',
  europe: '유럽',
  taiwan: '대만',
  trump: '트럼프',
  putin: '푸틴',
  gaza: '가자지구',
  missile: '미사일',
  fed: '연준',
  inflation: '물가',
  rates: '금리',
  tariff: '관세',
  tariffs: '관세',
  oil: '유가',
  dollar: '달러',
  gold: '금값',
  nasdaq: '나스닥',
  bitcoin: '비트코인',
  ethereum: '이더리움',
  polymarket: '폴리마켓',
  kalshi: '칼시',
  nvidia: '엔비디아',
  chip: '반도체',
  chips: '반도체',
  exports: '수출',
  apple: '애플',
  tesla: '테슬라',
  ai: 'AI',
  openai: '오픈AI',
  microsoft: '마이크로소프트',
  google: '구글',
  amazon: '아마존',
  spacex: '스페이스X',
}
export function foreignKeywords(title) {
  const words = (title.toLowerCase().match(/[a-z]+/g) || []).map((t) => translation[t]).filter(Boolean)
  if (/north korea/i.test(title)) words.push('북한')
  return [...new Set(words)].slice(0, 3)
}
async function readPage(url) {
  return fetchRetry(
    url,
    { headers: { 'User-Agent': 'Mozilla/5.0' } },
    { retries: 2, timeoutMs: 6500, read: async (r) => (await r.text()).slice(0, 2000000) },
  )
}
export async function signals(pool, read = readPage, now = Date.now()) {
  const recent = (row, hrs) => {
    const age = now - Date.parse(row.pubDate)
    return age >= 0 && age <= hrs * hour
  }
  const briefs = pool
    .filter(
      (a) =>
        a.outlet === '연합뉴스' &&
        /이 시각 헤드라인/.test(a.title) &&
        recent(a, 12) &&
        /^https:\/\/www\.yna\.co\.kr\/view\/AKR\d+(?:\?|$)/.test(a.url),
    )
    .sort((a, b) => Date.parse(b.pubDate) - Date.parse(a.pubDate))
  const requests = [
    ...Object.entries(pages),
    ...[...new Set(briefs.map((a) => articleKey(a.url)))].slice(0, 2).map((url) => ['헤드라인', url]),
  ]
  const rows = await orderedMap(requests, 5, async ([source, url]) => {
    try {
      const found = pageRows(source, await read(url))
      if (!found.length) console.warn('목록 비어 있음', source)
      return found
    } catch (err) {
      console.warn('보강 목록 조회 실패', source, err.message)
      return []
    }
  })
  const all = [...new Map(rows.flat().map((a) => [a.url, a])).values()]
  const parsed = new Set(requests.filter((_, i) => rows[i].length).map(([name]) => name))
  const headlines = all.filter((a) => ['연합뉴스', 'SBS', '헤드라인'].includes(a.outlet))
  const official = all.filter((a) => ['정부', '국회', '한국은행'].includes(a.outlet) && recent(a, 36))
  const foreign = all
    .filter((a) => ['BBC', 'CNBC'].includes(a.outlet) && recent(a, 24))
    .map((a) => ({ ...a, keywords: foreignKeywords(a.title) }))
    .filter((a) => a.keywords.length >= 2)
  const breaking = [...new Map(pool.map((a) => [a.url, a])).values()]
    .filter((a) => recent(a, 6) && /\[(속보|단독)\]/.test(a.title))
    .sort((a, b) => impact(b.title) - impact(a.title) || Date.parse(b.pubDate) - Date.parse(a.pubDate))
  return {
    headlines,
    official,
    foreign,
    breaking: breaking.slice(0, 30),
    stats: {
      headlineSources: new Set(headlines.map((h) => (h.outlet === '헤드라인' ? '연합뉴스' : h.outlet))).size,
      officialSources: ['정부', '국회', '한국은행'].filter((s) => parsed.has(s)).length,
      foreignSources: ['BBC', 'CNBC'].filter((s) => parsed.has(s)).length,
      officialItems: official.length,
      foreignTopics: foreign.length,
    },
  }
}

// 한 출처가 추가 검색 요청을 독점하지 못하게 한다. 공식 발표와 외신은 검색어로만 사용한다.
export function searchPlan(signals, pool, now = Date.now()) {
  const queries = new Set(),
    plan = []
  for (const [kind, limit] of [
    ['headlines', 18],
    ['breaking', 5],
    ['official', 6],
    ['foreign', 4],
  ]) {
    const groups = new Map()
    for (const row of signals[kind]) {
      const group = groups.get(row.outlet) || []
      group.push(row)
      groups.set(row.outlet, group)
    }
    let n = 0
    for (let i = 0; i < signals[kind].length && n < limit; i++) {
      for (const group of groups.values()) {
        const row = group[i]
        if (!row || n >= limit) continue
        const keys = row.keywords || topicWords(row.title).slice(0, 3)
        if (keys.length < 2) continue
        const query = keys.join(' ')
        if (queries.has(query)) continue
        const found = new Set()
        for (const a of pool) {
          if (
            a.lean === 'unknown' ||
            !a.outlet ||
            !(now >= Date.parse(a.pubDate) && now - Date.parse(a.pubDate) <= 36 * hour)
          )
            continue
          if (matchesTopic(row, a.title, kind === 'headlines')) found.add(a.outlet)
          if (found.size >= 2) break
        }
        if (found.size >= 2) continue
        queries.add(query)
        plan.push({ kind, query, row })
        n++
      }
    }
  }
  return plan
}
