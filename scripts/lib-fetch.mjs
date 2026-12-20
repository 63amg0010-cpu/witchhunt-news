export const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// 응답 본문을 다 읽을 때까지 시간 제한을 유지한다. 영구적인 4xx는 반복하지 않는다.
export async function fetchRetry(
  url,
  options = {},
  { retries = 3, timeoutMs = 15000, backoffMs = 900, read = (r) => r } = {},
) {
  for (let i = 1; i <= retries; i++) {
    let retry = true
    try {
      const res = await fetch(url, { ...options, signal: AbortSignal.timeout(timeoutMs) })
      if (!res.ok) {
        retry = res.status === 408 || res.status === 429 || res.status >= 500
        await res.body?.cancel()
        throw Error('HTTP ' + res.status)
      }
      return await read(res)
    } catch (e) {
      if (!retry || i === retries) throw e
      await sleep(backoffMs * i)
    }
  }
}
