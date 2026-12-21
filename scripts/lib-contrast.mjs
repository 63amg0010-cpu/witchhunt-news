import { unrelated } from '../shared/story.mjs'
import { differentOutcome } from '../shared/topics.mjs'
import { sourceKey } from '../shared/feed.mjs'

// 서로 다른 취재원을 다룬 기사가 섞일 때 첫 번째 매체끼리 임의로 짝짓지 않는다.
const parts = (s) => {
  const t = (s || '')
    .toLowerCase()
    .replace(/\[[^\]]{0,12}\]/g, '')
    .replace(/[^가-힣a-z0-9]/g, '')
  return new Set(Array.from({ length: Math.max(0, t.length - 1) }, (_, i) => t.slice(i, i + 2)))
}
function score(a, b) {
  if (!a || !b || unrelated(a, b) || differentOutcome(a, b)) return 0
  const x = parts(a),
    y = parts(b)
  const common = [...x].filter((t) => y.has(t)).length
  return common >= 4 ? common / Math.min(x.size, y.size) : 0
}
export function pickContrast(event) {
  const candidates = (event.articles || []).filter((a) => sourceKey(a.url) && a.outlet)
  let best = 0,
    pair = {}
  for (const left of candidates.filter((a) => a.lean === 'prog')) {
    const x = score(event.title, left.title)
    if (x < 0.23) continue
    for (const right of candidates.filter((a) => a.lean === 'cons')) {
      if (left.outlet === right.outlet || sourceKey(left.url) === sourceKey(right.url)) continue
      if (Math.abs(Date.parse(left.publishedAt) - Date.parse(right.publishedAt)) > 36 * 3600000) continue
      const y = score(event.title, right.title),
        z = score(left.title, right.title)
      if (y < 0.23 || z < 0.28) continue
      if (x + y + 2 * z > best) {
        best = x + y + 2 * z
        pair = { left, right }
      }
    }
  }
  return pair
}
