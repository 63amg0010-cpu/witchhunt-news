import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { NewsEvent } from './types'
import SavedScreen from './screens/SavedScreen'
import { filterNews, readSaved, savedStatus, writeSaved } from './lib/reading'
import { fetchEvents } from './lib/news'
import BottomNav from './components/BottomNav'
import HomeScreen from './screens/HomeScreen'
import DetailScreen from './screens/DetailScreen'
import ArticleScreen from './screens/ArticleScreen'
import BiasFeedScreen from './screens/BiasFeedScreen'
import MyInfoScreen from './screens/MyInfoScreen'
import OutletBiasScreen from './screens/OutletBiasScreen'
import IssueScreen from './screens/IssueScreen'

// 하단 네비 탭 종류 (다른 파일에서도 씀)
export type Tab = 'home' | 'issue' | 'bias' | 'me'

// 지금 어느 화면을 보고 있는지 (브라우저 기록과 연동해 폰 뒤로가기 지원)
interface Nav {
  tab: Tab
  openEventId: string | null
  openArticleId: string | null
  page?: 'outletBias' | 'saved' | null
  openIssue?: string
  region?: string
  query?: string
  category?: string // 홈 카테고리(주요 사건/정치/…) — 기록에 저장해 뒤로가기 시 복원
  _scroll?: number // 이 화면을 떠날 때의 스크롤 위치(뒤로가기 복원용)
}
const HOME_NAV: Nav = { tab: 'home', openEventId: null, openArticleId: null, page: null, category: '주요 사건' }

export default function App() {
  const [nav, setNav] = useState<Nav>(() => history.state?.tab ? history.state : HOME_NAV)
  const [events, setEvents] = useState<NewsEvent[]>([])
  const [saved, setSaved] = useState(readSaved)
  const [message, setMessage] = useState('')
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [updatedAt, setUpdatedAt] = useState<string>()
  const [dark, setDark] = useState(() => document.documentElement.dataset.theme === 'dark')
  const changeTheme = () => {
    const theme = dark ? 'light' : 'dark'
    setDark(!dark)
    document.documentElement.dataset.theme = theme
    try { localStorage.setItem('witchhunt.theme', theme) } catch { /* 현재 창에서만 유지 */ }
  }

  useEffect(() => {
    let alive = true
    let busy = false
    let checked = 0
    async function refresh() {
      if (busy || Date.now() - checked < 60000) return
      busy = true
      try {
        const data = await fetchEvents()
        if (!data.events.length) throw new Error('empty')
        if (!alive) return
        setEvents(data.events)
        setUpdatedAt(data.updatedAt)
        setFailed(false)
        checked = Date.now()
      } catch {
        if (alive) setFailed(true)
      } finally {
        busy = false
        if (alive) setLoading(false)
      }
    }
    void refresh()
    const onVisible = () => { if (!document.hidden) void refresh() }
    const timer = setInterval(onVisible, 5 * 60000)
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('online', onVisible)
    return () => {
      alive = false
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('online', onVisible)
    }
  }, [])

  // 다음에 적용할 스크롤 위치 (앞으로가기=0 / 뒤로가기=이전 위치)
  const pendingScroll = useRef(0)

  // 브라우저 기록 연동: 처음 상태 등록 + 폰/브라우저 뒤로가기(popstate) 처리
  useEffect(() => {
    history.scrollRestoration = 'manual'
    if (!history.state?.tab) history.replaceState(HOME_NAV, '')
    const onPop = (e: PopStateEvent) => {
      const st = (e.state as Nav) ?? HOME_NAV
      pendingScroll.current = st._scroll ?? 0 // 뒤로가기: 보던 위치로 복원
      setNav(st)
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  // 화면이 바뀌면 스크롤 적용: 새 화면은 맨 위, 뒤로 돌아온 화면은 보던 위치로
  useLayoutEffect(() => {
    if (loading) return
    const y = pendingScroll.current
    pendingScroll.current = 0
    window.scrollTo(0, y) // 즉시 적용 (앞으로가기=0은 항상 정확)
    // 뒤로가기 복원은 이미지 로딩으로 높이가 늦게 늘 수 있어 한 번 더 시도
    if (y > 0) {
      const t = setTimeout(() => window.scrollTo(0, y), 80)
      return () => clearTimeout(t)
    }
  }, [nav, loading])

  // 새 화면으로 이동 = 상태 변경 + 기록에 쌓기 (그래야 뒤로가기로 되돌아올 수 있음)
  const goTo = (next: Nav) => {
    // 지금 보던 스크롤 위치를 현재 기록에 저장 (뒤로 돌아오면 복원됨)
    history.replaceState({ ...nav, _scroll: window.scrollY }, '')
    pendingScroll.current = 0 // 새 화면은 맨 위에서 시작
    setNav(next)
    history.pushState(next, '')
  }
  // 뒤로가기 = 브라우저 기록을 한 칸 되돌림 (상단 버튼·폰 뒤로가기 모두 이걸로)
  const goBack = () => history.back()

  const changeTab = (tab: Tab) => goTo({ ...HOME_NAV, tab })
  const replace = (changes: Partial<Nav>) => {
    const next = { ...nav, ...changes }
    setNav(next)
    history.replaceState(next, '')
  }
  const openOutletBias = () => goTo({ ...nav, page: 'outletBias' })
  const openSaved = () => goTo({ ...nav, page: 'saved' })
  const rows = savedStatus(saved, events)
  const updateCount = rows.reduce((n, row) => n + row.updates.length, 0)
  const persist = (next: NewsEvent[]) => {
    if (!writeSaved(next)) {
      setMessage('저장 공간을 확인해 주세요. 변경 사항을 저장하지 못했어요.')
      return false
    }
    setMessage('')
    setSaved(next)
    return true
  }
  const remove = (id: string) => persist(saved.filter(e => e.id !== id))
  const openEvent = (id: string) => {
    const match = rows.find(row => row.event.id === id)
    if (match?.updates.length) persist(saved.map(s => s === match.snapshot ? match.event : s))
    goTo({ ...nav, openEventId: id, openArticleId: null })
  }
  const openArticle = (id: string) => goTo({ ...nav, openArticleId: id })
  const savedRow = rows.find(row => row.event.id === nav.openEventId)
  const selectedEvent = savedRow?.event ?? events.find(e => e.id === nav.openEventId)
  const category = nav.category ?? '주요 사건'
  const region = nav.region ?? '전체'
  const list = filterNews(events, category, region, nav.query ?? '')
  const filter = [category !== '주요 사건' && category, region !== '전체' && region, nav.query?.trim()].filter(Boolean).join(' · ')

  let content
  if (loading) {
    content = <div className="screen"><div className="placeholder-empty">
      <div className="spinner" role="status" aria-label="뉴스를 불러오는 중" />
    </div></div>
  } else if (nav.openEventId && !selectedEvent) {
    content = <div className="screen"><div className="detail-top"><button className="back-btn" onClick={goBack}>‹ 뒤로</button></div>
      <p>이 사건은 현재 목록에 없어요.</p></div>
  } else if (selectedEvent && nav.openArticleId) {
    content = <ArticleScreen key={nav.openArticleId} event={selectedEvent} articleId={nav.openArticleId}
      onBack={goBack} onOpenArticle={openArticle} />
  } else if (selectedEvent) {
    content = <DetailScreen key={selectedEvent.id} event={selectedEvent} onBack={goBack} onOpenArticle={openArticle}
      saved={!!savedRow} archived={!!savedRow?.archived} onSave={() => {
        if (!savedRow) persist([selectedEvent, ...saved])
        else if (remove(savedRow.snapshot.id) && savedRow.archived) goBack()
      }} />
  } else if (nav.page === 'outletBias') {
    content = <OutletBiasScreen onBack={goBack} />
  } else if (nav.page === 'saved') {
    content = <SavedScreen rows={rows} onBack={goBack} onOpen={openEvent} onRemove={remove} />
  } else if (nav.tab === 'home' && !events.length) {
    content = <div className="screen"><div className="placeholder-empty">
      <p>뉴스를 불러오지 못했어요.</p>
      <button className="back-btn" onClick={() => location.reload()}>다시 시도</button>
    </div></div>
  } else if (nav.tab === 'home') {
    content = <HomeScreen list={list} updatedAt={updatedAt} category={category} region={region} query={nav.query}
      onRegion={value => replace({ region: value })} onQuery={query => replace({ query })}
      updateCount={updateCount} onSaved={openSaved}
      onCategoryChange={value => replace({category: value, region: '전체'})}
      onOpenEvent={openEvent} onOpenBiasFeed={() => goTo({ ...nav, tab: 'bias' })}
      onOpenOutletBias={openOutletBias} />
  } else if (nav.tab === 'issue') {
    content = <IssueScreen activeKey={nav.openIssue} events={events} onOpenIssue={key => goTo({ ...nav, openIssue: key })}
      onBack={goBack} onOpenEvent={openEvent} />
  } else if (nav.tab === 'bias') {
    content = <BiasFeedScreen events={list} filter={filter} onClear={() => replace({ ...HOME_NAV, tab: 'bias', region: '전체', query: undefined })} onOpenEvent={openEvent} />
  } else {
    content = <MyInfoScreen onOpenOutletBias={openOutletBias} dark={dark} onTheme={changeTheme} onSaved={openSaved} />
  }
  const showNav = !nav.openEventId && !nav.page && !nav.openIssue
  const stale = updatedAt && Date.now() - Date.parse(updatedAt) > 12 * 3600000

  return (
    <div className={`app-shell ${showNav ? '' : 'app-shell--flush'}`}>
      {message && <div className="sample-note" role="alert">{message}</div>}
      {failed && !!events.length && <div className="sample-note" role="status">새 뉴스를 확인하지 못해 이전 자료를 표시해요.</div>}
      {stale && nav.tab === 'home' && showNav && <div className="sample-note">마지막 뉴스 수집 후 12시간이 지났어요. 최신 상황과 다를 수 있습니다.</div>}
      {content}
      {showNav && <BottomNav active={nav.tab} onChange={changeTab} />}
    </div>
  )
}
