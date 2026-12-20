import { fromSource } from './lib-dates.mjs'
import { join } from 'node:path'
import { data, readJson, saveJson, comparisons } from './lib-files.mjs'
import { pickContrast } from './lib-contrast.mjs'
import { isPublishable } from './lib-quality.mjs'
import { articleBody, primaryBody } from './lib-article.mjs'

const feed = readJson(join(data, 'public', 'feed.json'))
const missing = feed.events.filter((ev) => !isPublishable(ev))
const checked = comparisons()
const compare = feed.events.filter((ev) => {
  if (!isPublishable(ev) || ev.views) return false
  const { left, right } = pickContrast(ev)
  return left && right && (checked[ev.id]?.[0] !== left.url || checked[ev.id]?.[1] !== right.url)
})
// 정상 회차는 기존 20건 한도 유지. 요약이 거의 없으면 복구에 필요한 여유분을 둔다.
const limit = process.env.WITCHHUNT_WORK && feed.events.length - missing.length < 20 ? 26 : 20
const out = []
const counts = { bodyAttempts: 0, bodyMisses: 0, alternates: 0, viewPairs: 0 }
for (const ev of [...missing, ...compare]) {
  if (out.length >= limit || Date.now() >= Number(process.env.WITCHHUNT_STEP_END)) break
  counts.bodyAttempts++
  const primary = await primaryBody(ev)
  if (!primary) {
    counts.bodyMisses++
    continue
  }
  if (primary.alternate) counts.alternates++
  const row = { editorialVersion: 3, id: ev.id, category: ev.category, title: ev.title, ...primary }
  const { left, right } = pickContrast(ev)
  if (left && right) {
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
    }
  }
  if (!isPublishable(ev) || row.views) out.push(row)
}
saveJson(join(data, '_articles.json'), out)
if (process.env.WITCHHUNT_WORK) saveJson(join(data, 'body-counts.json'), counts)
console.log(`요약 필요 ${missing.length}건, 비교 보완 후보 ${compare.length}건, 본문 확보 ${out.length}건`)
