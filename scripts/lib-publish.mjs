import { allowance, publishBy, workerStop } from './lib-budget.mjs'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { join, sep } from 'node:path'
import { tmpdir } from 'node:os'
import { isDeepStrictEqual } from 'node:util'
import { createHash } from 'node:crypto'
import { isPublishable } from './lib-quality.mjs'
import { run } from './lib-process.mjs'
import { sleep } from './lib-fetch.mjs'
import { repo, data, readJson, saveJson } from './lib-files.mjs'

export function git(args, input) {
  return execFileSync('git', args, {
    input,
    cwd: repo,
    timeout: allowance(workerStop, args[0] === 'push' || args[0] === 'pull' ? 90000 : 30000),
    maxBuffer: 16 * 1024 * 1024,
    windowsHide: true,
    encoding: 'utf8',
    stdio: 'pipe',
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' },
  }).trim()
}

export function publication(feed) {
  if (!Number.isFinite(Date.parse(feed.generatedAt))) throw Error('invalid_feed')
  const events = feed.events.filter(isPublishable)
  if (new Set(events.map((e) => e.id)).size < 20) throw Error('too_few')
  if (events.length < feed.events.length && !feed.summarizedAt) throw Error('no_summary')
  return { ...feed, events }
}

export async function liveState(feed, issues) {
  const get = async (name) => {
    const res = await fetch('https://witchhunt-news.vercel.app/' + name + '.json?t=' + Date.now(), {
      cache: 'no-store',
      signal: AbortSignal.timeout(12000),
    })
    if (!res.ok) throw Error('live_mismatch')
    return res.json()
  }
  try {
    const [current, explanations] = await Promise.all([get('feed'), get('issues')])
    if (isDeepStrictEqual(current, feed) && isDeepStrictEqual(explanations, issues)) return 'match'
    if (
      !Array.isArray(current.events) ||
      !Number.isFinite(Date.parse(current.generatedAt)) ||
      !Array.isArray(explanations.issues)
    )
      return 'unreachable'
    if (
      Date.parse(current.generatedAt) > Date.parse(feed.generatedAt) ||
      Date.parse(explanations.generatedAt) > Date.parse(issues.generatedAt)
    )
      return 'newer'
    return 'different'
  } catch {
    return 'unreachable'
  }
}
export async function matchesLive(feed, issues) {
  return (await liveState(feed, issues)) === 'match'
}

export function deploymentError(result) {
  if (result.expired) return 'vercel_timeout'
  const text = result.output
  if (/link_required|project not found|could not retrieve project|project.+does not exist/i.test(text))
    return 'vercel_project'
  if (/not authorized|forbidden|access denied|insufficient permissions|\b403\b/i.test(text))
    return 'vercel_access'
  if (
    /no existing credentials|invalid token|token is not valid|vercel login|unauthorized|\b401\b|authentication_required/i.test(
      text,
    )
  )
    return 'vercel_login'
  if (/too many requests|rate limit|\b429\b/i.test(text)) return 'vercel_rate'
  if (/build failed|build error|build.+exited with|failed to compile/i.test(text)) return 'vercel_build'
  if (/ECONNRESET|EAI_AGAIN|ENOTFOUND|ETIMEDOUT|fetch failed|network error|\b50[234]\b/i.test(text))
    return 'vercel_network'
  return 'vercel_cli'
}

function target() {
  const link = join(repo, '.vercel', 'project.json')
  const config = existsSync(link) ? readJson(link) : {}
  const projectId = process.env.VERCEL_PROJECT_ID || config.projectId
  const orgId = process.env.VERCEL_ORG_ID || config.orgId
  const digest = (x) => createHash('sha256').update(String(x)).digest('hex')
  if (
    digest(projectId) !== '9ae4dbc0adf8bdd73ef092da23b25a7c67f96bd66a8429ec854cdb40d7f68828' ||
    digest(orgId) !== '353c79fb7702bd9982dafa5fd521b7198b635030575d08ea929dfefd775cbc37'
  )
    throw Error('vercel_project')
  return {
    ...process.env,
    VERCEL_PROJECT_ID: projectId,
    VERCEL_ORG_ID: orgId,
    VERCEL_TELEMETRY_DISABLED: '1',
  }
}

async function vercel(dir, env, args, ms) {
  return run('npx', ['--yes', 'vercel@69.6.0', ...args, '--non-interactive', '--no-color'], {
    cwd: dir,
    env,
    timeout: allowance(publishBy, ms, 5000),
  })
}
// 작업자 계정으로 직접 진단할 때만 로그인 여부를 별도로 확인한다.
// whoami의 계정 정보는 출력하거나 기록하지 않는다.
export async function diagnoseAccess() {
  const result = await vercel(repo, { ...process.env, VERCEL_TELEMETRY_DISABLED: '1' }, ['whoami'], 75000)
  if (result.code !== 0 || result.expired) throw Error(deploymentError(result))
  console.log('Vercel 로그인 확인 완료')
  await inspect()
}
export async function inspect(dir = repo) {
  const env = target()
  for (let i = 0; i < 2; i++) {
    const result = await vercel(dir, env, ['project', 'inspect'], 75000)
    if (result.code === 0 && !result.expired) {
      if (!result.output.includes(env.VERCEL_PROJECT_ID) || !result.output.includes('witchhunt-news'))
        throw Error('vercel_project')
      return env
    }
    const reason = deploymentError(result)
    if (i || reason !== 'vercel_network') throw Error(reason)
    await sleep(3000)
  }
}

function currentMaster() {
  const head = git(['rev-parse', 'HEAD'])
  if (
    git(['branch', '--show-current']) !== 'master' ||
    git(['diff', '--cached', '--name-only']) ||
    git(['ls-remote', 'origin', 'refs/heads/master']).split(/\s/)[0] !== head
  )
    throw Error('git_dirty')
  return head
}
async function liveGuard(feed, issues) {
  let state = await liveState(feed, issues)
  if (state === 'unreachable') {
    await sleep(2000)
    state = await liveState(feed, issues)
  }
  if (state === 'unreachable') throw Error('live_mismatch')
  if (state === 'newer') throw Error('newer_live')
  return state === 'match'
}

export async function deploy(feed, issues) {
  if (
    publication(feed).events.length !== feed.events.length ||
    feed.events.some((e) => e.reviewVersion !== 2)
  )
    throw Error('review_failed')
  if (await liveGuard(feed, issues)) return
  const dir = mkdtempSync(join(tmpdir(), 'witchhunt-deploy-'))
  try {
    const commit = currentMaster()
    git(['checkout-index', '--all', '--prefix=' + dir.split(sep).join('/') + '/'])
    if (
      !isDeepStrictEqual(readJson(join(dir, 'public/feed.json')), feed) ||
      !isDeepStrictEqual(readJson(join(dir, 'public/issues.json')), issues)
    )
      throw Error('git_dirty')
    const env = await inspect(dir)
    for (let attempt = 0; attempt < 2; attempt++) {
      if (await liveGuard(feed, issues)) return
      if (currentMaster() !== commit) throw Error('git_dirty')
      const timeout = allowance(publishBy - 45000, 600000, 60000)
      const result = await vercel(dir, env, ['deploy', '--prod', '--yes'], timeout)
      const failure = result.code === 0 && !result.expired ? 'live_mismatch' : deploymentError(result)
      const immediate = [
        'vercel_project',
        'vercel_access',
        'vercel_login',
        'vercel_build',
        'vercel_rate',
      ].includes(failure)
      for (let i = 0; i < (immediate ? 1 : 6); i++) {
        const state = await liveState(feed, issues)
        if (state === 'match') return
        if (state === 'newer') throw Error('newer_live')
        if (immediate || publishBy - Date.now() < 30000 || i === 5) break
        await sleep(12000)
      }
      // 배포 주소가 이미 발급됐거나 결과가 불확실하면 새 배포를 중복 생성하지 않는다.
      if (
        failure !== 'vercel_network' ||
        attempt ||
        /\.vercel\.app|dpl_|deploying|uploading/i.test(result.output)
      )
        throw Error(failure)
    }
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 3 })
  }
}
export async function retryDeployment() {
  const marker = join(repo, '_deploy_failed.json')
  if (!existsSync(marker)) return false
  const saved = readJson(marker)
  const head = currentMaster()
  const feed = JSON.parse(git(['show', 'HEAD:public/feed.json']))
  const issues = JSON.parse(git(['show', 'HEAD:public/issues.json']))
  if (saved.expectedGeneratedAt !== feed.generatedAt || (saved.commit && saved.commit !== head))
    throw Error('git_dirty')
  await deploy(feed, issues)
  await rm(marker, { force: true })
  return true
}

export async function publish(
  report,
  progress = (stage) => {
    report.stage = stage
  },
) {
  const full = readJson(join(data, 'public/feed.json'))
  const feed = publication(full)
  if (feed.events.some((e) => e.reviewVersion !== 2)) throw Error('review_failed')
  const issues = readJson(join(data, 'public/issues.json'))
  if (!Array.isArray(issues.issues)) throw Error('invalid_issues')
  report.ready = feed.events.length
  progress('github')
  if (git(['branch', '--show-current']) !== 'master' || git(['diff', '--cached', '--name-only']))
    throw Error('git_dirty')
  if (data === repo) {
    if (git(['log', '--format=%s', 'origin/master..HEAD'])) throw Error('git_dirty')
    saveJson(join(repo, '_feed_pending.json'), full)
  }
  const files = ['public/feed.json', 'public/issues.json']
  saveJson(join(repo, files[0]), feed)
  saveJson(join(repo, files[1]), issues)
  if (git(['diff', '--name-only', '--', ...files]))
    git(['commit', '--only', '-m', '뉴스 자동 갱신', '--', ...files])
  const marker = join(repo, '_deploy_failed.json')
  saveJson(marker, {
    commit: git(['rev-parse', 'HEAD']),
    failedAt: new Date().toISOString(),
    expectedGeneratedAt: feed.generatedAt,
  })
  git(['push', 'origin', 'HEAD:refs/heads/master'])
  report.github = true
  progress('deploy')
  await deploy(feed, issues)
  report.published = feed.events.length
  report.live = true
  await rm(marker, { force: true })
}
