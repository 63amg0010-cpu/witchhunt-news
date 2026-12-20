import { spawn, spawnSync } from 'node:child_process'
import { repo } from './lib-files.mjs'

// Windows의 .cmd에는 고정된 명령만 사용한다. 본문과 파일 경로는 명령 문자열에 넣지 않는다.
export function run(program, args, { cwd = repo, input = '', timeout = 600000, env = process.env } = {}) {
  return new Promise((resolve, reject) => {
    const windows = process.platform === 'win32'
    const wrapper = windows && ['codex', 'npx', 'npm'].includes(program)
    if (wrapper && !args.every((s) => /^[a-z0-9._=@/:\-]+$/i.test(s))) throw Error('잘못된 명령 인자')
    const child = wrapper
      ? spawn('cmd.exe', ['/d', '/c', program + '.cmd', ...args], { cwd, env, windowsHide: true })
      : spawn(program, args, { cwd, env, windowsHide: true, detached: !windows })
    let stdout = '',
      output = '',
      expired = false
    const collect = (b) => {
      output = (output + b.toString()).slice(-12000)
    }
    child.stdout.setEncoding('utf8').on('data', (chunk) => {
      if (stdout.length < 512000) stdout += chunk
      collect(chunk)
    })
    child.stderr.setEncoding('utf8').on('data', collect)
    child.stdin.on('error', () => {})
    child.stdin.end(input, 'utf8')
    const timer = setTimeout(() => {
      expired = true
      if (!child.pid || child.exitCode !== null) return
      if (windows) {
        const result = spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], {
          windowsHide: true,
          timeout: 10000,
        })
        if (result.status !== 0) child.kill()
      } else {
        try {
          process.kill(-child.pid, 'SIGKILL')
        } catch {}
      }
    }, timeout)
    child.on('error', (e) => {
      clearTimeout(timer)
      reject(e)
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      resolve({ code, expired, output, stdout })
    })
  })
}
