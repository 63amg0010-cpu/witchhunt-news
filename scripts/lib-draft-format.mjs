import { limits, updated } from './lib-copy.mjs'

// 보통 기사와 중요 기사 양쪽의 허용 범위에 드는 문장 수로 요청한다.
// 중요도를 억지로 조절하지 않아도 단신 1개, 중간 2개, 장문 3개로 쓸 수 있다.
export const targetCount = (row) => limits(row, 9).main[0]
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
        const article = object({
          headline: string,
          summary: { type: 'array', items: string, minItems: count, maxItems: count },
          background: string,
          importance: { type: 'integer' },
          category: string,
          ...(row.views ? { issue: string, viewLeft: string, viewRight: string } : {}),
        })
        return [row.id, { anyOf: [article, skip] }]
      }),
    ),
  )
}
