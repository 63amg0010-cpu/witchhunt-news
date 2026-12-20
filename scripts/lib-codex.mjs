import { existsSync, mkdirSync, mkdtempSync } from 'node:fs'
import { join } from 'node:path'
import { repo, readJson, saveJson } from './lib-files.mjs'
import { run } from './lib-process.mjs'

const root = join(repo, '.pipeline')
const selection = join(root, 'codex-active.json')
const cache = join(root, 'codex-update.json')
const stable = /^\d{1,5}\.\d{1,5}\.\d{1,5}$/
export function newer(a, b) {
  if (!stable.test(a) || !stable.test(b)) return false
  const x = a.split('.').map(Number),
    y = b.split('.').map(Number)
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]
  return false
}

export async function checkUpdate(installed, force = false) {
  try {
    mkdirSync(root, { recursive: true })
    let info
    if (!force && existsSync(cache)) {
      try {
        info = readJson(cache)
      } catch {}
    }
    if (!stable.test(info?.version) || Date.now() - info.at >= 86400000) {
      const res = await fetch('https://registry.npmjs.org/@openai%2fcodex/latest', {
        signal: AbortSignal.timeout(6000),
        redirect: 'error',
      })
      if (!res.ok) throw Error('registry')
      const pkg = await res.json()
      if (pkg.name !== '@openai/codex' || !stable.test(pkg.version)) throw Error('registry')
      info = { version: pkg.version, at: Date.now() }
      saveJson(cache, info)
    }
    return {
      state: !stable.test(installed) ? 'unknown' : newer(info.version, installed) ? 'available' : 'current',
      latest: info.version,
    }
  } catch {
    return { state: 'unknown' }
  }
}

export function activeCLI() {
  return existsSync(selection) ? readJson(selection) : { active: 'system' }
}
// 전역 설치를 바꾸지 않는다. 로컬 버전은 뉴스 전용 폴더 내 확정된 실행 파일만 사용한다.
export function cliCommand(name = activeCLI().active) {
  if (name === 'system') return { program: 'codex', args: [] }
  if (!/^\d+\.\d+\.\d+-[a-zA-Z0-9]{6}$/.test(name)) throw Error('ai_missing')
  const entry = join(root, 'codex', name, 'node_modules', '@openai', 'codex', 'bin', 'codex.js')
  if (!existsSync(entry)) throw Error('ai_missing')
  return { program: process.execPath, args: [entry] }
}
export function runCodex(args, options, name) {
  const cli = cliCommand(name)
  return run(cli.program, [...cli.args, ...args], options)
}
export async function installCandidate(version) {
  if (!stable.test(version)) throw Error('registry')
  const parent = join(root, 'codex')
  mkdirSync(parent, { recursive: true })
  const dir = mkdtempSync(join(parent, version + '-'))
  saveJson(join(dir, 'package.json'), { private: true })
  const install = await run(
    'npm',
    [
      'install',
      '--prefix',
      '.',
      '--no-fund',
      '--no-audit',
      '--no-save',
      '--ignore-scripts',
      '--include=optional',
      '--registry=https://registry.npmjs.org',
      '@openai/codex@' + version,
    ],
    { cwd: dir, timeout: 180000 },
  )
  if (install.expired || install.code !== 0) throw Error('install_failed')
  return dir.slice(parent.length + 1)
}
export async function activate(name, validate, path = selection) {
  const before = existsSync(path) ? readJson(path) : { active: 'system' }
  if (name === before.active) return false
  await validate(name)
  saveJson(path, { active: name, previous: before.active, changedAt: new Date().toISOString() })
  return true
}
