import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { pushNews, sameNews } from '../scripts/lib-news-git.mjs'

function setup(t) {
  const dir = mkdtempSync(join(tmpdir(), '두 작업-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const local = join(dir, '노트북'),
    other = join(dir, '코드'),
    remote = join(dir, 'remote.git')
  const command = (cwd) => (args, input, index) =>
    execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      input,
      stdio: 'pipe',
      env: {
        ...process.env,
        GIT_AUTHOR_NAME: 'Test',
        GIT_COMMITTER_NAME: 'Test',
        GIT_AUTHOR_EMAIL: 'test@example.invalid',
        GIT_COMMITTER_EMAIL: 'test@example.invalid',
        ...(index ? { GIT_INDEX_FILE: index } : {}),
      },
    }).trim()
  const root = command(dir),
    git = command(local),
    peer = command(other)
  root(['init', '--bare', '-b', 'master', remote])
  root(['init', '-b', 'master', local])
  git(['remote', 'add', 'origin', remote])
  mkdirSync(join(local, 'public'))
  for (const file of ['feed.json', 'issues.json']) writeFileSync(join(local, 'public', file), '{}')
  git(['add', '.'])
  git(['commit', '-m', 'base'])
  git(['push', '-u', 'origin', 'master'])
  root(['clone', remote, other])
  const initial = git(['rev-parse', 'HEAD'])
  function update(path = 'code.txt', text = 'update') {
    writeFileSync(join(other, path), text)
    peer(['add', path])
    peer(['commit', '-m', 'peer'])
    peer(['push', 'origin', 'master'])
    return peer(['rev-parse', 'HEAD'])
  }
  return { local, git, initial, update }
}
const feed = { events: [{ title: '검수 결과' }] },
  issues = { issues: [{ title: '해설' }] }
test('작성 도중 코드 변경과 전송 순간의 추가 변경을 모두 보존한다', async (t) => {
  const { git, initial, update } = setup(t)
  let remote = update()
  const marked = []
  let pushes = 0
  const racing = (args, ...rest) => {
    if (args[0] === 'push' && ++pushes === 1) remote = update('code.txt', '추가 변경')
    return git(args, ...rest)
  }
  const result = await pushNews(racing, initial, feed, issues, (h) => marked.push(h))
  assert.equal(pushes, 2)
  assert.equal(marked[1], result)
  assert.equal(git(['rev-parse', 'HEAD^']), remote)
  assert.equal(git(['rev-parse', 'HEAD']), result)
  assert.equal(git(['rev-parse', 'origin/master']), result)
  assert.equal(git(['status', '--porcelain']), '')
  assert.equal(git(['show', 'HEAD:code.txt']), '추가 변경')
  assert.deepEqual(JSON.parse(git(['show', 'HEAD:public/feed.json'])), feed)
  assert.deepEqual(JSON.parse(git(['show', 'HEAD:public/issues.json'])), issues)
  assert.ok(sameNews(git, marked[0], result))
  assert.equal(sameNews(git, initial, result), false)
  assert.equal(sameNews(git, '--cached', result), false)
})
test('원격 뉴스 또는 해설이 바뀌면 중단하고 다음 회차의 빠른 동기화를 보장한다', async (t) => {
  for (const file of ['feed.json', 'issues.json']) {
    const { git, initial, update } = setup(t)
    let remote
    const race = (args, ...rest) => {
      if (args[0] === 'push') remote = update('public/' + file, '{"remote":true}')
      return git(args, ...rest)
    }
    await assert.rejects(
      pushNews(race, initial, feed, issues, () => {}),
      /news_changed/,
    )
    assert.equal(git(['rev-parse', 'HEAD']), initial)
    assert.equal(git(['status', '--porcelain']), '')
    git(['pull', '--ff-only', 'origin', 'master'])
    assert.equal(git(['rev-parse', 'HEAD']), remote)
  }
})
test('네트워크 거부나 로컬 수정은 덮어쓰지 않으며 응답 유실은 원격에서 확인한다', async (t) => {
  const { git, initial, local } = setup(t)
  let sent = false
  const unstable = (args, ...rest) => {
    if (args[0] !== 'push') return git(args, ...rest)
    if (sent) git(args, ...rest)
    throw Error('connection')
  }
  await assert.rejects(
    pushNews(unstable, initial, feed, issues, () => {}),
    /github/,
  )
  assert.equal(git(['rev-parse', 'HEAD']), initial)
  assert.equal(git(['status', '--porcelain']), '')
  sent = true
  const commit = await pushNews(unstable, initial, feed, issues, () => {})
  assert.equal(git(['rev-parse', 'HEAD']), commit)
  writeFileSync(join(local, 'public/feed.json'), '{"mine":true}')
  await assert.rejects(
    pushNews(git, commit, feed, issues, () => {}),
    /git_dirty/,
  )
  assert.match(git(['diff']), /mine/)
})
