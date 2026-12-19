import EventCard from '../components/EventCard'
import type { savedStatus } from '../lib/reading'

interface Props {
  rows: ReturnType<typeof savedStatus>
  onBack: () => void
  onOpen: (id: string) => void
  onRemove: (id: string) => void
}

export default function SavedScreen({ rows, onBack, onOpen, onRemove }: Props) {
  return <div className="screen">
    <div className="detail-top"><button className="back-btn" onClick={onBack}>‹ 뒤로</button></div>
    <div className="page-head">
      <div className="page-head__title">관심 사건 {rows.length}건</div>
      <p className="page-head__sub">이 브라우저에 저장돼요. 뉴스가 갱신되면 저장한 사건에 추가된 후속 보도를 알려드려요.</p>
    </div>
    {!rows.length && <div className="placeholder-empty">
      <div className="placeholder-empty__text">저장한 사건이 없어요</div>
      <div className="placeholder-empty__subtext">사건을 열고 ‘관심 사건 저장’을 눌러 보세요.</div>
    </div>}
    {rows.map(({ event, snapshot, archived, updates }) => (
      <section key={snapshot.id} className="saved-item">
        <div className="saved-head">
          <b>{archived ? '저장한 기록' : updates.length ? '새 보도 ' + updates.length + '건' : '저장됨'}</b>
          <button onClick={() => onRemove(snapshot.id)}>저장 해제</button>
        </div>
        {updates.length > 0 && <p className="tool-note">{updates[0].outlet} · {updates[0].title}</p>}
        <EventCard event={archived ? { ...event, timeAgo: '저장 당시' } : event} variant="small" onClick={() => onOpen(event.id)} />
      </section>
    ))}
  </div>
}
