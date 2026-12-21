import { limits, updated } from './lib-copy.mjs'

// 버전 4는 기사별 권장 분량과 허용 범위를 사용한다. 이전 검수 기록도 읽을 수 있게 한다.
export const targetCount = (row) => limits(row, 9).goal ?? limits(row, 9).main[0]
export const structural = new Set([
  'summary_type',
  'summary_invalid',
  'summary_end',
  'summary_short',
  'summary_long',
  'background_type',
  'background_invalid',
  'background_end',
  'background_short',
  'background_long',
])
const object = (properties) => ({
  type: 'object',
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
})
const string = { type: 'string' }
export function draftSchema(rows) {
  if (!rows.length || !rows.every((row) => updated(row) && row.id && !row.eventId)) return
  const skip = object({ skip: { type: 'string', enum: ['insufficient', 'mismatch', 'uncertain'] } })
  return object(
    Object.fromEntries(
      rows.map((row) => {
        const count = targetCount(row)
        const { main, bg } = limits(row, 9)
        const wide = row.editorialVersion === 4
        const article = object({
          headline: string,
          summary: {
            type: 'array',
            items: string,
            minItems: wide ? main[0] : count,
            maxItems: wide ? main[1] : count,
          },
          background: wide ? { type: 'array', items: string, minItems: bg[0], maxItems: bg[1] } : string,
          importance: { type: 'integer' },
          category: string,
          ...(row.views ? { issue: string, viewLeft: string, viewRight: string } : {}),
        })
        return [row.id, { anyOf: [article, skip] }]
      }),
    ),
  )
}
