import { staleQuote } from './lib-closing.mjs'
import { isPublishable } from './lib-quality.mjs'
import { readerProblems } from './lib-reader.mjs'
import { followups, unrelated } from '../shared/story.mjs'
import { sourceKey } from '../shared/feed.mjs'

export function needsRewrite(event) {
  if (!isPublishable(event)) return false
  return staleQuote(event) || followups(event).length > 0 || readerProblems(null, event).size > 0
}
export function hold(event) {
  for (const k of ['background', 'views', 'summarizedAt', 'reviewVersion', 'life', 'related']) delete event[k]
}
// 발행 대상 전체를 실제 저장된 제목·요약·배경 기준으로 확인한다. 새 기사는 작성 근거도 대조한다.
export function inspectEdition(feed, rows, proof) {
  const sources = new Map(rows.map((row) => [row.id, row]))
  const findings = []
  let checked = 0
  for (const e of feed.events) {
    if (!isPublishable(e)) continue
    checked++
    const fresh = !!feed.summarizedAt && feed.summarizedAt === e.summarizedAt
    const row = fresh ? sources.get(e.id) : null
    const reasons = new Set(readerProblems(row, e).values())
    if (e.reviewVersion !== 2) reasons.add('verdict')
    if (fresh) {
      const original = sourceKey(row?.sourceUrl)
      const listed =
        original &&
        (original === sourceKey(e._repUrl || e.imageSourceUrl) ||
          e.articles.some((a) => sourceKey(a.url) === original && a.title === row.sourceTitle))
      if (!row || !listed || row.sourceUrl !== e.summarySourceUrl) reasons.add('mismatch')
      const approved = proof?.[e.id]
      if (
        !approved ||
        approved.headline !== e.title ||
        approved.summary !== e.summary ||
        approved.background !== e.background
      )
        reasons.add('verdict')
    }
    if (staleQuote(e) || followups(e).length) reasons.add('outdated')
    if (e.articles.some((a) => unrelated(e.title, a.title))) reasons.add('mismatch')
    if (reasons.size) findings.push({ event: e, fresh, reasons: [...reasons] })
  }
  return { checked, findings }
}
