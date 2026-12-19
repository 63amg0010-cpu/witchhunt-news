import type { NewsEvent } from '../types'
import { LEAN_LABEL } from '../types'
import { partisanTilt, coverageLabel } from '../lib/bias'
import { IconCheck } from '../components/icons'

interface Props {
  events: NewsEvent[]
  filter: string
  onClear: () => void
  onOpenEvent: (id: string) => void
}

// 편향 경고 피드 — 한쪽 진영에 쏠리거나 반대편 시각이 빠진 사건 목록
export default function BiasFeedScreen({ events, filter, onClear, onOpenEvent }: Props) {
  const warned = events
    .map((e) => ({ e, t: partisanTilt(e) }))
    .filter((x) => x.t)

  return (
    <div className="screen">
      <div className="page-head">
        <div className="page-head__title">편향 경고</div>
        <p className="page-head__sub">
          정치·사회·국제 분야에서 확인한 진보·보수 매체 중 한쪽이 75% 이상이거나, 한쪽만 3곳 이상 확인된 사건이에요. 전체 언론의 보도 여부와 다를 수 있어요.
        </p>
      </div>

      {filter && <button className="outlet-link" onClick={onClear}>
        <span>{filter} · {warned.length}건</span><span className="menu-item__arrow">전체 보기 ›</span>
      </button>}
      {warned.length === 0 ? (
        <div className="placeholder-empty" style={{ height: '50vh' }}>
          <div className="placeholder-empty__icon"><IconCheck size={40} /></div>
          <div className="placeholder-empty__text">지금은 한쪽으로 쏠린 사건이 없어요</div>
        </div>
      ) : (
        <ul>
          {warned.map(({ e, t }) => {
            const lean = t!.lean
            const label =
              t!.kind === 'blindspot'
                ? `${LEAN_LABEL[lean]} 매체 보도 미확인`
                : `${LEAN_LABEL[lean]} 진영에 쏠려 보도`
            return (
              <li key={e.id}>
                <button className="bias-warn-card" onClick={() => onOpenEvent(e.id)}>
                  <span className={`bias-warn-card__lean lean-${lean}`}>
                    {label}
                  </span>
                  <div className="bias-warn-card__title">{e.title}</div>
                  <div className="card-small__meta" style={{ marginTop: 8 }}>
                    {e.category} · {coverageLabel(e)} · {e.timeAgo}
                  </div>
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
