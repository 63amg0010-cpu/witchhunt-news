import { reviewedRows } from './lib-ai.mjs'
import { sourceMatches } from './lib-article.mjs'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { verifyViews, isPrediction } from '../shared/feed.mjs'
import { parseResults } from './lib-quality.mjs'
import { data, readJson, saveJson, comparisons, comparisonFile } from './lib-files.mjs'

const path = join(data, 'public', 'feed.json')
const feed = readJson(path)
const rows = readJson(join(data, '_articles.json'))
if (!rows.length) process.exit(0)
const results = parseResults(readFileSync(join(data, '_summaries.json'), 'utf8'), rows, false)
const now = new Date().toISOString()
const accepted = reviewedRows(false)
const checked = comparisons()
let count = 0
for (const ev of feed.events) {
  const row = rows.find((r) => r.id === ev.id)
  const v = results.get(ev.id)
  if (!v || !sourceMatches(row, ev)) continue
  delete ev.related
  delete ev.life
  ev.summarySourceUrl = row.sourceUrl
  if (process.env.WITCHHUNT_WORK && accepted(row, v)) ev.reviewVersion = 2
  else delete ev.reviewVersion
  const { viewLeft, viewRight, issue, headline, ...fields } = v
  if (headline && [3, 4].includes(row.editorialVersion) && accepted(row, v)) {
    ev.title = headline
    ev.editorialVersion = row.editorialVersion
  }
  Object.assign(ev, fields, { summarizedAt: now })
  delete ev.publicTake
  if (isPrediction(ev.title)) ev.category = '예측시장'
  if (ev.category === '예측시장' && !isPrediction(ev.title, ev.summary)) ev.category = '사회'
  const match = (s) =>
    s?.text && ev.articles.find((a) => a.url === s.sourceUrl && a.outlet === s.outlet && a.lean === s.lean)
  const left = match(row.views?.left),
    right = match(row.views?.right)
  const side = (a, text) => ({ lean: a.lean, outlet: a.outlet, articleId: a.id, sourceUrl: a.url, text })
  if (left && right) {
    checked[ev.id] = [left.url, right.url, ...(checked[ev.id] || []).slice(0, 10)]
    if (viewLeft && viewRight) ev.views = { left: side(left, viewLeft), right: side(right, viewRight), issue }
    else delete ev.views
  }
  verifyViews(ev)
  count++
}
if (!count) throw Error('적용 가능한 AI 요약이 없습니다.')
feed.events.sort(
  (a, b) => (b.importance || 0) - (a.importance || 0) || (b.outletCount || 0) - (a.outletCount || 0),
)
feed.summarizedAt = now
saveJson(path, feed)
if (process.env.WITCHHUNT_WORK)
  saveJson(
    comparisonFile,
    Object.fromEntries(feed.events.filter((e) => checked[e.id]).map((e) => [e.id, checked[e.id]])),
  )
console.log(`AI 요약 적용 ${count}/${rows.length}건`)
