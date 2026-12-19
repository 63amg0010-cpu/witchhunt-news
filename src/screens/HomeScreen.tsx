import { useLayoutEffect, useRef } from 'react'
import type { NewsEvent } from '../types'
import Header from '../components/Header'
import EventCard from '../components/EventCard'
import BiasBriefing from '../components/BiasBriefing'
import { IconNews } from '../components/icons'
import { REGIONS } from '../lib/region'

const CATEGORIES = ['주요 사건', '정치', '국제', '경제', '사회', '주식', '크립토', '예측시장'] as const

interface Props {
  list: NewsEvent[]
  region: string
  query?: string
  updateCount: number
  onRegion: (region: string) => void
  onQuery: (query?: string) => void
  onSaved: () => void
  updatedAt?: string
  category: string
  onCategoryChange: (c: string) => void
  onOpenEvent: (id: string) => void
  onOpenBiasFeed: () => void
  onOpenOutletBias: () => void
}

// 홈 화면 — 오늘의 주요 사건
// 카테고리는 App(브라우저 기록)이 관리 → 기사 보고 뒤로 와도 보던 카테고리 유지
export default function HomeScreen({ list, updatedAt, region, query, updateCount, onRegion, onQuery, onSaved, category, onCategoryChange, onOpenEvent, onOpenBiasFeed, onOpenOutletBias }: Props) {
  const screen = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    for (const el of screen.current?.querySelectorAll<HTMLElement>('.tab--active,.subtab--active') ?? []) {
      const parent = el.parentElement!
      parent.scrollLeft = el.offsetLeft - (parent.clientWidth - el.offsetWidth) / 2
    }
  }, [category, region])

  const [top, ...rest] = list

  return (
    <div className="screen" ref={screen}>
      <Header updatedAt={updatedAt} onSearch={() => onQuery(query == null ? '' : undefined)}
        searching={query != null} onSaved={onSaved} updateCount={updateCount} />
      {query != null && (
        <div className="search-strip">
          <input type="search" aria-label="검색어" placeholder="인물, 기업, 사건, 언론사 검색" autoFocus
            value={query} onChange={e => onQuery(e.target.value)} />
          <button onClick={() => onQuery(undefined)}>닫기</button>
        </div>
      )}

      {/* 카테고리 탭 — 스크롤해도 위에 남아 현재 분류를 바로 바꾼다 */}
      <div className="tabs">
        {CATEGORIES.map((c) => (
          <button
            key={c}
            className={`tab ${category === c ? 'tab--active' : ''}`}
            onClick={() => onCategoryChange(c)}
          >
            {c}
          </button>
        ))}
      </div>

      {category === '국제' && (
        <div className="subtabs" aria-label="국가/지역 필터">
          {REGIONS.map((r) => (
            <button
              key={r}
              className={`subtab ${region === r ? 'subtab--active' : ''}`}
              onClick={() => onRegion(r)}
            >
              {r}
            </button>
          ))}
        </div>
      )}

      {query?.trim() && <p className="page-head__sub" role="status">검색 결과 {list.length}건</p>}
      {list.length > 0 && (
        <BiasBriefing events={list} onOpenBiasFeed={onOpenBiasFeed} />
      )}

      {/* 언론사 성향 분류표 바로가기 */}
      <button className="outlet-link" onClick={onOpenOutletBias}>
        <span className="outlet-link__dots">
          <span className="dot-prog" /><span className="dot-center" /><span className="dot-cons" />
        </span>
        <span>언론사 성향 분류 보기 <span className="muted">(진보·중도·보수)</span></span>
        <span className="warn-banner__arrow">›</span>
      </button>

      {/* 대표 사건 큰 카드 + 나머지 작은 카드 */}
      {list.length === 0 ? (
        <div className="placeholder-empty placeholder-empty--news" style={{ height: '40vh' }}>
          <div className="placeholder-empty__icon"><IconNews size={40} /></div>
          <div className="placeholder-empty__text">{query?.trim() ? '검색 결과가 없습니다.' : '아직 이 분야 소식이 없습니다.'}</div>
          <div className="placeholder-empty__subtext">{query?.trim() ? '다른 검색어나 분야를 선택해 보세요.' : '새 뉴스가 들어오면 여기에 표시됩니다.'}</div>
        </div>
      ) : (
        <>
          {top && <EventCard event={top} variant="large" onClick={() => onOpenEvent(top.id)} />}
          <ul>
            {rest.map((e) => (
              <li key={e.id}>
                <EventCard event={e} variant="small" onClick={() => onOpenEvent(e.id)} />
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}
