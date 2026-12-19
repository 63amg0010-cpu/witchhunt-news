import { LEAN_LABEL, type NewsEvent } from '../types'
import { partisanTilt, feedBiasSummary } from '../lib/bias'
import { IconGraph, IconInfo } from '../components/icons'
import { Bar } from '../components/Header'
import BiasBar from '../components/BiasBar'

interface Props {
  events: NewsEvent[]
  filter: string
  onClear: () => void
  onOpenEvent: (id: string) => void
  onInfo: () => void
  kind?: string
  onKind: (kind: string) => void
}

export default function BiasFeedScreen({
  events,
  filter,
  onClear,
  onOpenEvent,
  onInfo,
  kind = 'all',
  onKind,
}: Props) {
  const { total, tilted, blindspot } = feedBiasSummary(events)
  const warned = events.flatMap((e) => {
    const t = partisanTilt(e)
    return t && (kind === 'all' || t.kind === kind) ? [{ e, t }] : []
  })
  return (
    <>
      <Bar title="편향경고">
        <button className="ib" aria-label="분류 기준" onClick={onInfo}>
          <IconInfo />
        </button>
      </Bar>
      <div className="pad">
        {filter && (
          <button className="outlet-link" onClick={onClear}>
            {filter}
            <span>전체 보기 〉</span>
          </button>
        )}
        <div className="warnsum">
          <div className="between">
            <strong>최근 보도 현황</strong>
            <small>사건 {total}건 중</small>
          </div>
          <div className="cells">
            <div>
              <b>{tilted}</b>건<span>한쪽에 쏠린 보도</span>
            </div>
            <div>
              <b>{blindspot}</b>건<span>한쪽 보도 미확인</span>
            </div>
          </div>
        </div>
        <p className="note">
          <IconInfo size={16} />
          수집한 정치·사회·국제 기사 기준이에요. 언론사 분류는 참고용이며 기사 내용과 다를 수 있어요.
        </p>
        <div className="filters">
          {[
            ['all', '전체'],
            ['tilt', '보도 쏠림'],
            ['blindspot', '미확인'],
          ].map(([k, name]) => (
            <button
              key={k}
              className={k === kind ? 'on' : ''}
              aria-pressed={k === kind}
              onClick={() => onKind(k)}
            >
              {name}
              {k === kind ? ' ' + warned.length : ''}
            </button>
          ))}
        </div>
        {!warned.length && <p className="empty">현재 이 조건에 해당하는 사건이 없어요.</p>}
        {warned.map(({ e, t }) => (
          <button key={e.id} className="card warning" onClick={() => onOpenEvent(e.id)}>
            <span className="between">
              <strong className={t.lean}>
                <IconGraph size={15} />
                {LEAN_LABEL[t.lean]} 매체 {t.kind === 'tilt' ? '보도 쏠림' : '보도 미확인'}
              </strong>
              <small>
                {e.category} · {e.timeAgo}
              </small>
            </span>
            <span className="warning-title">{e.title}</span>
            <BiasBar event={e} />
          </button>
        ))}
      </div>
    </>
  )
}
