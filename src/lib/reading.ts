import type { Article, NewsEvent } from '../types'
import { sourceKey } from '../../shared/feed.mjs'
import { eventRegion } from './region'

export const allReports = (event: NewsEvent) => [...event.articles, ...(event.history ?? [])]
export const reportTime = (a: Article) => Date.parse(a.publishedAt ?? '') || 0

export function otherSide(articles: Article[], current: Article) {
  const opposite = current.lean === 'cons' ? 'prog' : 'cons'
  return articles.filter((a) => a.lean !== current.lean && (current.lean === 'center' || a.lean === opposite))
}

function normalized(text: string) {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^가-힣a-z0-9一-鿿]/g, '')
}

export function filterNews(events: NewsEvent[], category: string, region: string, query: string) {
  const terms = query.trim().split(/\s+/).map(normalized).filter(Boolean)
  return events.filter((e) => {
    if (category !== '주요 사건' && category !== e.category) return false
    if (category === '국제' && region !== '전체' && eventRegion(e) !== region) return false
    if (!terms.length) return !query.trim()
    const fields = [
      e.title,
      e.summary,
      e.background,
      e.category,
      e.views?.issue,
      ...allReports(e).flatMap((a) => [a.outlet, a.title]),
    ]
      .filter(Boolean)
      .map((s) => normalized(s!))
    return terms.every((t) => fields.some((field) => field.includes(t)))
  })
}

const savedKey = 'witchhunt.saved.v1'
export function readSaved(): NewsEvent[] {
  try {
    const data = JSON.parse(localStorage.getItem(savedKey) || '[]')
    return Array.isArray(data) ? data.filter((e) => e?.id && Array.isArray(e.articles)) : []
  } catch {
    return []
  }
}

export function writeSaved(saved: NewsEvent[]) {
  try {
    localStorage.setItem(savedKey, JSON.stringify(saved))
    return true
  } catch {
    return false
  }
}

export function savedStatus(saved: NewsEvent[], events: NewsEvent[]) {
  return saved.map((snapshot) => {
    const known = new Set(allReports(snapshot).map((a) => sourceKey(a.url)))
    const current =
      events.find((e) => e.id === snapshot.id) ??
      events.find((e) => allReports(e).filter((a) => known.has(sourceKey(a.url))).length >= 2)
    const latest = Math.max(0, ...allReports(snapshot).map(reportTime))
    const updates = current
      ? allReports(current)
          .filter((a) => !known.has(sourceKey(a.url)) && reportTime(a) > latest)
          .sort((a, b) => reportTime(b) - reportTime(a))
      : []
    return { snapshot, event: current ?? snapshot, archived: !current, updates }
  })
}

// 해설이 없을 땐 실제 제목만 병기한다. 다른 성향을 찾을 수 없는 사건에 대립 구도를 붙이지 않는다.
export function comparisonCards(event: NewsEvent) {
  if (event.views) return [event.views.left, event.views.right]
  const left = event.articles.find((a) => a.lean === 'prog') ?? event.articles[0]
  if (!left) return []
  const right = otherSide(event.articles, left)[0] ?? event.articles.find((a) => a.lean !== left.lean)
  if (!right) return []
  return [left, right].map((a) => ({ lean: a.lean, outlet: a.outlet, articleId: a.id, text: a.title }))
}
