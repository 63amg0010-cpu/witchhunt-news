// _summaries.json(AI 요약)을 public/feed.json에 합쳐 넣는다.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { verifyViews, isPrediction } from '../shared/feed.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const feedPath = join(ROOT, 'public', 'feed.json')
const feed = JSON.parse(readFileSync(feedPath, 'utf8'))

// codex가 시간 안에 아무것도 못 쓰면 _summaries.json이 아예 없다.
// 예전엔 여기서 크래시(ENOENT)가 나 feed.summarizedAt이 통째로 날아갔다 → 조용히 건너뛴다.
const sumPath = join(ROOT, '_summaries.json')
if (!existsSync(sumPath)) {
  console.log('⚠️ _summaries.json 없음 — 이번 회차 합치기 건너뜀(기존 요약 유지)')
  process.exit(0)
}

// 코덱스 출력이 ```json 펜스나 앞뒤 잡텍스트를 포함해도 JSON만 뽑아낸다 (BOM 포함 처리)
let rawSum = readFileSync(sumPath, 'utf8')
const s0 = rawSum.indexOf('{')
const s1 = rawSum.lastIndexOf('}')
if (s0 >= 0 && s1 > s0) rawSum = rawSum.slice(s0, s1 + 1)
const summaries = JSON.parse(rawSum)

// ⚠️ 인코딩 깨짐 차단: 코덱스가 _summaries.json을 저장할 때 환경(윈도우 코드페이지) 문제로
// 한글이 '?'로 바뀌어 들어오는 경우가 있다. 물음표가 많은(=깨진) 텍스트는 적용하지 않는다.
const isCorrupt = (s) => {
  if (typeof s !== 'string') return false
  const q = (s.match(/\?/g) || []).length
  return q >= 3 && q / s.length > 0.15
}
const ok = (s) => typeof s === 'string' && s.trim() && !isCorrupt(s)

// 코덱스 요약에 남은 HTML 기호 엔티티(&#34; &#039; &quot; 등)를 진짜 문자로 바꾼다.
function decodeEntities(s) {
  if (typeof s !== 'string') return s
  return s
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&amp;/g, '&')
}

// 값은 두 가지 형태를 모두 허용:
//   "요약문"                                              (요약만)
//   { "summary": "...", "background": "...", "importance": 8 }  (요약+배경+중요도)
let n = 0
let skipped = 0
for (const ev of feed.events) {
  delete ev.publicTake
  const v = summaries[ev.id]
  if (!v) continue
  if (typeof v === 'string') {
    if (ok(v)) ev.summary = decodeEntities(v.trim())
    else if (v.trim()) skipped++
  } else if (typeof v === 'object') {
    if (ok(v.summary)) ev.summary = decodeEntities(v.summary.trim())
    else if (v.summary && v.summary.trim()) skipped++
    if (ok(v.background)) ev.background = decodeEntities(v.background.trim())
    if (typeof v.importance === 'number') ev.importance = v.importance
    if (typeof v.category === 'string' && ['정치', '경제', '사회', '국제', '주식', '크립토', '예측시장'].includes(v.category)) ev.category = v.category
  }
  if (ev.category === '예측시장' && !isPrediction(ev.title, ev.summary)) ev.category = '사회'
  n++
}
if (skipped) console.log(`⚠️ 인코딩 깨진 요약 ${skipped}건 건너뜀(원본 유지)`)

// 요약 생성 시 읽은 원문과 매체를 그대로 대조한다. 순서나 같은 성향만으로 대체하지 않는다.
const inputs = new Map()
try {
  for (const row of JSON.parse(readFileSync(join(ROOT, '_articles.json'), 'utf8'))) inputs.set(row.id, row)
} catch { console.warn('원문 대조 자료 없음 — 신규 진영 비교 생략') }
let vn = 0
for (const ev of feed.events) {
  const v = summaries[ev.id]
  if (!v || typeof v !== 'object') continue
  // 이번에 다시 요약된 사건인데 AI가 논조를 안 줬으면(=진영 안 갈리는 사건으로 판단) 기존 논조도 제거
  if (!ok(v.viewLeft) || !ok(v.viewRight)) { delete ev.views; continue }
  const sources = inputs.get(ev.id)?.views
  const findSource = v => v?.text && ev.articles.find(a => a.url === v.sourceUrl && a.outlet === v.outlet && a.lean === v.lean)
  const left = findSource(sources?.left)
  const right = findSource(sources?.right)
  if (!left || !right) { delete ev.views; continue }
  ev.views = {
    left: { lean: left.lean, outlet: left.outlet, articleId: left.id, sourceUrl: left.url, text: decodeEntities(v.viewLeft.trim()) },
    right: { lean: right.lean, outlet: right.outlet, articleId: right.id, sourceUrl: right.url, text: decodeEntities(v.viewRight.trim()) },
  }
  if (ok(v.issue)) ev.views.issue = decodeEntities(v.issue.trim()) // 쟁점 한 줄(있으면)
  vn++
}
if (vn) console.log(`✅ 진영별 논조 ${vn}건 적용`)

for (const ev of feed.events) verifyViews(ev)

feed.events.sort((a, b) => {
  const ai = typeof a.importance === 'number' ? a.importance : 0
  const bi = typeof b.importance === 'number' ? b.importance : 0
  if (ai !== bi) return bi - ai
  return (b.outletCount || 0) - (a.outletCount || 0)
})

const summarizedAt = new Date().toISOString()
feed.summarizedAt = summarizedAt
for (const ev of feed.events) ev.summarizedAt = summarizedAt
writeFileSync(feedPath, JSON.stringify(feed, null, 1), 'utf8')
console.log(`✅ AI 요약 ${n}건 적용 완료 (전체 ${feed.events.length} 사건)`)
