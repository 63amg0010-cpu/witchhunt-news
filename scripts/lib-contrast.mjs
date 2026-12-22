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
// 공통 사건 여부를 먼저 확인한 뒤 구체적인 취재 초점이 서로 다른 쌍을 우선한다.
export function angleBonus(a, b) {
  const angles = [
    /비용|요금|가격|재원|부담|예산/,
    /대상|가구|예외|혜택|피해/,
    /시행|절차|일정|시점|기한/,
    /우려|논란|비판|반발|부작용/,
    /취지|배경|효과|기대|찬성/,
  ]
  const distinct = (x, y) => angles.some((re) => re.test(x) && !re.test(y))
  return distinct(a, b) && distinct(b, a) ? 0.7 : 0
}
export function contrastPairs(event, checked = []) {
  const candidates = (event.articles || []).filter((a) => sourceKey(a.url) && a.outlet)
  const pairs = []
  for (const left of candidates.filter((a) => a.lean === 'prog')) {
    const x = score(event.title, left.title)
    if (x < 0.23) continue
    for (const right of candidates.filter((a) => a.lean === 'cons')) {
      if (left.outlet === right.outlet || sourceKey(left.url) === sourceKey(right.url)) continue
      if (Math.abs(Date.parse(left.publishedAt) - Date.parse(right.publishedAt)) > 36 * 3600000) continue
      const y = score(event.title, right.title),
        z = score(left.title, right.title)
      if (y < 0.23 || z < 0.28) continue
      if (checked.some((url, i) => i % 2 === 0 && url === left.url && checked[i + 1] === right.url)) continue
      pairs.push({ left, right, rank: x + y + 2 * z + angleBonus(left.title, right.title) })
    }
  }
  return pairs.sort((a, b) => b.rank - a.rank).map(({ left, right }) => ({ left, right }))
}
export function pickContrast(event) {
  return contrastPairs(event)[0] || {}
}
const clean = (s) => s.replace(/[^가-힣a-zA-Z0-9]/g, '')
export function distinctBodies(a, b) {
  const x = clean(a),
    y = clean(b)
  if (x === y) return false
  if (Math.min(x.length, y.length) < 100) return true
  const grams = (s) => new Set(Array.from({ length: s.length - 6 }, (_, i) => s.slice(i, i + 7)))
  const u = grams(x),
    v = grams(y)
  const shared = [...u].filter((g) => v.has(g)).length
  return shared / Math.min(u.size, v.size) < 0.86
}
export async function readContrast(pairs, get, counts) {
  let missing = false
  const cache = new Map()
  const read = (a) => {
    const key = sourceKey(a.url) || a
    if (!cache.has(key)) cache.set(key, get(a))
    return cache.get(key)
  }
  for (const [i, { left, right }] of pairs.slice(0, 3).entries()) {
    if (i && Number(process.env.WITCHHUNT_STEP_END) - Date.now() < 45000) break
    const [a, b] = await Promise.all([read(left), read(right)])
    if (!a.text || !b.text) {
      missing = true
      continue
    }
    if (!distinctBodies(a.text, b.text)) continue
    if (i) counts.alternatePairs++
    counts.viewPairs++
    return { left: a, right: b }
  }
  counts.contrastStats[missing ? 'missingBody' : 'sameBody']++
}
