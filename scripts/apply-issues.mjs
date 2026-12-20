import { reviewedRows } from './lib-ai.mjs'
import { uniqueIssues } from '../shared/topics.mjs'
import { sourceMatches } from './lib-article.mjs'
// =====================================================================
// AI가 쓴 이슈 해설(_issue_out.json)을 public/issues.json에 합친다.
//   - 새 해설은 앞에, 기존 해설은 뒤에 (최신순)
//   - 오래된 해설(3일 초과)은 자동 정리, 최대 8건 유지
//   - AI가 한글을 '?'로 깨서 저장한 경우는 적용하지 않는다(안전망)
// =====================================================================
import { readFileSync, existsSync } from 'node:fs'
import { data as ROOT, repo, readJson, saveJson } from './lib-files.mjs'
import { parseResults, isPublishable } from './lib-quality.mjs'
import { linkedEvent, issueSource } from '../shared/feed.mjs'
import { join } from 'node:path'

// 해설 썸네일 우선순위:
//   ① issue-images.json에 직접 지정한 그림(코덱스로 만든 일러스트) — 언론사 사진이 글씨
//      스크린샷이거나 없을 때 쓰려고 사람이 지정해둔 것
//   ② 연결된 사건의 대표 사진(추가 수집 없음)
let manualImages = {}
try {
  manualImages = JSON.parse(readFileSync(join(repo, 'scripts', 'issue-images.json'), 'utf8'))
} catch {
  /* 없으면 무시 */
}

const feedImages = {}
const articles = new Map()
const input = new Map(readJson(join(ROOT, '_issue_in.json')).map((row) => [row.eventId, row]))
for (const e of readJson(join(ROOT, 'public', 'feed.json')).events) {
  articles.set(e.id, e)
  if (e.imageUrl && !String(e.imageUrl).includes('picsum')) {
    feedImages[e.id] = { imageUrl: e.imageUrl, imageSourceUrl: e.imageSourceUrl }
  }
}

const issuesPath = join(ROOT, 'public', 'issues.json')
const outPath = join(ROOT, '_issue_out.json')

const rows = [...input.values()]
if (!rows.length) process.exit(0)
const incoming = [...parseResults(readFileSync(outPath, 'utf8'), rows, true).values()]
const NOW = new Date().toISOString()
const accepted = reviewedRows(true)
const fresh = incoming
  .filter((x) => {
    const row = input.get(x.eventId)
    const ev = articles.get(x.eventId)
    return (
      row &&
      ev &&
      isPublishable(ev) &&
      sourceMatches(row, ev) &&
      (!process.env.WITCHHUNT_WORK || accepted(row, x)) &&
      (!row.otherText ||
        (row.otherSourceUrl !== row.sourceUrl && ev.articles.some((a) => a.url === row.otherSourceUrl)))
    )
  })
  .map((x) => ({
    ...x,
    sourceUrl: input.get(x.eventId).sourceUrl,
    supportingSourceUrl: input.get(x.eventId).otherSourceUrl,
    reviewVersion: process.env.WITCHHUNT_WORK ? 2 : undefined,
    terms: x.terms || [],
    createdAt: NOW,
    ...(feedImages[x.eventId] || {}), // ② 연결된 사건의 대표 사진
    ...(manualImages[x.eventId] ? { imageUrl: manualImages[x.eventId], imageSourceUrl: undefined } : {}), // ① 직접 지정 그림이 있으면 그게 우선
  }))
if (!fresh.length) throw Error('적용 가능한 이슈 해설이 없습니다.')
const existing = existsSync(issuesPath) ? readJson(issuesPath).issues : []

// 합치기: 새 것 우선, 같은 사건은 새 것으로 교체
const seen = new Set()
const merged = []
for (const issue of [...fresh, ...existing]) {
  const event = linkedEvent(issue, [...articles.values()])
  const key = event?.id || issueSource(issue) || issue.title
  if (seen.has(key)) continue
  seen.add(key)
  // 옛 순번 기반 수동 표지는 무관한 사건에 재사용될 수 있다.
  const imageUrl =
    !issue.sourceUrl && issue.imageUrl?.startsWith('/issue-img/') ? event?.imageUrl : issue.imageUrl
  merged.push({ ...issue, imageUrl, eventId: event?.id, sourceUrl: issueSource(issue) || undefined })
}

// 오래된 것 정리 + 개수 제한
const kept = uniqueIssues(merged)

saveJson(issuesPath, { generatedAt: NOW, issues: kept })
console.log(
  `✅ 이슈 해설 저장 — 새로 ${fresh.length}건 추가 / 전체 ${kept.length}건 유지 (오래된 ${merged.length - kept.length}건 정리)`,
)
