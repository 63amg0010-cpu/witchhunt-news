// 사용자가 보존한 한 회차의 뉴스 작업 자료만 오프라인으로 검사한다.
// 사용자 세션 폴더를 탐색하지 않으며, 본문·응답·기사 식별자는 출력하지 않는다.
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { repo, readJson } from './lib-files.mjs'
import { parseResults } from './lib-quality.mjs'
import { patchDraft } from './lib-repair.mjs'
import { screen, reviewed } from './lib-review.mjs'
import { labels } from './lib-diagnostics.mjs'

function session(file, start, finish) {
  let request, answer
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    if (!line) continue
    const { timestamp, type, payload: p } = JSON.parse(line)
    const at = Date.parse(timestamp)
    if (!(at >= start && at <= finish)) continue
    if (type === 'session_meta' && !/(?:^|[\\/])witchhunt-ai-[\w-]+[\\/]?$/.test(p.cwd)) return
    if (type === 'event_msg' && p.type === 'user_message') request = p.message
    if (type === 'response_item' && p.type === 'message') {
      const text = p.content?.map((c) => c.text || '').join('\n')
      if (p.role === 'user' && text) request = text
      if (p.role === 'assistant' && p.phase !== 'commentary' && text) answer = text
    }
    if (type === 'event_msg' && p.type === 'task_complete' && p.last_agent_message)
      answer = p.last_agent_message
  }
  if (!request || !answer) return
  // 부가 정보 호출도 총 호출 수에는 포함하되 요약·해설 탈락 판정과 섞지 않는다.
  if (request.includes('뉴스 독자용 부가 정보. 도구') || request.includes('기사 동일 사건 검수. 도구'))
    return { rows: [] }
  const review = request.includes('독립적인 한국어 뉴스 데스크 검수')
  const patch = request.includes('뉴스 문장 수정. 외부 접근')
  if (!review && !patch && !request.includes('뉴스 편집 작업. 도구')) return
  const rows = JSON.parse(request.trim().split('\n').at(-1))
  if (!Array.isArray(rows)) return
  return { review, patch, rows, answer }
}
function audit() {
  const folder = process.argv[2]
  if (!/^audit-[0-9-]{4,24}$/.test(folder)) throw Error()
  const root = join(repo, '.pipeline', folder)
  const status = readJson(join(root, 'status.json'))
  const input = (name) => readJson(join(root, 'work', name + '.json'))
  const transcripts = join(root, 'responses')
  const start = Date.parse(status.startedAt),
    finish = Date.parse(status.finishedAt)
  if (!(finish > start && finish - start < 90 * 60000)) throw Error()
  const sessions = []
  let unmatched = 0
  if (existsSync(transcripts))
    for (const file of readdirSync(transcripts, { withFileTypes: true })) {
      if (!file.isFile() || !file.name.endsWith('.jsonl')) continue
      try {
        const item = session(join(transcripts, file.name), start, finish)
        if (item) sessions.push(item)
        else unmatched++
      } catch {
        unmatched++
      }
    }
  const results = []
  for (const issues of [false, true]) {
    // 요약 단계에서 종료된 회차의 work에는 직전 회차 해설 파일이 남을 수 있다.
    if (issues && status.issueRequests == null && status.issues == null) continue
    const source = input(issues ? '_issue_in' : '_articles')
    const saved = input(issues ? '_issue_out' : '_summaries')
    const kept = new Set(issues ? saved.map((x) => x.eventId) : Object.keys(saved))
    if (
      source.length !== (issues ? status.issueRequests : status.requested) ||
      kept.size !== (issues ? status.issues : status.summaries)
    )
      throw Error()
    for (const [i, row] of source.entries()) {
      const id = row.eventId || row.id
      if (kept.has(id)) continue
      const failures = []
      let matched = 0
      let restored = 0
      function fail(reason) {
        failures.push(labels[reason])
        return null
      }
      for (const { review, patch, rows, answer } of sessions) {
        const match = rows.find((item) => {
          const {
            requiredNumbers,
            maxChars,
            summaryCount,
            importantCount,
            backgroundCount,
            summaryRange,
            backgroundRange,
            guidance,
            targetChars,
            sentenceChars,
            readerChecks,
            focus,
            ...original
          } = review || patch ? item.source : item
          return isDeepStrictEqual(original, row)
        })
        if (!match) continue
        matched++
        if (review) {
          let verdict
          try {
            verdict = JSON.parse(
              answer
                .trim()
                .replace(/^```(?:json)?\s*/i, '')
                .replace(/\s*```$/, ''),
            )
          } catch {}
          for (const draft of match.drafts) reviewed(row, draft.copy, verdict?.[draft.key], fail)
        } else {
          try {
            let draft
            if (patch) {
              const item = JSON.parse(
                answer
                  .trim()
                  .replace(/^```(?:json)?\s*/i, '')
                  .replace(/\s*```$/, ''),
              )[id]
              if (!item) fail('missing')
              else if (item.skip)
                fail(['insufficient', 'mismatch', 'uncertain'].includes(item.skip) ? item.skip : 'format')
              else {
                draft = patchDraft(row, match, item.patch)
                if (!draft) fail('patch')
              }
            } else {
              draft = parseResults(answer, [row], issues, (_, key) => fail(key)).get(id)
              if (!issues && draft) {
                const parsed = JSON.parse(
                  answer
                    .trim()
                    .replace(/^```(?:json)?\s*/i, '')
                    .replace(/\s*```$/, ''),
                )
                if (Array.isArray(parsed[id]?.summary) || Array.isArray(parsed[id]?.background)) restored++
              }
            }
            if (draft) screen(row, draft, fail)
          } catch {
            fail('format')
          }
        }
      }
      results.push({
        type: issues ? '해설' : '요약',
        position: i + 1,
        matched,
        ...(restored ? { arrayDraftsParsed: restored } : {}),
        observed: failures.length ? failures : [labels.unknown],
      })
    }
  }
  console.log(
    JSON.stringify({ sessions: sessions.length, expected: status.aiCalls, unmatched, results }, null, 2),
  )
}
try {
  audit()
} catch {
  console.error('보존한 회차의 status.json 및 work 자료를 확인하세요. 검사 결과를 확정할 수 없습니다.')
  process.exitCode = 1
}
