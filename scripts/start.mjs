// Windows에서 run-pipeline.ps1이 실행 잠금을 소유한다.
import { join } from 'node:path'
import { mkdirSync } from 'node:fs'
import { budget, allowance } from './lib-budget.mjs'
import { repo, saveJson, readJson } from './lib-files.mjs'
import { git } from './lib-publish.mjs'
import { record, reasonFor } from './lib-status.mjs'
import { run } from './lib-process.mjs'

const work = join(repo, '.pipeline', 'work')
mkdirSync(join(work, 'public'), { recursive: true })
const report = { startedAt: new Date().toISOString(), stage: 'sync', state: 'failed', problems: [] }
const progress = join(repo, '.pipeline', 'progress.json')
try {
  const timer = budget(Date.now(), process.env.WITCHHUNT_LIMIT_MINUTES)
  report.limitMinutes = timer.minutes
  saveJson(progress, { ...report, state: 'running' })
  if (
    git(['branch', '--show-current']) !== 'master' ||
    git(['diff', '--cached', '--name-only']) ||
    git([
      'diff',
      '--name-only',
      '--',
      'scripts',
      'shared',
      'AGENTS.md',
      'public/feed.json',
      'public/issues.json',
    ])
  )
    throw Error('git_dirty')
  git(['pull', '--ff-only', 'origin', 'master'])
  // 전 회차에 push만 실패한 자동 갱신은 다시 보낼 수 있다. 다른 로컬 커밋은 올리지 않는다.
  const ahead = git(['log', '--format=%s', 'origin/master..HEAD'])
  if (
    ahead &&
    (ahead !== '뉴스 자동 갱신' ||
      git(['diff', '--name-only', 'origin/master', 'HEAD'])
        .split('\n')
        .some((f) => !['public/feed.json', 'public/issues.json'].includes(f)))
  )
    throw Error('git_dirty')
  if (ahead) git(['push', 'origin', 'HEAD:refs/heads/master'])
  report.revision = git(['rev-parse', 'HEAD'])
  const worker = await run(process.execPath, ['scripts/pipeline.mjs'], {
    env: {
      ...process.env,
      WITCHHUNT_BASE: report.revision,
      WITCHHUNT_WORK: work,
      WITCHHUNT_STARTED: report.startedAt,
      WITCHHUNT_STOP: String(timer.stop),
      WITCHHUNT_EDIT_END: String(timer.editEnd),
      WITCHHUNT_BUDGET: String(timer.minutes),
    },
    timeout: allowance(timer.stop, 65 * 60000),
  })
  console.log(worker.output)
  if (worker.expired || worker.code !== 0) {
    const snapshot = readJson(progress)
    if (snapshot.startedAt === report.startedAt && snapshot.state === 'running') {
      report.stage = snapshot.stage
      throw Error(worker.expired ? 'pipeline_timeout' : 'worker_exit')
    }
  }
  process.exitCode = worker.code ?? 1
} catch (error) {
  report.problems.push(reasonFor(error, 'sync'))
  try {
    record(report)
  } catch {
    console.error('원격 상태 전송 실패')
  }
  process.exitCode = 1
}
