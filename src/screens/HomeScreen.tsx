import { useLayoutEffect, useRef } from 'react'
import type { NewsEvent } from '../types'
import { Bar, Updated } from '../components/Header'
import EventCard, { Lead } from '../components/EventCard'
import BiasBriefing from '../components/BiasBriefing'
import { IconNews, IconSearch } from '../components/icons'
import { REGIONS } from '../lib/region'

const CATEGORIES = ['주요 사건', '정치', '경제', '사회', '국제', '주식', '크립토', '예측시장']

interface Props {
  list: NewsEvent[]
  region: string
  query?: string
  onRegion: (region: string) => void
  onQuery: (query: string) => void
  updatedAt?: string
  category: string
  onCategoryChange: (c: string) => void
  onOpenEvent: (id: string) => void
  onOpenBiasFeed: () => void
  onOpenOutletBias: () => void
  onBack: () => void
  onSave: () => void
  saved: boolean
  desktop: boolean
  selectedId?: string
  full: boolean
  onList: () => void
}

export default function HomeScreen({
  list,
  updatedAt,
  region,
  query,
  onRegion,
  onQuery,
  category,
  onCategoryChange,
  onOpenEvent,
  onOpenBiasFeed,
  onOpenOutletBias,
  onBack,
  onSave,
  saved,
  desktop,
  selectedId,
  full,
  onList,
}: Props) {
  const screen = useRef<HTMLDivElement>(null)
  const searching = query != null
  const showLead = !desktop && !searching && !full
  const items = showLead ? list.slice(1) : list
  const top = list[0]

  useLayoutEffect(() => {
    for (const el of screen.current?.querySelectorAll<HTMLElement>('.cats .on') ?? []) {
      const parent = el.parentElement!
      parent.scrollLeft = el.offsetLeft - (parent.clientWidth - el.offsetWidth) / 2
    }
  }, [category, region, searching, full])
  useLayoutEffect(() => {
    if (desktop && screen.current) screen.current.scrollTop = 0
  }, [category, region, query, desktop, full])

  return (
    <div className="home" ref={screen}>
      {(searching || full) && <Bar title={searching ? '뉴스 검색' : '주요 뉴스'} back={onBack} />}
      {searching && (
        <>
          <div className="searchbox">
            <IconSearch />
            <input
              type="search"
              aria-label="검색어"
              placeholder="인물, 기업, 사건, 언론사 검색"
              autoFocus
              value={query}
              onChange={(e) => onQuery(e.target.value)}
            />
          </div>
          <div className="filters">
            {['반도체', '미국', '한국은행', '경향신문'].map((q) => (
              <button className={q === query ? 'on' : ''} key={q} onClick={() => onQuery(q)}>
                {q}
              </button>
            ))}
          </div>
        </>
      )}
      <div className="categories">
        <div className="cats" aria-label="뉴스 분야">
          {CATEGORIES.map((c) => (
            <button
              key={c}
              aria-pressed={category === c}
              className={category === c ? 'on' : ''}
              onClick={() => onCategoryChange(c)}
            >
              {c === '주요 사건' ? '주요 뉴스' : c}
            </button>
          ))}
        </div>
        {category === '국제' && (
          <div className="cats regions" aria-label="국가 또는 지역">
            {REGIONS.map((r) => (
              <button
                key={r}
                aria-pressed={r === region}
                className={r === region ? 'on' : ''}
                onClick={() => onRegion(r)}
              >
                {r}
              </button>
            ))}
          </div>
        )}
      </div>
      {!top ? (
        <div className="empty">
          <IconNews size={35} />
          {query?.trim()
            ? '검색 결과가 없어요. 다른 검색어나 분야를 선택해 보세요.'
            : '아직 이 분야 소식이 없어요.'}
        </div>
      ) : (
        <>
          {showLead && <Lead event={top} onClick={() => onOpenEvent(top.id)} saved={saved} onSave={onSave} />}
          {!!items.length && (
            <section className="card feed">
              <div className="between rowtitle">
                <h3 role="status">
                  {searching ? '검색 결과 ' + list.length + '건' : showLead ? '더 읽을 뉴스' : '주요 사건'}
                </h3>
                {showLead ? (
                  <button className="quiet" onClick={onList}>
                    전체 보기 〉
                  </button>
                ) : (
                  <Updated time={updatedAt} />
                )}
              </div>
              {items.slice(0, 5).map((event) => (
                <EventCard
                  event={event}
                  key={event.id}
                  current={selectedId === event.id}
                  onClick={() => onOpenEvent(event.id)}
                />
              ))}
            </section>
          )}
          <BiasBriefing events={list} onOpenBiasFeed={onOpenBiasFeed} />
          <button className="outlet-link" onClick={onOpenOutletBias}>
            언론사 성향 분류 보기 <span>〉</span>
          </button>
          {items.length > 5 && (
            <section className="card feed">
              {items.slice(5).map((event) => (
                <EventCard
                  event={event}
                  key={event.id}
                  current={selectedId === event.id}
                  onClick={() => onOpenEvent(event.id)}
                />
              ))}
            </section>
          )}
        </>
      )}
      {showLead && <Updated time={updatedAt} />}
    </div>
  )
}
