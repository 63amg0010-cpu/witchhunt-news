import { memory } from './lib-memory.mjs'
import { verifiedReader } from './lib-backup.mjs'
import { candidateOrder, duplicateSource, categoryCounts, minimum } from './lib-supply.mjs'
import { fromSource } from './lib-dates.mjs'
import { join } from 'node:path'
import { data, readJson, saveJson, comparisons } from './lib-files.mjs'
import { pickContrast, contrastPairs, readContrast } from './lib-contrast.mjs'
import { isPublishable } from './lib-quality.mjs'
import { articleBody, primaryBody } from './lib-article.mjs'

const feed = readJson(join(data, 'public', 'feed.json'))
const { priorities } = process.env.WITCHHUNT_WORK
  ? readJson(join(data, 'coverage-plan.json'))
  : { priorities: {} }
const prior = process.env.WITCHHUNT_WORK ? memory() : null
const stages = {}
const missing = candidateOrder(
  feed.events.filter((ev) => !isPublishable(ev)),
  categoryCounts(feed.events.filter(isPublishable)),
  priorities,
)
const revisit = feed.events
  .filter((e) => isPublishable(e) && priorities[e.id]?.revisit)
  .sort((a, b) => priorities[b.id].score - priorities[a.id].score)
  .slice(0, 2)
const checked = comparisons()
const compare = feed.events.filter((ev) => {
  if (revisit.includes(ev) || !isPublishable(ev) || ev.views) return false
  return contrastPairs(ev, checked[ev.id]).length > 0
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
  duplicateBodies: 0,
  alternatePairs: 0,
  viewPairs: 0,
}
const reserveRank = (e) =>
  priorities[e.id]?.headlines
    ? 3
    : priorities[e.id]?.backups
      ? 2
      : ['예측시장', '크립토'].includes(e.category)
        ? 1
        : 0
const queue = [
  ...missing.slice(0, limit),
  ...missing.slice(limit).sort((a, b) => reserveRank(b) - reserveRank(a)),
  ...compare,
]
if (
  missing.length >= limit &&
  feed.events.length - missing.length >= minimum + 4 &&
  compare.length &&
  !missing.slice(limit - 2, limit).some((e) => priorities[e.id]?.major)
) {
  const slots = Math.min(2, compare.length)
  queue.splice(limit - slots, 0, ...queue.splice(missing.length, slots))
}
queue.splice(Math.min(limit, queue.length), 0, ...revisit)
let repairs = 0
for (const ev of queue) {
  if (Date.now() >= Number(process.env.WITCHHUNT_STEP_END)) break
  const revisiting = revisit.includes(ev)
  const extra = !revisiting && out.length - repairs >= limit
  if (extra && isPublishable(ev)) continue
  if (
    extra &&
    (!process.env.WITCHHUNT_WORK ||
      reserve.length >= 8 ||
      Number(process.env.WITCHHUNT_STEP_END) - Date.now() < 85000)
  )
    break
  counts.bodyAttempts++
  const preferred = ev.articles.find((a) => a.url === priorities[ev.id]?.source)
  const read = verifiedReader(ev, articleBody, counts, prior)
  const skipped = counts.repeatSkipped || 0
  const before = counts.bodyMismatch || 0
  const primary = await primaryBody(ev, read, Date.now(), preferred)
  if (!primary) {
    stages[ev.id] =
      (counts.repeatSkipped || 0) > skipped
        ? 'repeat_held'
        : (counts.bodyMismatch || 0) > before
          ? 'body_mismatch'
          : 'body_missing'
    counts.bodyMisses++
    continue
  }
  if (revisiting && primary.sourceUrl !== preferred?.url) continue
  if ([...out, ...reserve].some((row) => duplicateSource(row, primary))) {
    stages[ev.id] = 'duplicate'
    counts.duplicateBodies++
    continue
  }
  if (primary.alternate) counts.alternates++
  const row = {
    editorialVersion: 4,
    major: !!priorities[ev.id]?.major,
    ...(revisiting ? { revisit: true } : {}),
    headlineTarget: !!priorities[ev.id]?.headlines,
    ...(preferred && primary.sourceUrl === preferred.url && priorities[ev.id]?.headlineFocus
      ? { headlineFocus: priorities[ev.id].headlineFocus }
      : {}),
    headlineSlots: [...(priorities[ev.id]?.slots || []), ...(priorities[ev.id]?.backups || [])],
    importance: ev.importance,
    id: ev.id,
    category: ev.category,
    title: ev.title,
    ...primary,
  }
  if (primary.alternate && !primary.followup) {
    row.eventTitle = ev.title
    row.title = primary.sourceTitle
  }
  if (primary.followup) {
    counts.followupsUsed++
    row.eventTitle = ev.title
    row.title = primary.sourceTitle
  }
  const pairs = contrastPairs(ev, checked[ev.id])
  if (!extra && pairs.length) {
    if (contrastStats.limit > 0) contrastStats.limit--
    const source = async (a) => {
      const text = await read(a.url, ev.id + '-' + a.lean)
      return {
        sourceUrl: a.url,
        lean: a.lean,
        outlet: a.outlet,
        title: a.title,
        text,
        ...fromSource(text, a.publishedAt),
      }
    }
    const views = await readContrast(pairs, source, counts)
    if (views) row.views = views
  }
  if (revisiting) repairs++
  if (revisiting || !isPublishable(ev) || row.views) {
    stages[ev.id] = extra ? 'reserve' : 'queued'
    ;(extra ? reserve : out).push(row)
  }
}
counts.headlineRepairs = repairs
if (process.env.WITCHHUNT_WORK) saveJson(join(data, 'body-stages.json'), stages)
saveJson(join(data, '_articles.json'), out)
if (process.env.WITCHHUNT_WORK) saveJson(join(data, 'article-reserve.json'), reserve)
if (process.env.WITCHHUNT_WORK) saveJson(join(data, 'body-counts.json'), counts)
console.log(`요약 필요 ${missing.length}건, 비교 보완 후보 ${compare.length}건, 본문 확보 ${out.length}건`)
