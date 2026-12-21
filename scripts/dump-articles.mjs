import { prioritize, categoryCounts, minimum } from './lib-supply.mjs'
import { fromSource } from './lib-dates.mjs'
import { join } from 'node:path'
import { data, readJson, saveJson, comparisons } from './lib-files.mjs'
import { pickContrast } from './lib-contrast.mjs'
import { isPublishable } from './lib-quality.mjs'
import { articleBody, primaryBody } from './lib-article.mjs'

const feed = readJson(join(data, 'public', 'feed.json'))
const missing = prioritize(
  feed.events.filter((ev) => !isPublishable(ev)),
  categoryCounts(feed.events.filter(isPublishable)),
).sort((a, b) => Number(!!b.summarySourceUrl) - Number(!!a.summarySourceUrl))
const checked = comparisons()
const compare = feed.events.filter((ev) => {
  if (!isPublishable(ev) || ev.views) return false
  const { left, right } = pickContrast(ev)
  return left && right && (checked[ev.id]?.[0] !== left.url || checked[ev.id]?.[1] !== right.url)
})
// 정상 회차는 기존 20건 한도 유지. 요약이 거의 없으면 복구에 필요한 여유분을 둔다.
const limit = process.env.WITCHHUNT_WORK && feed.events.length - missing.length < minimum ? 26 : 20
const reserve = []
const out = []
const contrastStats = { noPair: 0, alreadyChecked: 0, limit: 0, missingBody: 0, sameBody: 0 }
for (const ev of feed.events) {
  if (ev.views) continue
  if (!pickContrast(ev).left) contrastStats.noPair++
  else if (isPublishable(ev) && !compare.includes(ev)) contrastStats.alreadyChecked++
  else contrastStats.limit++
}
const counts = {
  contrastStats,
  followupsUsed: 0,
  bodyAttempts: 0,
  bodyMisses: 0,
  alternates: 0,
  viewPairs: 0,
}
for (const ev of [...missing, ...compare]) {
  if (Date.now() >= Number(process.env.WITCHHUNT_STEP_END)) break
  const extra = out.length >= limit
  if (
    extra &&
    (!process.env.WITCHHUNT_WORK ||
      reserve.length >= 8 ||
      isPublishable(ev) ||
      Number(process.env.WITCHHUNT_STEP_END) - Date.now() < 85000)
  )
    break
  counts.bodyAttempts++
  const primary = await primaryBody(ev)
  if (!primary) {
    counts.bodyMisses++
    continue
  }
  if (primary.alternate) counts.alternates++
  const row = { editorialVersion: 3, id: ev.id, category: ev.category, title: ev.title, ...primary }
  if (primary.followup) {
    counts.followupsUsed++
    row.eventTitle = ev.title
    row.title = primary.sourceTitle
  }
  const { left, right } = pickContrast(ev)
  if (!extra && left && right) {
    contrastStats.limit--
    const source = async (a) => {
      const text = await articleBody(a.url, ev.id + '-' + a.lean)
      return {
        sourceUrl: a.url,
        lean: a.lean,
        outlet: a.outlet,
        title: a.title,
        text,
        ...fromSource(text, a.publishedAt),
      }
    }
    const pair = await Promise.all([source(left), source(right)])
    const views = { left: pair[0], right: pair[1] }
    if (views.left.text && views.right.text && views.left.text !== views.right.text) {
      row.views = views
      counts.viewPairs++
    } else if (!views.left.text || !views.right.text) contrastStats.missingBody++
    else contrastStats.sameBody++
  }
  if (!isPublishable(ev) || row.views) (extra ? reserve : out).push(row)
}
saveJson(join(data, '_articles.json'), out)
if (process.env.WITCHHUNT_WORK) saveJson(join(data, 'article-reserve.json'), reserve)
if (process.env.WITCHHUNT_WORK) saveJson(join(data, 'body-counts.json'), counts)
console.log(`요약 필요 ${missing.length}건, 비교 보완 후보 ${compare.length}건, 본문 확보 ${out.length}건`)
