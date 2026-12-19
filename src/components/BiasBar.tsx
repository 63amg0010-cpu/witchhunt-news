import { LEAN_LABEL, type NewsEvent } from '../types'
import { displayBias } from '../lib/bias'

const leans = ['prog', 'center', 'cons'] as const

export default function BiasBar({ event, compact }: { event: NewsEvent; compact?: boolean }) {
  const { counts, total } = displayBias(event)
  if (!total) return null
  return (
    <>
      {!compact && (
        <span className="legend">
          <strong>분류 매체 {total}곳</strong>
          {leans.map((k) => (
            <span className={k} key={k}>
              {LEAN_LABEL[k]} {counts[k]}
            </span>
          ))}
        </span>
      )}
      <span
        className="track"
        role="img"
        aria-label={leans.map((k) => LEAN_LABEL[k] + ' ' + counts[k] + '곳').join(', ')}
      >
        {leans.map((k) => counts[k] > 0 && <i key={k} className={k} style={{ flex: counts[k] }} />)}
      </span>
    </>
  )
}

// 원의 한 칸이 분류된 언론사 한 곳에 해당한다. 같은 매체의 후속 보도는 타임라인에서만 센다.
export function Distribution({ event, onAll }: { event: NewsEvent; onAll: () => void }) {
  const { counts, total } = displayBias(event)
  const slots = leans.flatMap((k) => Array.from({ length: counts[k] }, () => k))
  const step = 360 / (total || 1)
  const gap = total === 1 ? 0 : Math.min(5, step * 0.12)
  return (
    <div className="chart">
      <div className="between">
        <strong>언론사별 보도 분포</strong>
        <button className="quiet" onClick={onAll}>
          매체 보기 〉
        </button>
      </div>
      {total ? (
        <div className="visual">
          <div className="ring">
            <svg viewBox="0 0 128 128" aria-hidden="true">
              {slots.map((k, i) => (
                <circle
                  key={i}
                  cx="64"
                  cy="64"
                  r="54"
                  className={k}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="14"
                  pathLength="360"
                  strokeDasharray={`${step - gap} ${360 - step + gap}`}
                  transform={`rotate(${-90 + i * step + gap / 2} 64 64)`}
                />
              ))}
            </svg>
            <div>
              <b>{total}</b>분류 언론사
            </div>
          </div>
          <div className="nums">
            {leans.map((k) => (
              <div key={k}>
                <b className={k}>
                  <i className="dot" />
                  {LEAN_LABEL[k]}
                </b>
                <strong>{counts[k]}곳</strong>
                <span>{Math.round((1000 * counts[k]) / total) / 10}%</span>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <p className="note">분류할 수 있는 언론사가 없어요.</p>
      )}
    </div>
  )
}
