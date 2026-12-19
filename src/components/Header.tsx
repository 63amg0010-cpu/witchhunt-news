import type { ReactNode } from 'react'
import { IconSearch, IconBookmark, IconBack } from './icons'
// 상단 헤더: WitchHunt 로고(아이콘 + 글자) + 오른쪽에 오늘 날짜·업데이트 시각
const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토']

// 오늘 날짜 "7월 2일 (목)"
function todayLabel(): string {
  const d = new Date()
  return `${d.getMonth() + 1}월 ${d.getDate()}일 (${WEEKDAYS[d.getDay()]})`
}

// 피드 갱신 시각 → "방금 업데이트" / "N시간 전 업데이트" / "N일 전 업데이트"
function updatedLabel(iso?: string): string | null {
  if (!iso) return null
  const t = Date.parse(iso)
  if (Number.isNaN(t)) return null
  const min = Math.floor((Date.now() - t) / 60000)
  if (min < 1) return '방금 업데이트'
  if (min < 60) return `${min}분 전 업데이트`
  const hr = Math.floor(min / 60)
  if (hr < 24) return `${hr}시간 전 업데이트`
  const day = Math.floor(hr / 24)
  return `${day}일 전 업데이트`
}

export function Brand() {
  return (
    <span className="brand">
      <img src="/witch-icon.png" alt="" />
      WitchHunt
    </span>
  )
}

export function SaveButton({ saved, onSave }: { saved: boolean; onSave: () => void }) {
  return (
    <button
      className="ib mark"
      aria-label={saved ? '저장 해제' : '관심 사건 저장'}
      aria-pressed={saved}
      onClick={onSave}
    >
      <IconBookmark size={22} />
    </button>
  )
}

export function Bar({ title, back, children }: { title: string; back?: () => void; children?: ReactNode }) {
  return (
    <div className="bar">
      {back && (
        <button className="ib" aria-label="뒤로" onClick={back}>
          <IconBack size={24} />
        </button>
      )}
      <h2>{title}</h2>
      <div className="tools">{children}</div>
    </div>
  )
}

export function Updated({ time }: { time?: string }) {
  return (
    <div className="updated">
      {todayLabel()} {updatedLabel(time)}
    </div>
  )
}

interface Props {
  onSearch: () => void
  onSaved: () => void
  onHome: () => void
  updateCount: number
  children?: ReactNode
}
export default function Header({ onSearch, onSaved, onHome, updateCount, children }: Props) {
  return (
    <header className="mast">
      <button onClick={onHome}>
        <Brand />
      </button>
      {children}
      <div className="tools">
        <button className="ib" aria-label="뉴스 검색" onClick={onSearch}>
          <IconSearch size={23} />
        </button>
        <button
          className="ib"
          aria-label={updateCount ? `관심 사건, 새 보도 ${updateCount}건` : '관심 사건'}
          onClick={onSaved}
        >
          <IconBookmark size={23} />
          {updateCount > 0 && <sup>{updateCount}</sup>}
        </button>
      </div>
    </header>
  )
}
