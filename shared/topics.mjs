// 같은 주제를 다루더라도 후속 결정과 수치가 달라지면 별개로 남긴다.
const canonical = (s) =>
  (s || '')
    .toLowerCase()
    .replace(/\[(속보|종합|단독)[^\]]*\]/g, '')
    .replace(/한국은행/g, '한은')
    .replace(/미국/g, '미')
    .replace(/美/g, '미')
    .replace(/\s*지방\s*이전/g, '이전')
    .replace(/[^가-힣a-z0-9]/g, '')
const pairs = (s) => new Set(Array.from({ length: s.length - 1 }, (_, i) => s.slice(i, i + 2)))
export function differentOutcome(a, b) {
  for (const [x, y] of [
    ['부결', '가결'],
    ['유죄', '무죄'],
    ['상승', '하락'],
    ['타결', '결렬'],
    ['기각', '인용'],
    ['승인', '거부'],
  ]) {
    if ((a.includes(x) && b.includes(y)) || (a.includes(y) && b.includes(x))) {
      if (a.includes(x) !== b.includes(x) && a.includes(y) !== b.includes(y)) return true
    }
  }
  const measures = (s) =>
    s
      .replace(/(\d),(?=\d{3}\b)/g, '$1')
      .match(/\d+(?:\.\d+)?\s*(?:%|명|건|억원|만원|달러|포인트)/g)
      ?.map((t) => t.replace(/\s/g, '')) || []
  const xs = measures(a),
    ys = measures(b)
  return (
    xs.length === 1 &&
    ys.length === 1 &&
    xs[0] !== ys[0] &&
    xs[0].replace(/[\d.]/g, '') === ys[0].replace(/[\d.]/g, '')
  )
}
export function similarTitle(a, b, topic = false) {
  const x = canonical(a),
    y = canonical(b)
  if (!x || !y) return false
  if ((a.match(/\d+(?:[.,]\d+)?/g) || []).join() !== (b.match(/\d+(?:[.,]\d+)?/g) || []).join()) return false
  if (x === y) return true
  for (const term of [
    '취소',
    '철회',
    '무죄',
    '유죄',
    '확정',
    '부결',
    '가결',
    '승인',
    '거부',
    '기각',
    '인용',
    '상승',
    '하락',
    '타결',
    '결렬',
    '반대',
    '찬성',
    '사망',
    '선고',
  ]) {
    if (x.includes(term) !== y.includes(term)) return false
  }
  const p = pairs(x),
    q = pairs(y)
  const same = [...p].filter((t) => q.has(t)).length
  return (
    (same >= 7 && same / Math.max(p.size, q.size) >= 0.78) ||
    (topic &&
      ((x.slice(0, 7) === y.slice(0, 7) && same >= 6) ||
        (x.slice(0, 4) === y.slice(0, 4) &&
          /(?:이전|파업|수사|협상|인상|개편)$/.test(x.slice(0, 4)) &&
          /[?？]|왜|논란|어떻게|가나/.test(a) &&
          /[?？]|왜|논란|어떻게|가나/.test(b))))
  )
}
export function uniqueIssues(issues, now = Date.now()) {
  const out = []
  for (const item of issues) {
    if (item.createdAt && Date.parse(item.createdAt) < now - 3 * 86400000) continue
    if (
      out.some(
        (x) => (x.sourceUrl && x.sourceUrl === item.sourceUrl) || similarTitle(x.title, item.title, true),
      )
    )
      continue
    out.push(item)
  }
  return out.slice(0, 8)
}
