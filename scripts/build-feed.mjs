import {memory} from './lib-memory.mjs'
import { decodeEntities } from './lib-quality.mjs'
import {clues,affinity} from '../shared/identity.mjs'
import {cluster,checkGroups,detachConflicts} from './lib-groups.mjs'
import {callCodex} from './lib-ai.mjs'
import {original} from './lib-editor.mjs'
import { addClosings, staleQuote, closingFor } from './lib-closing.mjs'
import { parseRss, signals, searchPlan } from './lib-sources.mjs'
import { selectCandidates, articleKey, matchesTopic } from './lib-coverage.mjs'
import { differentOutcome } from '../shared/topics.mjs'
import {orderedMap} from './lib-budget.mjs'
// =====================================================================
// 뉴스 피드 빌더 (자동 실행용)
// 네이버에서 뉴스 수집 → 같은 사건 묶기 → 대표 사진/설명 → public/feed.json 저장.
// 요약(summary)은 일단 출판사 설명문으로 채워두고, AI 요약은 다음 단계(에이전트)가 덮어쓴다.
//   실행:  node scripts/build-feed.mjs
// =====================================================================
import { readFileSync, mkdirSync } from 'node:fs'
import { data as ROOT, repo, saveJson } from './lib-files.mjs'
import { join } from 'node:path'
import { unrelated, followups, prospective } from '../shared/story.mjs'
import { mergeEvents, prepareEvent, isPrediction } from '../shared/feed.mjs'
import { outlets, outletFromUrl } from '../shared/outlets.mjs'
import { fetchRetry } from './lib-fetch.mjs'
import { classifyCategory } from './lib-category.mjs'
import { sortForDisplay } from './lib-order.mjs'

const NOW = new Date().toISOString()
// 한 사건이 피드에 머무는 최대 기간(처음 등장 시점·기사 발행 시점 기준).
// ⚠️ 기본 분야는 길게 두면 같은 사건이 계속 자리를 차지하므로 1.5일로 짧게 유지한다.
// 뉴스 빈도가 낮은 니치 분야는 1.5일이면 탭이 통째로 빌 수 있어 더 오래 유지한다.
import { inWindow, categoryCounts } from './lib-supply.mjs'

// --- .env에서 네이버 키 읽기 ---
function loadEnv() {
  try {
    const raw = readFileSync(join(repo, '.env'), 'utf8')
    const env = {}
    for (const line of raw.split('\n')) {
      const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/)
      if (m) env[m[1]] = m[2].trim()
    }
    return env
  } catch {
    return {}
  }
}
const env = loadEnv()
const NAVER_ID = env.NAVER_CLIENT_ID
const NAVER_SECRET = env.NAVER_CLIENT_SECRET

// --- 관심 키워드 ---
const TOPICS = [
  { id: 'life1', query: '세금 감면', category: '경제' },
  { id: 'life2', query: '복지 지원금', category: '사회' },
  { id: 'life3', query: '대입', category: '사회' },
  { id: 'life4', query: '재난 경보', category: '사회' },
  { id: 'life5', query: '대출 규제', category: '경제' },
  { id: 'fund', query: 'ETF', category: '주식' },
  { id: 'flash', query: '속보', category: '사회' },
  { id: 'exclusive', query: '단독', category: '사회' },
  // 정치
  { id: 'p1', query: '대통령실', category: '정치' },
  { id: 'p2', query: '국회', category: '정치' },
  { id: 'p3', query: '여야 협상', category: '정치' },
  { id: 'p4', query: '외교 안보', category: '정치' },
  { id: 'p5', query: '특검', category: '정치' },
  { id: 'p6', query: '선거', category: '정치' },
  { id: 'p7', query: '검찰개혁', category: '정치' },
  { id: 'p8', query: '국회 원구성', category: '정치' },
  // 경제
  { id: 'e1', query: '기준금리', category: '경제' },
  { id: 'e2', query: '부동산', category: '경제' },
  { id: 'e3', query: '물가', category: '경제' },
  { id: 'e4', query: '환율 증시', category: '경제' },
  { id: 'e5', query: '수출', category: '경제' },
  { id: 'e6', query: '고용 일자리', category: '경제' },
  { id: 'e7', query: '부도', category: '경제' }, // 기업 부도·워크아웃·회생 등 위기 뉴스 포착(키워드 사각지대 보완)
  { id: 'e8', query: '세금 예산', category: '경제' },
  { id: 'e9', query: '한국은행 기준금리', category: '경제' },
  // 사회
  { id: 's1', query: '의대 정원', category: '사회' },
  { id: 's2', query: '검찰 수사', category: '사회' },
  { id: 's3', query: '노동 파업', category: '사회' },
  { id: 's4', query: '교육 정책', category: '사회' },
  { id: 's5', query: '재난 사고', category: '사회' },
  { id: 's6', query: '복지', category: '사회' },
  { id: 's7', query: '전세 사기', category: '사회' },
  { id: 's8', query: '폭염 날씨', category: '사회' },
  // 국제
  { id: 'i1', query: '북한', category: '국제' },
  { id: 'i2', query: '트럼프 미국', category: '국제' },
  { id: 'i3', query: '중국', category: '국제' },
  { id: 'i4', query: '일본', category: '국제' },
  { id: 'i5', query: '중동 정세', category: '국제' },
  { id: 'i6', query: '우크라이나', category: '국제' },
  { id: 'i7', query: '이란', category: '국제' }, // 미국-이란 전쟁 등 이란발 큰 이슈 포착
  { id: 'i8', query: '이스라엘', category: '국제' },
  // 주식
  { id: 'st1', query: '코스피 코스닥', category: '주식' },
  { id: 'st2', query: '증시 종목', category: '주식' },
  { id: 'st3', query: '나스닥 다우', category: '주식' },
  { id: 'st4', query: 'IPO 공모주', category: '주식' },
  // 크립토
  { id: 'cr1', query: '비트코인', category: '크립토' },
  { id: 'cr2', query: '가상자산 코인', category: '크립토' },
  { id: 'cr3', query: '이더리움', category: '크립토' },
  { id: 'cr4', query: '스테이블코인', category: '크립토' },
  // 예측시장
  { id: 'pm1', query: '폴리마켓', category: '예측시장' },
  { id: 'pm2', query: '예측시장 칼시', category: '예측시장' },
  { id: 'pm3', query: 'Kalshi 예측', category: '예측시장' },
  { id: 'pm4', query: 'Polymarket', category: '예측시장' },
  { id: 'pm5', query: 'Kalshi', category: '예측시장' },
  { id: 'pm6', query: '예측시장', category: '예측시장' },
]

// --- 전 진영·분야별 RSS (검색 키워드 사각지대 보강용 1차 후보) ---
const FEEDS = [
  { outlet: '블록미디어', category: '크립토', url: 'https://www.blockmedia.co.kr/feed' },
  { outlet: '한겨레', category: '정치', url: 'https://www.hani.co.kr/rss/politics/' },
  { outlet: '한겨레', category: '경제', url: 'https://www.hani.co.kr/rss/economy/' },
  { outlet: '한겨레', category: '사회', url: 'https://www.hani.co.kr/rss/society/' },
  { outlet: '한겨레', category: '국제', url: 'https://www.hani.co.kr/rss/international/' },
  { outlet: '경향신문', category: '정치', url: 'https://www.khan.co.kr/rss/rssdata/politic_news.xml' },
  { outlet: '경향신문', category: '경제', url: 'https://www.khan.co.kr/rss/rssdata/economy_news.xml' },
  { outlet: '경향신문', category: '사회', url: 'https://www.khan.co.kr/rss/rssdata/society_news.xml' },
  { outlet: '경향신문', category: '국제', url: 'https://www.khan.co.kr/rss/rssdata/kh_world.xml' },
  { outlet: '오마이뉴스', category: '사회', url: 'http://rss.ohmynews.com/rss/ohmynews.xml' },
  { outlet: '오마이뉴스', category: '정치', url: 'http://rss.ohmynews.com/rss/politics.xml' },
  { outlet: '프레시안', category: '사회', url: 'https://www.pressian.com/api/v3/site/rss/news' },
  { outlet: '프레시안', category: '정치', url: 'https://www.pressian.com/api/v3/site/rss/section/65' },
  { outlet: '미디어오늘', category: '사회', url: 'http://www.mediatoday.co.kr/rss/allArticle.xml' },
  { outlet: '연합뉴스', category: '정치', url: 'https://www.yna.co.kr/rss/politics.xml' },
  { outlet: '연합뉴스', category: '경제', url: 'https://www.yna.co.kr/rss/economy.xml' },
  { outlet: '연합뉴스', category: '사회', url: 'https://www.yna.co.kr/rss/society.xml' },
  { outlet: '연합뉴스', category: '국제', url: 'https://www.yna.co.kr/rss/international.xml' },
  { outlet: 'SBS', category: '정치', url: 'https://news.sbs.co.kr/news/SectionRssFeed.do?sectionId=01' },
  { outlet: 'SBS', category: '경제', url: 'https://news.sbs.co.kr/news/SectionRssFeed.do?sectionId=02' },
  { outlet: 'SBS', category: '사회', url: 'https://news.sbs.co.kr/news/SectionRssFeed.do?sectionId=03' },
  { outlet: 'SBS', category: '국제', url: 'https://news.sbs.co.kr/news/SectionRssFeed.do?sectionId=07' },
  { outlet: '서울신문', category: '정치', url: 'https://www.seoul.co.kr/xml/rss/rss_politics.xml' },
  { outlet: '서울신문', category: '경제', url: 'https://www.seoul.co.kr/xml/rss/rss_economy.xml' },
  { outlet: '서울신문', category: '사회', url: 'https://www.seoul.co.kr/xml/rss/rss_society.xml' },
  { outlet: '서울신문', category: '국제', url: 'https://www.seoul.co.kr/xml/rss/rss_international.xml' },
  { outlet: '조선일보', category: '정치', url: 'https://www.chosun.com/arc/outboundfeeds/rss/category/politics/?outputType=xml' },
  { outlet: '조선일보', category: '경제', url: 'https://www.chosun.com/arc/outboundfeeds/rss/category/economy/?outputType=xml' },
  { outlet: '조선일보', category: '사회', url: 'https://www.chosun.com/arc/outboundfeeds/rss/category/national/?outputType=xml' },
  { outlet: '조선일보', category: '국제', url: 'https://www.chosun.com/arc/outboundfeeds/rss/category/international/?outputType=xml' },
  { outlet: '동아일보', category: '정치', url: 'https://rss.donga.com/politics.xml' },
  { outlet: '동아일보', category: '경제', url: 'https://rss.donga.com/economy.xml' },
  { outlet: '동아일보', category: '사회', url: 'https://rss.donga.com/national.xml' },
  { outlet: '동아일보', category: '국제', url: 'https://rss.donga.com/international.xml' },
  { outlet: '한국경제', category: '정치', url: 'https://www.hankyung.com/feed/politics' },
  { outlet: '한국경제', category: '경제', url: 'https://www.hankyung.com/feed/economy' },
  { outlet: '한국경제', category: '사회', url: 'https://www.hankyung.com/feed/society' },
  { outlet: '한국경제', category: '국제', url: 'https://www.hankyung.com/feed/international' },
  { outlet: '세계일보', category: '정치', url: 'https://www.segye.com/Articles/RSSList/segye_politic.xml' },
  { outlet: '세계일보', category: '경제', url: 'https://www.segye.com/Articles/RSSList/segye_economy.xml' },
  { outlet: '세계일보', category: '사회', url: 'https://www.segye.com/Articles/RSSList/segye_society.xml' },
  { outlet: '세계일보', category: '국제', url: 'https://www.segye.com/Articles/RSSList/segye_international.xml' },
  { outlet: '뉴시스', category: '정치', url: 'https://www.newsis.com/RSS/politics.xml' },
  { outlet: '뉴시스', category: '경제', url: 'https://www.newsis.com/RSS/economy.xml' },
  { outlet: '뉴시스', category: '사회', url: 'https://www.newsis.com/RSS/society.xml' },
  { outlet: '뉴시스', category: '국제', url: 'https://www.newsis.com/RSS/international.xml' },
]

const stripHtml = (s) => decodeEntities(s.replace(/<[^>]*>/g, '')).trim()

// 기사 원문 시각을 화면에서 다시 계산할 수 있도록 안전한 ISO 시각으로 남긴다.
function articlePublishedAt(pubDate) {
  const t = pubDate ? Date.parse(pubDate) : NaN
  if (Number.isNaN(t) || t > Date.now()) return undefined
  return new Date(t).toISOString()
}

function timeAgo(pubDate) {
  const t = pubDate ? Date.parse(pubDate) : NaN
  if (Number.isNaN(t)) return '최근'
  const min = Math.floor((Date.now() - t) / 60000)
  if (min < 1) return '방금 전'
  if (min < 60) return `${min}분 전`
  const hr = Math.floor(min / 60)
  if (hr < 24) return `${hr}시간 전`
  return `${Math.floor(hr / 24)}일 전`
}

function toPercent(c) {
  const total = c.prog + c.center + c.cons
  if (total === 0) return { prog: 0, center: 100, cons: 0 }
  const prog = Math.round((c.prog / total) * 100)
  const cons = Math.round((c.cons / total) * 100)
  return { prog, center: 100 - prog - cons, cons }
}

const STOP = new Set(['있다','없다','대한','위해','관련','이번','오늘','내일','우리','지난','다시','최근','대해','통해','종합','속보','단독','영상','사진','기자','뉴스','오전','오후','그는','했다','한다','된다','밝혀','전했다','예정','전망','계획','입장','상황','대상','경우','문제','추진','발표',
  // 너무 일반적이라 서로 다른 사건을 잘못 묶는 경제·시황 단어들 (lib-merge와 동일하게 유지)
  '금리','인상','인하','종전','물가','환율','증시','시장','경제','달러','주가','코스피','지수','여부','변수',
  '탄핵','탄핵소추','대통령','대법원장','장관','주도','의원','정부','대표','국회','후보','공식','징역','항소심','선고','구형','무죄','유죄','회장','법정구속','재판부','실형','확정',
  '월드컵','조별리그','32강','16강','8강','4강','탈락','진출','예선','본선','승부','경기'])
function tokenize(s) {
  const out = new Set()
  for (const r of s.replace(/[^가-힣a-zA-Z0-9]+/g, ' ').split(' ')) {
    const t = r.trim()
    if (t.length >= 2 && !STOP.has(t) && !/^\d+(?:심|년|월|일|명|건|시|분|위)?$/.test(t)) out.add(t)
  }
  return out
}
const MAX_AGE = 14 * 24 * 60 * 60 * 1000
const ageMs = (p) => {
  const t = p ? Date.parse(p) : NaN
  return Number.isNaN(t) ? Infinity : Date.now() - t
}

const searchCache=new Map()
function fetchNaver(query){
  const key=query.trim().replace(/\s+/g,' ')
  if(!searchCache.has(key))searchCache.set(key,loadNaver(key).catch(error=>{
    searchCache.delete(key)
    throw error
  }))
  return searchCache.get(key)
}
async function loadNaver(query) {
  const url = `https://openapi.naver.com/v1/search/news.json?query=${encodeURIComponent(query)}&display=100&sort=date`
  const data = await fetchRetry(url, {
    headers: { 'X-Naver-Client-Id': NAVER_ID, 'X-Naver-Client-Secret': NAVER_SECRET },
  }, { retries: 2, timeoutMs: 5500, read: r => r.json() })
  return (data.items ?? []).filter(it=>!it.title.includes('이 시각 헤드라인')).map((it) => {
    const link = it.originallink || it.link
    const o = outletFromUrl(link)
    return {
      title: stripHtml(it.title),
      outlet: o?.name ?? '',
      lean: o?.lean ?? 'unknown',
      url: link,
      pubDate: it.pubDate,
      summary: stripHtml(it.description),
    }
  })
}

// 기사 페이지에서 대표사진 + 설명문
async function fetchOg(target) {
  try {
    const html = await fetchRetry(target, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; HannunBot/1.0)' } },
      { retries: 2, timeoutMs: 7000, read: async r => (await r.text()).slice(0,250000) })
    const im = html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i) || html.match(/<meta[^>]+name=["']twitter:image["'][^>]+content=["']([^"']+)["']/i)
    let image = im ? im[1] : ''
    if (image && !/^https?:\/\//i.test(image)) { try { image = new URL(image, target).href } catch { image = '' } }
    const dm = html.match(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']*)["']/i) || html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i)
    const description = dm ? stripHtml(dm[1]) : ''
    return { image, description }
  } catch {
    return { image: '', description: '' }
  }
}

async function fetchRss(url, outlet) {
  try {
    return await fetchRetry(url, { headers: { 'User-Agent': 'Mozilla/5.0' } },
      { retries: 2, timeoutMs: 8000, read: async r => parseRss(await r.text(), outlet) })
  } catch (err) {
    console.warn('RSS 수집 실패', outlet, err.message)
    return []
  }
}

function logFeedSummary(rows) {
  console.log('RSS 피드 검증 요약')
  for (const r of rows) {
    const status = r.count > 0 ? 'OK' : 'SKIP'
    console.log(`  [${status}] ${r.feed.outlet}/${r.feed.category} ${r.count}건 (${r.total}개 파싱) - ${r.feed.url}`)
  }
}

async function collectFeedPool() {
  const pool = []
  const rows = await Promise.all(FEEDS.map(async (feed) => {
    const articles = await fetchRss(feed.url, feed.outlet)
    const fresh = articles
      .map((a) => ({
        ...a,
        // 날짜 태그가 없는 RSS(한겨레 등)는 날짜를 NOW로 속이지 않고 비워둔다(옛 기사가 최신으로 둔갑 방지). 단, 거르지는 않는다.
        pubDate: a.pubDate && !Number.isNaN(Date.parse(a.pubDate)) ? a.pubDate : undefined,
        outlet: feed.outlet,
        lean: outlets.get(feed.outlet) ?? 'unknown',
        category: feed.category,
      }))
      .filter((a) => !a.pubDate || ageMs(a.pubDate) <= MAX_AGE)
    return { feed, total: articles.length, count: fresh.length, articles: fresh }
  }))
  for (const r of rows) pool.push(...r.articles)
  logFeedSummary(rows)
  return pool
}

function modeCategory(members) {
  const counts = new Map()
  for (const m of members) counts.set(m.category, (counts.get(m.category) || 0) + 1)
  const first = members.find((m) => m.category)?.category ?? '사회'
  const max = Math.max(...counts.values(), 0)
  if ((counts.get(first) || 0) === max) return first
  for (const [category, count] of counts) if (count === max) return category
  return first
}

// 사건의 성향 분포·프레임·경고를 기사 목록 기준으로 다시 계산
function recomputeEvent(e) {
  const counts = { prog: 0, center: 0, cons: 0 }
  for (const x of e.articles) counts[x.lean] = (counts[x.lean] || 0) + 1
  e.bias = toPercent(counts)
  const max = Math.max(e.bias.prog, e.bias.center, e.bias.cons)
  const dom = e.bias.prog === max ? 'prog' : e.bias.cons === max ? 'cons' : 'center'
  e.biasWarning = max >= 60 && e.articles.length >= 3 && dom !== 'center'
  e.dominantLean = e.biasWarning ? dom : undefined
  const prog = e.articles.find((x) => x.lean === 'prog')
  const cons = e.articles.find((x) => x.lean === 'cons')
  e.frameProg = prog ? prog.title : '진보 성향으로 분류된 기사가 적습니다.'
  e.frameCons = cons ? cons.title : '보수 성향으로 분류된 기사가 적습니다.'
}

// 시기·기간 표현은 사건이 언제 일어났는지만 가리켜 사건을 구분하지 못하므로 날씨 기사가 사고 기사에 붙는 식의 오매칭을 일으킨다.
const MATCH_STOP = new Set([
  '이재명', '대통령', '정부', '국민', '한국', '우리', '오늘', '당원',
  '의혹', '간부', '위원장', '조사', '논란', '만에', '이후', '당일', '직후',
  '연휴', '광복절', '명절', '설날', '추석', '주말', '휴일', '오전', '오후',
  '새벽', '저녁', '올해', '내년', '지난해', '상반기', '하반기', '전국',
])

// 한국어 조사 제거(간단 어간) — "위원장은/위원장에"→"위원장", "선관위가"→"선관위"로 맞춤
const PARTICLES2 = ['으로써', '에게서', '으로', '에서', '에게', '한테', '까지', '부터', '조차', '마저', '이라', '라고', '이나', '에는', '에도', '으론', '과의', '와의', '로의', '라는']
const PARTICLES1 = ['은', '는', '이', '가', '을', '를', '에', '의', '로', '와', '과', '도', '만', '서', '나', '며']
function stem(t) {
  if (t.length <= 2) return t
  for (const p of PARTICLES2) if (t.length - p.length >= 2 && t.endsWith(p)) return t.slice(0, -p.length)
  if (PARTICLES1.includes(t.slice(-1))) return t.slice(0, -1)
  return t
}
const stemSet = (s) => new Set([...s].map(stem))

// 매칭용 핵심 단어 = 제목의 '…'(또는 ...) 앞 주절만 사용 (뒤 곁가지 문구의 우연 매칭 방지) + 흔한 단어 제외
function coreTokens(title) {
  const core = String(title).split(/…|\.\.\./)[0]
  const base = core.replace(/[^가-힣a-zA-Z0-9]+/g, '').length >= 6 ? core : title
  return new Set([...stemSet(tokenize(base))].filter((x) => !MATCH_STOP.has(x)))
}

// 진보 RSS 기사를 제목이 겹치는 사건에 붙인다 (같은 사건의 진보 시각 보강)
function enrichWithProg(events, progArticles) {
  // 이미 확인한 원문은 유지한다. RSS가 한 번 비어도 근거 링크가 사라지지 않는다.
  // 사건은 대표 제목의 '주절'(…앞)만 사용 — 곁가지 문구로 엉뚱한 기사가 붙는 걸 막음
  const evToks = events.map((e) => ({ e, toks: coreTokens(e.title) }))
  const tokenDocFreq = new Map()
  for (const { toks } of evToks) {
    for (const token of toks) tokenDocFreq.set(token, (tokenDocFreq.get(token) || 0) + 1)
  }
  let added = 0
  let rareAdded = 0
  for (const a of progArticles) {
    // 진보 기사는 제목 전체를 사용 (재현율 확보)
    const at = [...stemSet(tokenize(a.title))].filter((t) => !MATCH_STOP.has(t))
    if (at.length < 2) continue
    let best = null
    let bestShared = 0
    let bestRareRescued = false
    for (const { e, toks } of evToks) {
      if (toks.size < 2) continue
      let s = 0
      let hasRareShared = false
      // 어미·부분 단어도 같은 단어로 인정 (구속영장↔영장, 재선거↔재선거론 등)
      for (const x of at) {
        for (const y of toks) {
          if (x === y || (x.length >= 3 && y.includes(x)) || (y.length >= 3 && x.includes(y))) {
            s++
            if (tokenDocFreq.get(y) === 1) hasRareShared = true
            break
          }
        }
      }
      // ⚠️ 3개 이상 겹치거나, 2개가 겹치면서 현재 사건 목록의 희소 단어가 포함된 경우만 같은 사건으로 인정한다.
      //   실측에서 비율 조건은 신규 10건 중 2건이 오매칭이었지만, 희소 단어 조건은 6건 중 오매칭이 없어 정확도를 우선한다.
      const good = s >= 3 || (s >= 2 && hasRareShared)
      if (good && s > bestShared && affinity(e.title,a.title)>0 && !unrelated(e.title, a.title) && !differentOutcome(e.title, a.title)) {
        bestShared = s
        best = e
        bestRareRescued = s === 2 && hasRareShared
      }
    }
    if (!best) continue
    if (best.articles.some((x) => x.outlet === a.outlet)) continue // 같은 매체 중복 방지
    best.articles.push({
      id: `${best.id}-p${best.articles.length}`,
      outlet: a.outlet, lean: 'prog', title: a.title, url: a.url,
      timeAgo: timeAgo(a.pubDate), publishedAt: articlePublishedAt(a.pubDate), summary: a.summary || undefined,
    })
    best.outletCount = Math.max(best.articles.length, best.outletCount || 0)
    // ⚠️ 사건 시각(publishedAt)은 갱신하지 않는다.
    //    진보 기사가 더 최신이라고 시각을 덮으면, 어제 사건이 '방금 뉴스'처럼 표시되고
    //    맨 위로 올라온다. 사건이 처음 벌어진 시각을 그대로 둔다.
    if (!best.publishedAt) {
      const pt = Date.parse(a.pubDate)
      if (!Number.isNaN(pt)) best.publishedAt = new Date(pt).toISOString()
    }
    added++
    if (bestRareRescued) rareAdded++
  }
  for (const { e } of evToks) recomputeEvent(e)
  return { added, rareAdded }
}

function buildEvents(topic, cands) {
  const fresh = cands
    .filter((c) => topic.category !== '예측시장' || isPrediction(c.title, c.summary))
    .filter((c) => c.lean !== 'unknown')
    .filter((c) => ageMs(c.pubDate) >= 0 && ageMs(c.pubDate) <= MAX_AGE)
    .sort((a, b) => ageMs(a.pubDate) - ageMs(b.pubDate))
  const clusters = cluster(fresh, clues(topic.query))
  const events = []
  for (const members of clusters) {
    // 이 사건을 보도한 '전체' 언론사 수(보도량 지표, 8개 상한 없음)
    const coverage = new Set(members.map((c) => c.outlet)).size
    const seen = new Set()
    const picked = []
    for (const c of members) {
      if (seen.has(c.outlet)) continue
      seen.add(c.outlet); picked.push(c)
    }
    if (picked.length < 2) continue
    // 사건 시각 = 묶인 기사 중 '가장 최근' 보도 시각 (대표기사가 아니라 최신 기준)
    const newestMs = Math.max(...picked.map((c) => Date.parse(c.pubDate)).filter((t) => !Number.isNaN(t)), 0)
    const newestPub = newestMs > 0 ? new Date(newestMs).toISOString() : undefined
    const counts = { prog: 0, center: 0, cons: 0 }
    for (const c of picked) counts[c.lean]++
    const bias = toPercent(counts)
    const rep = picked.find((c) => c.lean === 'center' && Date.parse(c.pubDate) >= newestMs - 3600000) ?? picked[0]
    const prog = picked.find((c) => c.lean === 'prog')
    const cons = picked.find((c) => c.lean === 'cons')
    const maxShare = Math.max(bias.prog, bias.center, bias.cons)
    const dominantLean = bias.prog === maxShare ? 'prog' : bias.cons === maxShare ? 'cons' : 'center'
    const biasWarning = maxShare >= 60 && picked.length >= 3 && dominantLean !== 'center'
    const idx = events.length
    events.push({
      id: `${topic.id}-c${idx}`,
      category: topic.category,
      title: rep.title,
      imageUrl: `https://picsum.photos/seed/hannun-${topic.id}-${idx}/640/420`,
      imageSourceUrl: rep.url,
      summary: rep.summary || picked.find((c) => c.summary)?.summary || '',
      outletCount: coverage,
      timeAgo: newestPub ? timeAgo(newestPub) : '최근',
      publishedAt: newestPub,
      bias,
      biasWarning,
      dominantLean: biasWarning ? dominantLean : undefined,
      frameProg: prog ? prog.title : '진보 성향으로 분류된 기사가 적습니다.',
      frameCons: cons ? cons.title : '보수 성향으로 분류된 기사가 적습니다.',
      firstSeen: NOW, // 처음 등장 시각 (누적/3일 유지용)
      articles: members.map((c, i) => ({
        id: `${topic.id}-c${idx}-a${i}`,
        outlet: c.outlet, lean: c.lean, title: c.title, url: c.url,
        timeAgo: timeAgo(c.pubDate), publishedAt: articlePublishedAt(c.pubDate), summary: c.summary || undefined,
      })),
      _repUrl: rep.url, // AI 요약 단계에서 본문 가져올 주소
    })
    if (events.length >= 5) break
  }
  return events
}

function buildEventsFromFeeds(feedPool) {
  const fresh = feedPool
    .filter((c) => c.lean !== 'unknown')
    .filter((c) => ageMs(c.pubDate) >= 0 && ageMs(c.pubDate) <= MAX_AGE)
    .sort((a, b) => ageMs(a.pubDate) - ageMs(b.pubDate))
  const clusters = cluster(fresh, new Set())
  const events = []
  for (const members of clusters) {
    const coverage = new Set(members.map((c) => c.outlet)).size
    if (coverage < 2) continue
    const seen = new Set()
    const picked = []
    for (const c of members) {
      if (seen.has(c.outlet)) continue
      seen.add(c.outlet); picked.push(c)
    }
    if (picked.length < 2) continue
    const newestMs = Math.max(...picked.map((c) => Date.parse(c.pubDate)).filter((t) => !Number.isNaN(t)), 0)
    const newestPub = newestMs > 0 ? new Date(newestMs).toISOString() : undefined
    const counts = { prog: 0, center: 0, cons: 0 }
    for (const c of picked) counts[c.lean]++
    const bias = toPercent(counts)
    const rep = picked.find((c) => c.lean === 'center' && Date.parse(c.pubDate) >= newestMs - 3600000) ?? picked[0]
    const prog = picked.find((c) => c.lean === 'prog')
    const cons = picked.find((c) => c.lean === 'cons')
    const maxShare = Math.max(bias.prog, bias.center, bias.cons)
    const dominantLean = bias.prog === maxShare ? 'prog' : bias.cons === maxShare ? 'cons' : 'center'
    const biasWarning = maxShare >= 60 && picked.length >= 3 && dominantLean !== 'center'
    const idx = events.length
    events.push({
      id: `rss-c${idx}`,
      category: modeCategory(members),
      title: rep.title,
      imageUrl: `https://picsum.photos/seed/hannun-rss-${idx}/640/420`,
      imageSourceUrl: rep.url,
      summary: rep.summary || '',
      outletCount: coverage,
      timeAgo: newestPub ? timeAgo(newestPub) : '최근',
      publishedAt: newestPub,
      bias,
      biasWarning,
      dominantLean: biasWarning ? dominantLean : undefined,
      frameProg: prog ? prog.title : '진보 성향으로 분류된 기사가 없습니다.',
      frameCons: cons ? cons.title : '보수 성향으로 분류된 기사가 없습니다.',
      firstSeen: NOW,
      articles: members.map((c, i) => ({
        id: `rss-c${idx}-a${i}`,
        outlet: c.outlet, lean: c.lean, title: c.title, url: c.url,
        timeAgo: timeAgo(c.pubDate), publishedAt: articlePublishedAt(c.pubDate), summary: c.summary || undefined,
      })),
      _repUrl: rep.url,
    })
  }
  return events
}

async function main() {
  if (!NAVER_ID || !NAVER_SECRET) {
    console.error('❌ .env에 NAVER 키가 없습니다.')
    process.exit(1)
  }
  console.log('뉴스 수집 중...')
  const all = []
  const timeLeft = () => (Number(process.env.WITCHHUNT_STEP_END) || Infinity) - Date.now()
  const feedPool = await collectFeedPool()
  const pool = feedPool.filter((a) => !a.title.includes('이 시각 헤드라인'))
  const rssEvents = buildEventsFromFeeds(pool)
  const searches = await orderedMap(TOPICS, 2, async (topic) => {
    if (timeLeft() < 95000) return []
    try {
      return await fetchNaver(topic.query)
    } catch (err) {
      console.warn('검색 실패', topic.query, err.message)
      return []
    }
  })
  for (const [i, articles] of searches.entries()) {
    all.push(...buildEvents(TOPICS[i], articles))
    pool.push(...articles.map((a) => ({ ...a, category: TOPICS[i].category })))
  }
  const watch = await signals([...feedPool, ...searches.flat().filter((a) => a.lean !== 'unknown')])
  const unique = [
    ...new Map(
      pool
        .filter((a) => a.lean !== 'unknown' && a.pubDate && articleKey(a.url))
        .map((a) => [articleKey(a.url), a]),
    ).values(),
  ]
  all.push(...rssEvents)
  // 서로 다른 검색어로 들어온 기사도 주요뉴스와 직접 대조해 고립된 원문을 보충한다.
  const plan = searchPlan(watch, unique)
  const batches = await orderedMap(plan, 2, async ({ query }) => {
    if (timeLeft() < 60000) return []
    try {
      return await fetchNaver(query)
    } catch (err) {
      console.warn('보강 검색 실패', query, err.message)
      return []
    }
  })
  watch.stats.searches = batches.filter((batch) => batch.length).length
  const more = new Map(plan.map(({ row }, i) => [row, batches[i]]))
  const extraPool = batches.flat()
  let supplemental=0
  const targets = new Set([...watch.headlines, ...watch.official, ...watch.breaking, ...watch.foreign])
  for (const row of targets) {
    const found = new Map()
    for (const a of [...unique, ...(more.get(row) || [])]) {
      if (!a.outlet || a.lean === 'unknown' || !(ageMs(a.pubDate) >= 0 && ageMs(a.pubDate) <= 36 * 3600000))
        continue
      if (a.url === row.url || matchesTopic(row, a.title)) found.set(articleKey(a.url), a)
    }
    // 첫 검색이 두 매체의 같은 사건을 확보하지 못하면 핵심 단서 두 개로 한 번 더 찾는다.
    if(supplemental<4 && watch.headlines.includes(row) && timeLeft()>110000 &&
       !cluster([...found.values()]).some(g=>new Set(g.map(a=>a.outlet)).size>=2)){
      const terms=[...clues(row.title)].sort((a,b)=>b.length-a.length).slice(0,2)
      const query=terms.join(' ')
      if(terms.length===2 && !searchCache.has(query)){
        supplemental++
        try{
          const batch=await fetchNaver(query)
          extraPool.push(...batch)
          if(batch.length)watch.stats.searches++
          for(const a of batch)if(a.outlet&&a.lean!=='unknown'&&ageMs(a.pubDate)>=0&&ageMs(a.pubDate)<=36*3600000&&matchesTopic(row,a.title,true))found.set(articleKey(a.url),a)
        }catch{console.warn('주요뉴스 재검색 실패')}
      }
    }
    row.outlets = new Set([...found.values()].map((a) => a.outlet)).size
    if (row.outlets < 2) continue
    const matched = [...found.values()].map((a) => ({
      ...a,
      category: a.category || classifyCategory(a.title, a.summary, '사회'),
    }))
    // 동일 주제 검색만으로 합치지 않고 원문 제목과 사건 단위로 다시 확인한다.
    all.push(...buildEventsFromFeeds(matched).slice(0, 2))
  }
  console.log(
    '주요뉴스',
    watch.headlines.length,
    '공식발표',
    watch.official.length,
    '외신 주제',
    watch.foreign.length,
    '보강 검색',
    watch.stats.searches,
  )
  // 정규 검색 결과에서 드문 분야를 놓쳤으면 추가 검색도 같은 복수 매체 기준으로 거른다.
  const counts = categoryCounts(
    mergeEvents(structuredClone(all))
      .filter((e) => inWindow(e, Date.now()))
      .map((e) => ({ category: classifyCategory(e.title, e.summary, e.category) })),
  )
  const extraQueries = {
    크립토: ['가상자산 규제','비트코인 ETF','스테이블코인 발행','암호화폐', '비트코인 가상화폐', '가상자산 거래소', '디지털자산 규제'],
    예측시장: ['전쟁 베팅 금지법','예측시장 계약','칼시 예측시장','폴리마켓 예측 시장', '칼시 베팅', '예측 시장 거래', '예측시장 규제'],
  }
  for (const [category, queries] of Object.entries(extraQueries)) {
    if (counts[category] >= 5) continue
    for (const query of queries) {
      if (Number(process.env.WITCHHUNT_STEP_END) - Date.now() < 60000) break
      try {
        const batch = await fetchNaver(query)
        extraPool.push(...batch)
        all.push(...buildEvents({ id: 'extra' + all.length, category, query }, batch))
      } catch {
        console.warn(category, '보충 검색 실패')
      }
    }
  }
  if (!all.length) {
    console.error('새로 수집한 사건이 없어 기존 피드와 수집 시각을 유지합니다.')
    process.exit(1)
  }
  // 기존 피드 불러오기 (누적: 어제·이전 사건을 안 지우고 함께 둠)
  let oldEvents = []
  try {
    if (process.env.FRESH) throw new Error('FRESH 빌드: 누적 무시하고 새로 시작')
    const prev = JSON.parse(readFileSync(join(ROOT, 'public', 'feed.json'), 'utf8'))
    oldEvents = (prev.events || []).map((e) => ({
      ...e,
      firstSeen: e.firstSeen || NOW,
      // 예전 합치기 버그로 부풀어 있던 보도량을 정상 범위로 잘라줌(최대 60개 언론사)
      outletCount: Math.min(e.outletCount || 0, 60),
    }))
  } catch {
    /* 기존 피드 없으면 새로 시작 */
  }

  // 이전 발행본에 잘못 붙어 있던 기사도 새 보도와 함께 다시 묶는다.
  const prior=process.env.WITCHHUNT_WORK ? memory() : null
  const detached=detachConflicts([...oldEvents,...all])
  // 대표 사건과 맞지 않던 기사를 그 기사 자신의 제목으로 다시 묶어 본다.
  const retrySeeds=[...oldEvents,...all].flatMap(e=>e.articles.filter(a=>prior?.mismatch(a.url,e.title))
    .map(a=>({...a,pubDate:a.publishedAt,category:e.category})))
  const missedHeadlines=watch.headlines.filter(h=>![...oldEvents,...all].some(e=>matchesTopic(h,e.title,true)))
  const keys=new Set(missedHeadlines.map(h=>articleKey(h.url)).filter(Boolean))
  const headlineSeeds=[...unique,...extraPool].filter(a=>a.outlet&&a.lean!=='unknown'&&
    (keys.has(articleKey(a.url))||missedHeadlines.some(h=>matchesTopic(h,a.title,true))))
  const niche = [...unique,...extraPool].filter(a=>isPrediction(a.title)||/가상자산|비트코인|암호화폐|이더리움|스테이블코인|블록체인/.test(a.title))
  function restore(removed,extra=[]){
    const pool=[...removed,...extra]
    const known=new Set(pool.map(a=>articleKey(a.url)))
    // 분리된 보도 하나만 있어도 수집한 다른 매체의 보도와 다시 대조한다.
    const anchors=removed.slice(0,48).map(a=>({...a,words:clues(a.title)}))
    for(const a of [...unique,...extraPool]){
      const key=articleKey(a.url)
      if(!key||known.has(key)||!a.outlet||a.lean==='unknown')continue
      const words=clues(a.title)
      if(anchors.some(b=>b.outlet!==a.outlet && Math.abs(Date.parse(b.pubDate)-Date.parse(a.pubDate))<=36*3600000 &&
         [...words].some(w=>b.words.has(w)) && affinity(b.title,a.title,b.words,words)>0 && !unrelated(b.title,a.title))){
        pool.push(a)
        known.add(key)
      }
    }
    const candidates=pool.filter(a=>a.outlet&&a.lean!=='unknown').map(a=>({
      ...a,category:classifyCategory(a.title,a.summary,a.category||'사회')
    }))
    const seeds=new Set([...removed,...extra].map(a=>articleKey(a.url)))
    return buildEventsFromFeeds(candidates).filter(e=>e.articles.some(a=>seeds.has(articleKey(a.url))))
  }
  const recovered=restore([...retrySeeds,...headlineSeeds,...detached],niche)
  all.push(...recovered)
  // 예고 기사와 표결·판결 후속 기사가 별도 묶음으로 나뉘어도 연결한다.
  // 제목 단서·시각이 맞아야 하며, 나중에 본문에서 실제 진행을 다시 확인한다.
  const results = [...unique, ...extraPool].filter(
    (a) =>
      a.lean !== 'unknown' &&
      a.outlet &&
      ageMs(a.pubDate) >= 0 &&
      ageMs(a.pubDate) <= 36 * 3600000 &&
      /가결|부결|의결|통과|선고|채택|철회|취소|개최|연기|기각/.test(a.title),
  )
  for (const event of oldEvents) {
    if (!event.reviewVersion || !prospective.test(event.title + ' ' + event.summary)) continue
    const candidates = results
      .filter((a) => matchesTopic(event, a.title) && !event.articles.some((b) => b.url === a.url))
      .map((a) => ({
        title: a.title,
        url: a.url,
        outlet: a.outlet,
        lean: a.lean,
        summary: a.summary,
        publishedAt: articlePublishedAt(a.pubDate),
        timeAgo: timeAgo(a.pubDate),
      }))
    const newer = followups({ ...event, articles: [...event.articles, ...candidates] })
    event.articles.push(...newer.filter((a) => candidates.includes(a)).slice(0, 3))
  }
  // 새 사건 + 기존 사건 합치기 (같은 사건은 하나로, 요약·배경은 보존)
  let combined = mergeEvents([...all, ...oldEvents])
  // 진보 매체 RSS는 위에서 수집한 feedPool을 재사용한다. 같은 피드를 다시 받지 않는다.
  const progArticles = feedPool.filter((a) => a.lean === 'prog' && !a.title.includes('이 시각 헤드라인'))

  // 진보 RSS 기사를 검토할 사건들에 붙임 (같은 사건의 진보 시각 보강)
  const { added: progAdded, rareAdded: progRareAdded } = enrichWithProg(combined, progArticles)
  console.log(
    `진보 RSS ${progArticles.length}건 수집 → 사건에 ${progAdded}건 보강 (희소 단어 조건으로 ${progRareAdded}건 추가)`,
  )
  const afterMerge=detachConflicts(combined)
  if(afterMerge.length) {
    detached.push(...afterMerge)
    const ids=new Set(combined.map(e=>e.id))
    for(const e of mergeEvents(restore(afterMerge)))if(!ids.has(e.id)){combined.push(e);ids.add(e.id)}
  }
  for(const e of combined)prepareEvent(e)
  const restoredUrls=new Set(detached.map(a=>articleKey(a.url)))
  const checks={detached:detached.length,regrouped:recovered.filter(e=>e.articles.some(a=>restoredUrls.has(articleKey(a.url)))).length}
  if(process.env.WITCHHUNT_WORK){
    const current=combined.filter(e=>inWindow(e,Date.now()))
    const sample=selectCandidates(current,watch)
    const {stats,removed}=await checkGroups(sample.events,sample.priorities,callCodex,process.env.WITCHHUNT_GROUP_MODEL||original,Date.now()+Math.min(85000,timeLeft()-50000))
    Object.assign(checks,stats)
    if(removed.length){
      const independent=restore(removed)

      const ids=new Set(combined.map(e=>e.id))
      for(const event of mergeEvents(independent)){
        if(ids.has(event.id))continue
        ids.add(event.id)
        checks.regrouped++
        combined.push(event)
      }
    }
  }
  const current = combined.filter((e) => inWindow(e, Date.now()))
  await addClosings(current, fetchNaver)
  for (const e of current) prepareEvent(e)
  const merged = current
    .filter((e) => e.reviewVersion === 2 || e.articles.length >= 2)
    .filter((e) => !staleQuote(e) || e.articles.some((a) => closingFor(e, a)))
    .sort((a, b) => (b.outletCount || 0) - (a.outletCount || 0))

  if (process.env.WITCHHUNT_WORK) {
    saveJson(join(ROOT, 'duplicate-counts.json'), {
      ...checks,
      duplicates: Math.max(0,all.length + oldEvents.length - combined.length),
      staleQuotesHeld: current.filter((e) => staleQuote(e) && !e.articles.some((a) => closingFor(e, a)))
        .length,
    })
  }
  // ⚠️ 표시 시각 정직화: 사건 시각은 '피드에 처음 등장한 시각'보다 최신일 수 없다.
  //   (어제 사건에 오늘 기사가 붙어 "2시간 전"으로 둔갑하던 것 차단 — 이미 저장된 잘못된 값도 교정)
  for (const e of merged) {
    if (!e.firstSeen || !e.publishedAt) continue
    if (Date.parse(e.publishedAt) > Date.parse(e.firstSeen)) e.publishedAt = e.firstSeen
  }

  // 내용(제목+요약) 기반으로 분야 재분류 — 검색어로만 정하면 엉뚱하게 분류되는 것 교정
  // (예: '중국'으로 찾은 장원영 공항 기사 → 사회). 분야별 균형 맞추기 '전에' 적용.
  for (const ev of merged) {
    ev.category = isPrediction(ev.title)?'예측시장':classifyCategory(ev.title, ev.summary, ev.category)
  }

  const { events, priorities, headlines } = selectCandidates(merged, watch)
  if (process.env.WITCHHUNT_WORK) {
    const owners = new Map()
    for (const e of combined)
      for (const a of [...e.articles, ...(e.history || [])]) {
        const key = articleKey(a.url)
        if (!owners.has(key)) owners.set(key, new Set())
        owners.get(key).add(e.id)
      }
    const received = new Map([...pool, ...extraPool].map((a) => [articleKey(a.url), a]))
    const articles = []
    for (const [url, a] of received) {
      const ids = [...(owners.get(url) || [])]
      const stage = ids.length
        ? 'grouped'
        : !a.outlet || a.lean === 'unknown'
          ? 'unknown_source'
          : !Number.isFinite(ageMs(a.pubDate)) || ageMs(a.pubDate) < 0
            ? 'invalid_date'
            : ageMs(a.pubDate) > MAX_AGE
              ? 'expired'
              : 'not_grouped'
      articles.push({ title: a.title, url, ids, stage })
    }
    saveJson(join(ROOT, 'collection.json'), { generatedAt: NOW, articles })
    saveJson(join(ROOT, 'coverage-plan.json'), {
      generatedAt: NOW,
      headlines,
      priorities,
      stats: watch.stats,
      sources: [...watch.official, ...watch.foreign],
      queries: plan.map(({ kind, query }) => ({ kind, query })),
      excluded: combined
        .filter((e) => !events.includes(e))
        .map((e) => ({
          id: e.id,
          title: e.title,
          stage: !current.includes(e)
            ? 'expired'
            : e.articles.length < 2 && e.reviewVersion !== 2
              ? 'few_sources'
              : !merged.includes(e)
                ? 'stale_quote'
                : 'capacity',
        })),
    })
  }
  for (const event of events) {
    prepareEvent(event)
    recomputeEvent(event)
  }
  console.log(
    `새 ${all.length} + 기존 ${oldEvents.length} → 합쳐서 ${merged.length}개 → ${events.length}개 유지. 새 사건 사진/설명 가져오는 중...`,
  )
  // 사진/설명은 아직 없는(새) 사건만 — 기존 사건은 그대로 둠
  await orderedMap(events, 4, async (ev) => {
    if (timeLeft() > 20000 && (!ev.imageUrl || ev.imageUrl.includes('picsum'))) {
      const og = await fetchOg(ev._repUrl)
      if (og.image) ev.imageUrl = og.image
      if (!ev.background && og.description && og.description.length > (ev.summary || '').length)
        ev.summary = og.description
    }
  })

  // 최신 우선 + 같은 시간대 안에선 중요도·보도량 순으로 정렬
  sortForDisplay(events)

  mkdirSync(join(ROOT, 'public'), { recursive: true })
  const out = { generatedAt: NOW, events }
  saveJson(join(ROOT, 'public', 'feed.json'), out)
  console.log(`✅ public/feed.json 저장 완료 (사건 ${events.length}개)`)
}

main()
