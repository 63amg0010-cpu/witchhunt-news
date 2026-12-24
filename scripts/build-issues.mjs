import { issuePlan, issueEvidence } from './lib-issue-plan.mjs'
import { verifiedReader } from './lib-backup.mjs'
import { distinctBodies } from './lib-contrast.mjs'
import { sameSubject } from '../shared/story.mjs'
import { issueStrength } from './lib-supply.mjs'
import { dateMap } from './lib-dates.mjs'
import { similarTitle, uniqueIssues } from '../shared/topics.mjs'
// =====================================================================
// 이슈 해설 대상 고르기 + 자료 수집 → _issue_in.json
//   - 이미 해설이 있는 이슈는 건너뛴다(매 회차 새로 쓰지 않음 = 토큰 절약).
//   - 아직 해설 없는 '큰 이슈'만 최대 10건까지 본문을 비교하고 예비 후보 포함 6건을 고른다.
//   - 특정 사건을 지정해 만들고 싶으면:  node scripts/build-issues.mjs <eventId>
// =====================================================================
import { readFileSync, existsSync } from 'node:fs'
import { data as ROOT, saveJson } from './lib-files.mjs'
import { primaryBody } from './lib-article.mjs'
import { isPublishable } from './lib-quality.mjs'
import { join } from 'node:path'
import { linkedEvent } from '../shared/feed.mjs'
const feed = JSON.parse(readFileSync(join(ROOT, 'public', 'feed.json'), 'utf8'))

const MAX_NEW = 2 // 한 회차에 새로 쓸 해설 수 (해설은 길어서 조금씩만)

// 이미 해설이 있는 사건은 다시 만들지 않는다
let coveredIds = new Set()
let existing = []
const issuesPath = join(ROOT, 'public', 'issues.json')
if (existsSync(issuesPath)) {
  try {
    const cur = JSON.parse(readFileSync(issuesPath, 'utf8'))
    existing = uniqueIssues(cur.issues || [])
    if (existing.length !== cur.issues.length) saveJson(issuesPath, { ...cur, issues: existing })
    coveredIds = new Set(existing.map((x) => linkedEvent(x, feed.events)?.id).filter(Boolean))
  } catch {
    /* 깨져 있으면 새로 시작 */
  }
}

// 고를 사건: (지정이 있으면 그것) / 없으면 '보도량·중요도 높고 아직 해설 없는' 사건
const wanted = process.argv[2]
let picked = []
if (wanted) {
  const e = feed.events.find((x) => x.id === wanted)
  if (e) picked = [e]
  else console.log(`⚠️ 지정한 사건(${wanted})을 피드에서 못 찾음`)
} else {
  picked = feed.events
    .filter(
      (e) =>
        isPublishable(e) &&
        !coveredIds.has(e.id) &&
        !existing.some((i) => similarTitle(i.title, e.title, true)),
    )
    .filter((e) => (e.importance ?? 0) >= 6 || (e.outletCount ?? 0) >= 10) // 해설할 만큼 큰 이슈만
    .sort(
      (a, b) =>
        (b.importance ?? 0) * 10 + (b.outletCount ?? 0) - ((a.importance ?? 0) * 10 + (a.outletCount ?? 0)),
    )
    .slice(0, MAX_NEW * 5)
}

const out = []
for (const e of picked) {
  const left = Number(process.env.WITCHHUNT_STEP_END) - Date.now()
  if (left < 20000 || (out.length >= MAX_NEW * 3 && left < 65000)) break
  if (out.some((row) => similarTitle(row.title, e.title, true))) continue
  const read = verifiedReader(e)
  const primary = await primaryBody(e, read)
  if (!primary || (!wanted && issueStrength({ mainText: primary.text }) < 600)) continue
  const { sourceUrl: url, text: main, sourceTitle, alternate } = primary
  const related = e.articles.filter((a) => a.url !== url && sameSubject(e.title, a.title))
  let other,
    otherText = ''
  for (const a of related.slice(0, 3)) {
    if (Number(process.env.WITCHHUNT_STEP_END) - Date.now() < 15000) break
    const t = await read(a.url, e.id)
    if (t && distinctBodies(t, main)) {
      other = a
      otherText = t
      break
    }
  }
  const row = {
    editorialVersion: 4,
    dates: primary.dates,
    otherDates: dateMap(otherText, other?.publishedAt),
    eventId: e.id,
    sourceUrl: url,
    sourceTitle,
    alternate,
    otherSourceUrl: otherText ? other.url : undefined,
    category: e.category,
    title: e.title,
    summary: e.summary || '',
    background: e.background || '',
    outletCount: e.outletCount,
    articleTitles: [sourceTitle, other?.title].filter(Boolean),
    mainText: main,
    otherText,
  }
  const basis = issueEvidence(row)
  if (process.env.WITCHHUNT_WORK && !wanted && (basis.lines < 6 || basis.signals < 2)) continue
  row.issuePlan = issuePlan(row)
  out.push(row)
  console.log(`  ${e.id} 본문 ${main.length}자 / 보조 ${otherText.length}자 | ${e.title.slice(0, 30)}`)
}

out.sort((a, b) => issueStrength(b) - issueStrength(a))
if (process.env.WITCHHUNT_WORK) saveJson(join(ROOT, 'issue-reserve.json'), out.slice(MAX_NEW, MAX_NEW * 3))
out.splice(MAX_NEW)
saveJson(join(ROOT, '_issue_in.json'), out)
console.log(
  `✅ _issue_in.json 저장 (해설 만들 이슈 ${out.length}건 / 이미 해설 있는 이슈 ${coveredIds.size}건은 건너뜀)`,
)
