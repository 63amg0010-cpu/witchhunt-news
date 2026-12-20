import { mkdtempSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const files = ['public/feed.json', 'public/issues.json']
const head = (git) => git(['rev-parse', 'HEAD'])
export function sameNews(git, from, to) {
  return (
    [from, to].every((id) => /^[a-f0-9]{40}$/.test(id)) &&
    !git(['diff', '--no-renames', '--name-only', from, to, '--', ...files])
  )
}
function checkLocal(git, expected) {
  if (
    head(git) !== expected ||
    git(['branch', '--show-current']) !== 'master' ||
    git(['diff', '--cached', '--name-only']) ||
    git(['diff', '--name-only', '--', ...files, 'scripts', 'shared', 'AGENTS.md'])
  )
    throw Error('git_dirty')
}
function remoteHead(git) {
  git(['fetch', '--quiet', '--no-tags', 'origin', 'refs/heads/master'])
  return git(['rev-parse', 'FETCH_HEAD'])
}

// 별도 인덱스에서 두 파일만 교체한다. 푸시가 거부되어도 노트북의 master는 갈라지지 않는다.
async function candidate(git, base, feed, issues) {
  const dir = mkdtempSync(join(tmpdir(), 'witchhunt-index-'))
  try {
    const index = join(dir, 'index')
    git(['read-tree', base], undefined, index)
    for (const [i, value] of [feed, issues].entries()) {
      const blob = git(['hash-object', '-w', '--stdin'], JSON.stringify(value, null, 1))
      git(['update-index', '--cacheinfo', '100644', blob, files[i]], undefined, index)
    }
    const tree = git(['write-tree'], undefined, index)
    if (tree === git(['rev-parse', base + '^{tree}'])) return base
    return git(['commit-tree', tree, '-p', base, '-m', '뉴스 자동 갱신'])
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 3 })
  }
}

export async function pushNews(git, original, feed, issues, mark) {
  checkLocal(git, original)
  let base = remoteHead(git)
  for (let attempt = 0; attempt < 3; attempt++) {
    if (git(['merge-base', original, base]) !== original) throw Error('git_dirty')
    if (!sameNews(git, original, base)) throw Error('news_changed')
    const next = await candidate(git, base, feed, issues)
    checkLocal(git, original)
    // 전송 직후 연결이 끊겨도 동일한 결과를 다시 확인할 수 있게 기록한다.
    mark(next)
    let failed = false
    if (next !== base) {
      try {
        git(['push', 'origin', next + ':refs/heads/master'])
      } catch {
        failed = true
      }
    }
    const current = remoteHead(git)
    if (git(['merge-base', next, current]) === next) {
      if (!sameNews(git, next, current)) throw Error('news_changed')
      checkLocal(git, original)
      git(['merge', '--ff-only', current])
      checkLocal(git, current)
      return current
    }
    if (!failed || current === base || git(['merge-base', base, current]) !== base) throw Error('github')
    // 확인과 전송 사이의 경쟁은 원격에서 뉴스 파일이 그대로일 때만 재시도한다.
    base = current
  }
  throw Error('sync_busy')
}
