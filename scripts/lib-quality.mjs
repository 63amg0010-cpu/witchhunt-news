import { resolveDates, formatDates } from './lib-dates.mjs'
import { updated } from './lib-copy.mjs'
// 생성 직후와 배포 직전에 동일한 기준을 쓴다.
const categories = new Set(['정치', '경제', '사회', '국제', '주식', '크립토', '예측시장'])
export function decodeEntities(text) {
  const names = {
    quot: '"',
    apos: "'",
    lt: '<',
    gt: '>',
    nbsp: ' ',
    amp: '&',
    middot: '·',
    hellip: '…',
    ldquo: '“',
    rdquo: '”',
    lsquo: '‘',
    rsquo: '’',
    ndash: '–',
    mdash: '—',
  }
  return text
    .replace(/&amp;(?=(?:hellip|middot|ldquo|rdquo|lsquo|rsquo|quot|nbsp|amp|#\d+);)/gi, '&')
    .replace(/(?:&)?hellip;/gi, '…')
    .replace(/[\u200B\uFEFF]/g, '')
    .replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (token, name) => {
      if (!name.startsWith('#')) return Object.hasOwn(names, name) ? names[name] : token
      const n = name[1].toLowerCase() === 'x' ? parseInt(name.slice(2), 16) : Number(name.slice(1))
      return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '�'
    })
}
function clean(value) {
  if (typeof value !== 'string') return ''
  const t = decodeEntities(value).trim().replace(/\s+/g, ' ')
  return !t || t.length > 4000 || /�|\?{3}|<[^>]+>|&(?:#x?[\da-f]+|[a-z]+);/i.test(t) ? '' : t
}
function korean(s) {
  const questions = (s.match(/\?/g) || []).length
  return /[가-힣]/.test(s) && !(questions >= 3 && questions > s.length * 0.15)
}
export function summaryBroken(ev) {
  const s = clean(ev.summary)
  return !korean(s) || !/[.!?]$/.test(s) || /(?:\.\.\.|…|⋯)[.!?]?$/.test(s) || s !== ev.summary
}
export const editorialNoise =
  /(?:제공된|제공받은|주어진|제공)\s*(?:자료|기사|본문|원문|텍스트|내용|정보|뉴스)|(?:본문|원문)(?:만으로|에서는|에는|을 참고)|(?:자료|정보)가 부족|(?:AI|인공지능)로서|무단\s*전재|기자\s*프로필|구독자 전용|프리미엄 콘텐츠|기사\s*제보|내안의\s*AI\s*본성\s*분석|(?:▶|☞)\s*(?:추천|관련)\s*(?:뉴스|기사)|(?:함께\s*읽으면\s*좋은|많이\s*본)\s*(?:뉴스|기사)/i
export function isPublishable(ev) {
  const b = clean(ev.background)
  return (
    !summaryBroken(ev) &&
    b === ev.background &&
    korean(b) &&
    !summaryBroken({ summary: b }) &&
    b !== ev.summary &&
    !editorialNoise.test(ev.summary + ' ' + b) &&
    Number.isInteger(ev.importance) &&
    ev.importance >= 1 &&
    ev.importance <= 10 &&
    categories.has(ev.category)
  )
}
export function validateResult(row, value, fail = () => null) {
  if (value === undefined) return fail('missing')
  if (value && Object.hasOwn(value, 'skip'))
    return fail(['insufficient', 'mismatch', 'uncertain'].includes(value.skip) ? value.skip : 'format')
  const prepared = (v, dates = row.eventId && row.otherText ? {} : row.dates) =>
    updated(row) ? formatDates(resolveDates(clean(v), dates)) : clean(v)
  if (!value || typeof value !== 'object' || Array.isArray(value)) return fail('fields')
  const category = value.category ?? row.category
  if (!categories.has(category)) return fail('fields')
  if (row.eventId) {
    if (row.eventId !== value.eventId || !row.mainText) return fail('fields')
    const issue = { eventId: row.eventId, category: row.category }
    for (const key of ['title', 'oneLine', 'whatHappened', 'meaning', 'impact', 'watch']) {
      issue[key] = prepared(value[key])
      if (!korean(issue[key])) return fail('fields')
    }
    for (const [key, a, b] of [
      ['terms', 'word', 'desc'],
      ['intents', 'label', 'text'],
    ]) {
      const list = value[key] ?? (key === 'terms' ? [] : null)
      if (!Array.isArray(list) || (key === 'terms' ? list.length > 3 : !list.length)) return fail(key)
      issue[key] = list.map((x) => ({ [a]: prepared(x?.[a]), [b]: prepared(x?.[b]) }))
      if (issue[key].some((x) => !x[a] || !korean(x[b]))) return fail(key)
    }
    return issue
  }
  // 문장 배열과 이전 문자열을 같은 저장 형식으로 통일한다. 잘린 항목은 건너뛰지 않는다.
  const fields = {}
  for (const key of ['summary', 'background']) {
    const raw = value[key]
    if (!updated(row)) {
      fields[key] = prepared(raw)
      continue
    }
    const lines = Array.isArray(raw) ? raw : [raw]
    if (!lines.length || lines.length > 10 || lines.some((x) => typeof x !== 'string' || !x.trim()))
      return fail(key + '_type')
    const normalized = []
    for (const line of lines) {
      const text = prepared(line)
        .replace(/。/g, '.')
        .replace(/다\.(?=[가-힣])/g, '다. ')
      if (!korean(text) || /(?:\.\.\.|…|⋯)[.!?]?$/.test(text)) return fail(key + '_invalid')
      if (!/[.!?]$/.test(text)) return fail(key + '_end')
      normalized.push(text)
    }
    fields[key] = normalized.join(' ')
  }
  const result = {
    ...fields,
    importance: value.importance,
    category,
  }
  if (updated(row)) result.headline = prepared(value.headline)
  if (editorialNoise.test(result.summary + ' ' + result.background)) return fail('noise', result)
  if (summaryBroken(result)) return fail('summary')
  if (summaryBroken({ summary: result.background })) return fail('background')
  if (result.background === result.summary) return fail('repeat')
  if (!row.text || !isPublishable(result)) return fail('fields')
  if (
    row.views?.left?.text &&
    row.views?.right?.text &&
    korean(clean(value.viewLeft)) &&
    korean(clean(value.viewRight))
  ) {
    result.viewLeft = prepared(value.viewLeft, row.views.left.dates || {})
    result.viewRight = prepared(value.viewRight, row.views.right.dates || {})
    if (korean(clean(value.issue))) result.issue = clean(value.issue)
  }
  return result
}

export function parseResults(raw, rows, issues, onFailure = () => {}) {
  const parsed = JSON.parse(
    raw
      .trim()
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/, ''),
  )
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) !== issues)
    throw Error('AI 결과 형식 오류')
  const accepted = new Map()
  for (const row of rows) {
    const id = issues ? row.eventId : row.id
    if (issues && parsed.filter((x) => x?.eventId === id).length > 1) {
      onFailure(id, 'format')
      continue
    }
    const value = issues ? parsed.find((x) => x?.eventId === id) : parsed[id]
    const result = validateResult(row, value, (reason, copy) => {
      onFailure(id, reason, copy)
      return null
    })
    if (result) accepted.set(id, result)
  }
  return accepted
}
