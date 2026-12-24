// 노트북에만 남기는 재시도 기록. 기사 본문이나 제목은 저장하지 않는다.
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { data, readJson, saveJson } from './lib-files.mjs'
import { sourceKey } from '../shared/feed.mjs'

const digest = (s) => createHash('sha256').update(s.normalize('NFKC').replace(/\s+/g, '')).digest('hex')
const hour = 3600000
const failures = new Set([
  'mismatch',
  'insufficient',
  'context',
  'outdated',
  'facts',
  'coverage',
  'evidence',
  'date',
  'units',
  'numbers',
  'headline',
  'readable',
  'wording',
  'relative',
  'people',
])
export function memory(dir = data, now = Date.now()) {
  const path = join(dir, 'source-memory.json')
  let entries = {}
  try {
    if (existsSync(path))
      entries = Object.fromEntries(
        Object.entries(readJson(path)).filter(
          ([key, v]) =>
            /^[a-f0-9]{64}$/.test(key) &&
            failures.has(v?.reason) &&
            v.at <= now &&
            now - v.at < 72 * hour &&
            Number.isInteger(v.count),
        ),
      )
  } catch {
    console.warn('이전 원문 보류 기록을 읽지 못해 새로 시작합니다.')
  }
  const key = (url, title) => digest(JSON.stringify([sourceKey(url), title]))
  return {
    blocked(url, title, body) {
      const v = entries[key(url, title)]
      if (!v || v.body !== digest(body)) return false
      // 명시적 사건 불일치·근거 부족은 즉시 쉬고, 편집 오류는 다른 회차에서 한 번 더 기회를 준다.
      return (
        now - v.at < (v.reason === 'mismatch' || v.reason === 'insufficient' || v.count >= 2 ? 36 : 0) * hour
      )
    },
    mismatch(url, title) {
      const v = entries[key(url, title)]
      return !!v && v.reason === 'mismatch' && now - v.at < 36 * hour
    },
    track(row, reason) {
      if (!row?.sourceUrl || !row.text) return
      const k = key(row.sourceUrl, row.eventTitle || row.title)
      if (!reason) {
        delete entries[k]
        return
      }
      if (!failures.has(reason)) return
      const body = digest(row.text),
        prev = entries[k]
      entries[k] = {
        at: now,
        body,
        reason,
        count: prev?.body === body ? prev.count + Number(now !== prev.at) : 1,
      }
    },
    save() {
      try {
        saveJson(
          path,
          Object.fromEntries(
            Object.entries(entries)
              .sort((a, b) => b[1].at - a[1].at)
              .slice(0, 400),
          ),
        )
      } catch {
        console.warn('원문 보류 기록 저장 실패')
      }
    },
  }
}

// 첫 자동 업데이트에서도 직전 회차와 파일이 일치할 때만 기존 보류 사유를 이어받는다.
export function seedMemory(dir, previous, now = Date.now()) {
  const before = Date.parse(previous?.finishedAt)
  if (existsSync(join(dir, 'source-memory.json')) || !(before <= now && now - before < 36 * hour)) return
  const file = join(dir, '_articles.json')
  if (!existsSync(file)) return
  const rows = readJson(file)
  if (!Array.isArray(rows) || rows.length !== previous.requested) return
  const prior = memory(dir, before)
  for (const item of previous.articleChecks || []) {
    const row = rows[item.position - 1]
    if (item.kind !== 'summaries' || !row?.text || !sourceKey(row.sourceUrl)) continue
    const ref = createHash('sha256').update(sourceKey(row.sourceUrl)).digest('hex').slice(0, 16)
    if (item.ref === ref && item.chars === row.text.length && item.reasons?.length)
      prior.track(row, item.reasons.at(-1))
  }
  prior.save()
}
