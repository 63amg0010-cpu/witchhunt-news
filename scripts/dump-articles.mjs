import { join } from 'node:path'
import { data, readJson, saveJson, comparisons } from './lib-files.mjs'
import { pickContrast } from './lib-contrast.mjs'
import { isPublishable } from './lib-quality.mjs'
import { articleBody } from './lib-article.mjs'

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
for (const ev of [...missing, ...compare]) {
  if (out.length >= limit) break
  const sourceUrl = ev._repUrl || ev.imageSourceUrl
  const text = await articleBody(sourceUrl, ev.id)
  if (!text) continue
  const row = { id: ev.id, category: ev.category, title: ev.title, sourceUrl, text }
  const { left, right } = pickContrast(ev)
  if (left && right) {
    const source = async (a) => ({
      sourceUrl: a.url,
      lean: a.lean,
      outlet: a.outlet,
      title: a.title,
      text: await articleBody(a.url, ev.id + '-' + a.lean),
    })
    const views = { left: await source(left), right: await source(right) }
    if (views.left.text && views.right.text) row.views = views
  }
  if (!isPublishable(ev) || row.views) out.push(row)
}
saveJson(join(data, '_articles.json'), out)
console.log(`요약 필요 ${missing.length}건, 비교 보완 후보 ${compare.length}건, 본문 확보 ${out.length}건`)
