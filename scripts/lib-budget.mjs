// 예약 종료 시각보다 앞서 뉴스 배포와 상태 기록에 쓸 시간을 남긴다.
export const minute = 60000
export function budget(start = Date.now(), scheduledMinutes = 40) {
  const limit = Number(scheduledMinutes)
  const minutes = Math.min(65, Math.floor(Number.isFinite(limit) && limit > 0 ? limit : 40) - 5)
  if (minutes < 15) throw Error('short_schedule')
  const stop = start + minutes * minute
  const deployEnd = stop - 3 * minute
  const editEnd = deployEnd - (minutes >= 50 ? 13 : 8) * minute
  return { minutes, stop, deployEnd, editEnd }
}
export function allowance(end, max, minimum = 1000) {
  const ms = Math.floor(Math.min(end - Date.now(), max))
  if (!Number.isFinite(ms) || ms < minimum) throw Error('pipeline_timeout')
  return ms
}
export const workerStop = Number(process.env.WITCHHUNT_STOP) || Infinity
export const publishBy = workerStop - 3 * minute
export const editingBy = Number(process.env.WITCHHUNT_EDIT_END) || Infinity

// 한 번에 소수의 요청만 보내고 반환 순서를 보존한다.
export async function orderedMap(items, concurrency, fn) {
  const out = []
  let next = 0
  await Promise.all(
    Array.from({ length: Math.min(items.length, concurrency) }, async () => {
      while (next < items.length) {
        const i = next++
        out[i] = await fn(items[i], i)
      }
    }),
  )
  return out
}
