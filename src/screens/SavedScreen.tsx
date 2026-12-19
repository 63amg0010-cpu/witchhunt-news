import EventCard from '../components/EventCard'
import { Bar } from '../components/Header'
import { IconSearch } from '../components/icons'
import type { savedStatus } from '../lib/reading'

interface Props {
  rows: ReturnType<typeof savedStatus>
  onBack: () => void
  onOpen: (id: string) => void
  onRemove: (id: string) => void
  onSearch: () => void
}

export default function SavedScreen({ rows, onBack, onOpen, onRemove, onSearch }: Props) {
  return (
    <>
      <Bar title="관심 사건" back={onBack}>
        <button className="ib" aria-label="뉴스 검색" onClick={onSearch}>
          <IconSearch />
        </button>
      </Bar>
      <div className="pad">
        <h1>저장한 사건 {rows.length}건</h1>
        <p className="sub">이 브라우저에 저장돼요. 새로 나온 후속 보도도 함께 표시해요.</p>
        {!rows.length && <p className="empty">다시 읽고 싶은 사건에 북마크를 눌러 보세요.</p>}
        {rows.map(({ event, snapshot, archived, updates }) => (
          <section key={snapshot.id} className="card saveditem">
            {updates.length > 0 && (
              <p className="update">
                <b>새 보도 {updates.length}건</b> {updates[0].outlet} · {updates[0].title}
              </p>
            )}
            <EventCard
              event={archived ? { ...event, timeAgo: '저장 당시' } : event}
              onClick={() => onOpen(event.id)}
              onSave={() => onRemove(snapshot.id)}
            />
          </section>
        ))}
      </div>
    </>
  )
}
