import { existsSync, readFileSync, writeFileSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
export const repo = fileURLToPath(new URL('../', import.meta.url))
export const data = process.env.WITCHHUNT_WORK || repo
export const readJson = (path) => JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''))
export function saveJson(path, value) {
  const tmp = path + '.' + process.pid + '.tmp'
  writeFileSync(tmp, JSON.stringify(value, null, 1), 'utf8')
  readJson(tmp)
  renameSync(tmp, path)
}

// 같은 기사 쌍을 이미 비교했는데 의견 차이가 없었다면 다음 회차에 반복해서 요청하지 않는다.
export const comparisonFile = join(data, 'comparisons.json')
export function comparisons() {
  return process.env.WITCHHUNT_WORK && existsSync(comparisonFile) ? readJson(comparisonFile) : {}
}
