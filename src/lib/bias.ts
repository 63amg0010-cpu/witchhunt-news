// 편향 비교용 계산 모음 — 이 앱의 핵심(진영별 보도 비교)을 화면에 드러내는 데 쓴다.
import type { Lean, NewsEvent } from '../types'

export const LEAN_KO: Record<Lean, string> = { prog: '진보', center: '중도', cons: '보수' }

// 정치·사회·국제 밖의 뉴스는 진영별 보도 차이를 편향 경고로 해석하기 어렵다.
const PARTISAN_TILT_CATEGORIES: readonly NewsEvent['category'][] = ['정치', '사회', '국제'] as const

// 원문을 확인한 언론사를 한 곳당 한 번만 센다.
export function leanCounts(ev: NewsEvent) {
  const counts = { prog: 0, center: 0, cons: 0 }
  const seen = new Set<string>()
  for (const a of ev.articles) {
    if (seen.has(a.outlet)) continue
    seen.add(a.outlet)
    counts[a.lean]++
  }
  return counts
}

export function coverageLabel(ev: NewsEvent) {
  const { total } = displayBias(ev)
  return ev.outletCount > total ? '보도 ' + ev.outletCount + '곳 중 ' + total + '곳 분류' : total + '개 언론사 보도'
}

// 카드와 상세 화면에 표시하는 언론사 수·비율을 하나의 계산 결과로 맞춘다.
export function displayBias(ev: NewsEvent): {
  counts: { prog: number; center: number; cons: number }
  total: number
  pct: { prog: number; center: number; cons: number }
} {
  const counts = leanCounts(ev)
  const total = counts.prog + counts.center + counts.cons
  const pct = { prog: 0, center: 0, cons: 0 }
  if (total === 0) return { counts, total, pct }

  const keys = ['prog', 'center', 'cons'] as const
  const raw = { prog: 0, center: 0, cons: 0 }
  for (const k of keys) {
    if (counts[k] === 0) continue
    raw[k] = (counts[k] / total) * 100
    pct[k] = Math.floor(raw[k])
  }

  // 최대잔여법: 표본에 있는 진영만 대상으로 합계가 정확히 100이 되게 한다.
  let remainder = 100 - (pct.prog + pct.center + pct.cons)
  const order = keys
    .filter((k) => counts[k] > 0)
    .sort((a, b) => raw[b] - Math.floor(raw[b]) - (raw[a] - Math.floor(raw[a])))
  for (const k of order) {
    if (remainder <= 0) break
    pct[k]++
    remainder--
  }

  return { counts, total, pct }
}

// 사건에 붙일 편향 뱃지.
//  - 'tilt'      : 한쪽 진영(진보/보수)에 양쪽 중 75% 이상 쏠림 (강한 경고)
//  - 'blindspot' : 한쪽 진영이 수집 결과에 없음 (놓치기 쉬운 반대편 시각)
//  - null        : 비교적 균형
export interface BiasBadge {
  kind: 'tilt' | 'blindspot'
  text: string
  lean: Lean // 강조 색에 쓸 진영
}
// 진영 쏠림 판정 — 앱에서 직접 계산(빌드 없이 기준 조정 가능).
// 한국 언론은 중도(통신사)가 많아 '전체의 60%' 기준으론 거의 안 잡힌다.
// 그래서 진보↔보수 사이의 불균형을 본다.
//  - kind 'blindspot' : 한쪽 진영이 3곳+ 보도했는데 반대편은 0곳 → 'lean'은 빠진(반대) 진영
//  - kind 'tilt'      : 양쪽 다 있지만 한쪽이 진영 보도의 75% 이상 → 'lean'은 쏠린 진영
export function partisanTilt(ev: NewsEvent): { lean: 'prog' | 'cons'; kind: 'tilt' | 'blindspot' } | null {
  if (!PARTISAN_TILT_CATEGORIES.includes(ev.category)) return null
  const c = leanCounts(ev)
  const partisan = c.prog + c.cons
  if (partisan < 3) return null
  // 1) 한쪽이 3곳+ 보도, 반대편 0곳 → 반대편 시각이 빠짐. lean = '빠진' 진영
  if (c.cons === 0 && c.prog >= 3) return { lean: 'cons', kind: 'blindspot' }
  if (c.prog === 0 && c.cons >= 3) return { lean: 'prog', kind: 'blindspot' }
  // 2) 양쪽 다 있어도 한쪽이 진영 보도의 75% 이상 → 쏠림. lean = '쏠린' 진영
  if (partisan >= 4) {
    if (c.prog / partisan >= 0.75) return { lean: 'prog', kind: 'tilt' }
    if (c.cons / partisan >= 0.75) return { lean: 'cons', kind: 'tilt' }
  }
  return null
}

export function biasBadge(ev: NewsEvent): BiasBadge | null {
  const t = partisanTilt(ev)
  if (!t) return null
  const text = t.kind === 'blindspot' ? `${LEAN_KO[t.lean]} 보도 미확인` : `${LEAN_KO[t.lean]} 쏠림`
  return { kind: t.kind, text, lean: t.lean }
}

// 홈 상단 "오늘의 편향 브리핑"용 집계
export function feedBiasSummary(events: NewsEvent[]) {
  const totals = { prog: 0, center: 0, cons: 0 }
  let tilted = 0
  let blindspot = 0
  for (const ev of events) {
    const t = partisanTilt(ev)
    if (t?.kind === 'tilt') tilted++
    if (t?.kind === 'blindspot') blindspot++
    const c = leanCounts(ev)
    totals.prog += c.prog
    totals.center += c.center
    totals.cons += c.cons
  }
  const sum = totals.prog + totals.center + totals.cons || 1
  const pct = {
    prog: Math.round((totals.prog / sum) * 100),
    cons: Math.round((totals.cons / sum) * 100),
  }
  return {
    total: events.length,
    tilted, // 쏠린 사건 수
    blindspot, // 한쪽만 보도한 사건 수
    totals,
    pct: { prog: pct.prog, center: 100 - pct.prog - pct.cons, cons: pct.cons },
  }
}
