import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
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
    timeout: 90000,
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

export async function matchesLive(feed, issues) {
  const check = async (name, expected) => {
    const res = await fetch('https://witchhunt-news.vercel.app/' + name + '.json?t=' + Date.now(), {
      cache: 'no-store',
      signal: AbortSignal.timeout(12000),
    })
    return res.ok && isDeepStrictEqual(await res.json(), expected)
  }
  try {
    return (await Promise.all([check('feed', feed), check('issues', issues)])).every(Boolean)
  } catch {
    return false
  }
}

export async function deploy(feed, issues) {
  if (feed.events.some((e) => e.reviewVersion !== 2)) throw Error('review_failed')
  if (await matchesLive(feed, issues)) return
  // 배포에는 Git이 추적하는 파일만 사용한다. 로컬 로그·기사 원문·인증 파일은 복사하지 않는다.
  const link = join(repo, '.vercel', 'project.json')
  const config = existsSync(link) ? readJson(link) : {}
  const projectId = process.env.VERCEL_PROJECT_ID || config.projectId
  const orgId = process.env.VERCEL_ORG_ID || config.orgId
  if (
    !orgId ||
    !projectId ||
    createHash('sha256').update(projectId).digest('hex') !==
      '9ae4dbc0adf8bdd73ef092da23b25a7c67f96bd66a8429ec854cdb40d7f68828'
  )
    throw Error('vercel_project')
  const dir = mkdtempSync(join(tmpdir(), 'witchhunt-deploy-'))
  try {
    git(['checkout-index', '--all', '--prefix=' + dir.split(sep).join('/') + '/'])
    for (let attempt = 0; attempt < 2; attempt++) {
      const result = await run('npx', ['--yes', 'vercel', '--prod', '--yes'], {
        cwd: dir,
        timeout: 600000,
        env: { ...process.env, VERCEL_PROJECT_ID: projectId, VERCEL_ORG_ID: orgId },
      })
      const auth = /token is not valid|vercel login|no existing credentials|not authorized/i.test(
        result.output,
      )
      for (let i = 0; i < (auth ? 1 : 6); i++) {
        if (await matchesLive(feed, issues)) return
        if (!auth) await sleep(15000)
      }
      if (auth) throw Error('vercel_login')
      if (result.code === 0 || result.expired) break
    }
    throw Error('live_mismatch')
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
  }
}

export async function publish(report) {
  const full = readJson(join(data, 'public/feed.json'))
  const feed = publication(full)
  if (feed.events.some((e) => e.reviewVersion !== 2)) throw Error('review_failed')
  const issues = readJson(join(data, 'public/issues.json'))
  if (!Array.isArray(issues.issues)) throw Error('invalid_issues')
  report.ready = feed.events.length
  report.stage = 'github'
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
  git(['push', 'origin', 'HEAD:refs/heads/master'])
  report.github = true
  report.stage = 'deploy'
  const marker = join(repo, '_deploy_failed.json')
  saveJson(marker, { failedAt: new Date().toISOString(), expectedGeneratedAt: feed.generatedAt })
  await deploy(feed, issues)
  report.published = feed.events.length
  report.live = true
  rmSync(marker, { force: true })
}
