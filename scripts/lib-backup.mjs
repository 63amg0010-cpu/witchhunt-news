import { sourceKey } from '../shared/feed.mjs'
import { bodyFits, affinity, conflict, clues } from '../shared/identity.mjs'
import { followups, confirmsFollowup, unrelated } from '../shared/story.mjs'
import { differentOutcome } from '../shared/topics.mjs'
import { fromSource } from './lib-dates.mjs'
import { articleBody } from './lib-article.mjs'
import { duplicateSource } from './lib-supply.mjs'
import { distinctBodies } from './lib-contrast.mjs'

// 대표 본문도 다른 기사·홈 화면으로 바뀔 수 있으므로 본문과 제목을 대조한다.
export function verifiedReader(e, get = articleBody, counters = {}, prior) {
  const articles = [...e.articles, ...(e.history || [])]
  return async (url, id) => {
    const a = articles.find((x) => sourceKey(x.url) === sourceKey(url))
    if (!a || unrelated(e.title, a.title)) return ''
    const text = await get(url, id)
    if (!text) return ''
    if (prior?.blocked(url, e.title, text)) {
      counters.repeatSkipped = (counters.repeatSkipped || 0) + 1
      return ''
    }
    const lead = text.split(/(?<=[.!?])\s+/)[0].slice(0, 160)
    if (
      conflict(a.title, lead) ||
      conflict(e.title, lead) ||
      (!bodyFits(a.title, text) && !bodyFits(e.title, text))
    ) {
      counters.bodyMismatch = (counters.bodyMismatch || 0) + 1
      return ''
    }
    if (
      url !== e.summarySourceUrl &&
      a.title !== e.title &&
      ((!affinity(e.title, a.title) && !bodyFits(e.title, text)) ||
        (clues(a.title).size >= 3 && !bodyFits(a.title, text)) ||
        (clues(e.title).size >= 3 && !bodyFits(e.title, text) && affinity(e.title, a.title) < 6))
    ) {
      counters.bodyMismatch = (counters.bodyMismatch || 0) + 1
      return ''
    }
    return text
  }
}

// 다른 매체의 새 본문을 확보했을 때만 새로 작성한다. 기존 근거와 초안은 섞지 않는다.
export function sourceSwitcher(events, rows, report, get = articleBody, prior) {
  const byId = new Map(events.map((e) => [e.id, e]))
  const tried = new Set()
  return async (row, deadline, reason) => {
    const e = byId.get(row.id)
    if (!e || tried.has(row.id) || tried.size >= 6 || row.revisit || row.closing) return
    tried.add(row.id)
    const original = [...e.articles, ...(e.history || [])].find(
      (a) => sourceKey(a.url) === sourceKey(row.sourceUrl),
    )
    if (!original) return
    // 사건 불일치로 거절된 원문과 닮은 기사를 다시 고르지 않는다.
    const anchor = reason === 'mismatch' ? e.title : original.title
    const reader = verifiedReader(e, get, report, prior)
    const choices = (row.followup ? followups(e) : e.articles)
      .filter(
        (a) =>
          a.outlet !== original.outlet &&
          sourceKey(a.url) !== sourceKey(row.sourceUrl) &&
          !rows.some((other) => sourceKey(other.sourceUrl) === sourceKey(a.url)) &&
          !differentOutcome(e.title, a.title) &&
          !unrelated(e.title, a.title) &&
          !differentOutcome(anchor, a.title) &&
          !unrelated(anchor, a.title) &&
          affinity(anchor, a.title) > 0 &&
          Math.abs(Date.parse(original.publishedAt) - Date.parse(a.publishedAt)) <= 36 * 3600000,
      )
      .sort((a, b) => affinity(anchor, b.title) - affinity(anchor, a.title))
    for (const a of choices.slice(0, 2)) {
      if (deadline - Date.now() < 90000) break
      const text = await reader(a.url, row.id)
      if (!text || text.length < 200 || !distinctBodies(text, row.text) || !bodyFits(e.title, text)) continue
      if (row.followup && !confirmsFollowup(e, text)) continue
      const next = {
        ...row,
        title: a.title,
        eventTitle: e.title,
        sourceTitle: a.title,
        sourceUrl: a.url,
        alternate: true,
        text,
        ...fromSource(text, a.publishedAt),
      }
      delete next.views
      delete next.headlineFocus
      if (rows.some((other) => other !== row && duplicateSource(other, next))) continue
      report.sourceSwitches = (report.sourceSwitches || 0) + 1
      return next
    }
  }
}
