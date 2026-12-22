import { createHash } from 'node:crypto'
import { sourceKey } from '../shared/feed.mjs'
import { outlets, outletFromUrl } from '../shared/outlets.mjs'
import { code } from './lib-diagnostics.mjs'
export function fingerprint(url) {
  const key = sourceKey(url)
  return key ? createHash('sha256').update(key).digest('hex').slice(0, 16) : undefined
}
export function sourceInfo(row) {
  if (!sourceKey(row?.sourceUrl)) return {}
  return {
    ref: fingerprint(row.sourceUrl),
    outlet: outletFromUrl(row.sourceUrl)?.name,
    category: row.category,
    chars: (row.text || row.mainText || '').length,
    alternate: row.alternate === true,
    followup: row.followup === true,
    headlineTarget: row.headlineTarget === true,
  }
}
// 원본 진단 객체를 그대로 복사하지 않는다. 발행본에서 주소가 일치할 때만 조회하는 컴퓨터에서 제목을 붙인다.
export function articleChecks(diagnostics, categories) {
  const result = []
  for (const kind of ['summaries', 'issues']) {
    const items = diagnostics?.[kind]
    if (!Array.isArray(items)) continue
    for (const item of items.slice(0, 60)) {
      if (!item?.ref || !Number.isSafeInteger(item?.position) || item.position < 0 || item.position > 120)
        continue
      const entry = {
        kind,
        position: item.position,
        reasons: (item.reasons || []).slice(-6).map((v) => (typeof v === 'string' ? code(v) : 'unknown')),
      }
      if (!entry.reasons.length) entry.reasons.push('skipped')
      if (typeof item.ref === 'string' && /^[a-f0-9]{16}$/.test(item.ref)) entry.ref = item.ref
      if (outlets.has(item.outlet)) entry.outlet = item.outlet
      if (categories.includes(item.category)) entry.category = item.category
      if (Number.isSafeInteger(item.chars) && item.chars > 0) entry.chars = item.chars
      for (const key of ['switched', 'alternate', 'followup', 'headlineTarget'])
        if (item[key] === true) entry[key] = true
      const fields = item.fields?.at(-1)
      if (Array.isArray(fields))
        entry.fields = fields
          .filter(
            (v) =>
              typeof v === 'string' &&
              /^(?:headline|title|summary|background|oneLine|whatHappened|meaning|impact|watch|terms|intents)\.\d{1,2}$/.test(
                v,
              ),
          )
          .slice(0, 12)
      result.push(entry)
    }
  }
  return result
}
