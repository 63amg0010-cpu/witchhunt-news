import StoryContext from './components/StoryContext'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { NewsEvent } from './types'
import SavedScreen from './screens/SavedScreen'
import { filterNews, readSaved, savedStatus, writeSaved } from './lib/reading'
import { fetchEvents } from './lib/news'
import BottomNav from './components/BottomNav'
import HomeScreen from './screens/HomeScreen'
import Header, { Bar } from './components/Header'
import DetailScreen, { type Tool } from './screens/DetailScreen'
import { EventReader, ArticleReader } from './screens/ArticleScreen'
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
  tool?: Tool
  pair?: string[]
  expanded?: 'compare' | 'timeline'
  _listScroll?: number
  full?: boolean
  kind?: string
  openIssue?: string
  region?: string
  query?: string
  category?: string // 홈 카테고리(주요 사건/정치/…) — 기록에 저장해 뒤로가기 시 복원
  _scroll?: number // 이 화면을 떠날 때의 스크롤 위치(뒤로가기 복원용)
}
const HOME_NAV: Nav = {
  tab: 'home',
  openEventId: null,
  openArticleId: null,
  page: null,
  category: '주요 사건',
}

export default function App() {
  const [nav, setNav] = useState<Nav>(() => (history.state?.tab ? history.state : HOME_NAV))
  const [desktop, setDesktop] = useState(() => matchMedia('(min-width: 900px)').matches)
  useEffect(() => {
    const media = matchMedia('(min-width: 900px)')
    const resize = () => setDesktop(media.matches)
    media.addEventListener('change', resize)
    return () => media.removeEventListener('change', resize)
  }, [])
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
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', dark ? '#f2f4f7' : '#131519')
    try {
      localStorage.setItem('witchhunt.theme', theme)
    } catch {
      /* 현재 창에서만 유지 */
    }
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
    const onVisible = () => {
      if (!document.hidden) void refresh()
    }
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
    const sidebar = document.querySelector<HTMLElement>('.columns .home')
    if (sidebar && nav._listScroll != null) sidebar.scrollTop = nav._listScroll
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
    const sidebar = document.querySelector<HTMLElement>('.columns .home')
    history.replaceState({ ...nav, _scroll: window.scrollY, _listScroll: sidebar?.scrollTop }, '')
    pendingScroll.current = 0 // 새 화면은 맨 위에서 시작
    setNav(next)
    history.pushState(next, '')
  }
  // 뒤로가기 = 브라우저 기록을 한 칸 되돌림 (상단 버튼·폰 뒤로가기 모두 이걸로)
  const goBack = () => history.back()

  const changeTab = (tab: Tab) => goTo({ ...HOME_NAV, tab })
  const replace = (changes: Partial<Nav>) => {
    const next = { ...nav, _listScroll: undefined, ...changes }
    setNav(next)
    history.replaceState(next, '')
  }
  const openOutletBias = () => goTo({ ...nav, page: 'outletBias' })
  const openSaved = () => goTo({ ...HOME_NAV, page: 'saved' })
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
  const remove = (id: string) => persist(saved.filter((e) => e.id !== id))
  const openEvent = (id: string) => {
    const match = rows.find((row) => row.event.id === id)
    if (match?.updates.length) persist(saved.map((s) => (s === match.snapshot ? match.event : s)))
    goTo({
      ...nav,
      openEventId: id,
      openArticleId: null,
      tool: undefined,
      pair: undefined,
      expanded: undefined,
    })
  }
  // 펼치기와 매체 변경은 같은 화면에서 처리하고, 뒤로 갈 때도 선택 상태를 복원한다.
  const updateReader = (changes: Partial<Nav>) => {
    pendingScroll.current = window.scrollY
    replace(changes)
  }
  const home = nav.tab === 'home' && !nav.page
  const category = nav.category ?? '주요 사건'
  const region = nav.region ?? '전체'
  const list = filterNews(events, category, region, nav.query ?? '')
  const filter = [category !== '주요 사건' && category, region !== '전체' && region, nav.query?.trim()]
    .filter(Boolean)
    .join(' · ')
  const openSearch = (query = '') =>
    goTo({ ...HOME_NAV, query, ...(home && !nav.openEventId ? { category, region } : {}) })
  const id = nav.openEventId ?? (desktop && home ? list[0]?.id : undefined)
  const savedRow = rows.find((row) => row.event.id === id)
  const selectedEvent = savedRow?.event ?? events.find((e) => e.id === id)
  const context = selectedEvent ? (
    <StoryContext key={selectedEvent.id} event={selectedEvent} events={events} onOpen={openEvent} />
  ) : null
  const openArticle = (article: string) => goTo({ ...nav, openEventId: id ?? null, openArticleId: article })
  const toggleSave = (event: NewsEvent) => {
    const row = rows.find((r) => r.event.id === event.id)
    if (!row) persist([event, ...saved])
    else if (remove(row.snapshot.id) && row.archived) goTo({ ...HOME_NAV, page: 'saved' })
  }
  const filterHome = (values: Partial<Nav>) =>
    replace({ ...values, openEventId: null, openArticleId: null, pair: undefined, tool: undefined })
  const showNav =
    !nav.openEventId && !nav.page && !nav.openIssue && (!home || (nav.query == null && !nav.full))
  const split = desktop && home && !!events.length && !loading && !nav.openEventId
  const homeScreen = home && !loading && !!events.length && (desktop || !nav.openEventId) && (
    <HomeScreen
      list={list}
      updatedAt={updatedAt}
      category={category}
      region={region}
      query={nav.query}
      onRegion={(value) => filterHome({ region: value })}
      onQuery={(query) => filterHome({ query })}
      onCategoryChange={(value) => filterHome({ category: value, region: '전체' })}
      onOpenEvent={openEvent}
      onOpenBiasFeed={() =>
        goTo({ ...nav, tab: 'bias', openEventId: null, openArticleId: null, full: false, tool: undefined })
      }
      onOpenOutletBias={() => goTo({ ...nav, page: 'outletBias', openEventId: null, openArticleId: null })}
      desktop={desktop}
      selectedId={id}
      full={!!nav.full}
      onList={() => goTo({ ...nav, full: true })}
      onBack={goBack}
      saved={rows.some((r) => r.event.id === list[0]?.id)}
      onSave={() => toggleSave(list[0])}
    />
  )

  let content
  if (loading) {
    content = (
      <div className="empty">
        <div className="spinner" role="status" aria-label="뉴스를 불러오는 중" />
      </div>
    )
  } else if (nav.openEventId && !selectedEvent) {
    content = (
      <>
        <Bar back={goBack} title="사건 분석" />
        <p className="empty">이 사건은 현재 목록에 없어요.</p>
      </>
    )
  } else if (selectedEvent && nav.openArticleId) {
    content = (
      <ArticleReader
        key={nav.openArticleId}
        event={selectedEvent}
        context={context}
        articleId={nav.openArticleId}
        saved={!!savedRow}
        onSave={() => toggleSave(selectedEvent)}
        onBack={goBack}
        onOpenArticle={openArticle}
      />
    )
  } else if (selectedEvent && nav.openEventId && !nav.tool) {
    content = (
      <EventReader
        key={selectedEvent.id}
        event={selectedEvent}
        context={context}
        onBack={goBack}
        onOpenArticle={openArticle}
        saved={!!savedRow}
        archived={!!savedRow?.archived}
        onSave={() => toggleSave(selectedEvent)}
        expanded={nav.expanded}
        onExpand={(expanded) => updateReader({ expanded })}
        pair={nav.pair}
        onPair={(pair) => updateReader({ pair })}
      />
    )
  } else if (selectedEvent) {
    content = (
      <DetailScreen
        key={selectedEvent.id}
        event={selectedEvent}
        context={context}
        onBack={nav.openEventId ? goBack : undefined}
        onOpenArticle={openArticle}
        saved={!!savedRow}
        archived={!!savedRow?.archived}
        onSave={() => toggleSave(selectedEvent)}
        tool={nav.tool}
        onTool={(tool) => goTo({ ...nav, openEventId: selectedEvent.id, tool })}
        pair={nav.pair}
        onPair={(pair) => replace({ pair })}
      />
    )
  } else if (nav.page === 'outletBias') {
    content = <OutletBiasScreen onBack={goBack} onSearch={openSearch} />
  } else if (nav.page === 'saved') {
    content = (
      <SavedScreen
        rows={rows}
        onBack={goBack}
        onOpen={openEvent}
        onRemove={remove}
        onSearch={() => openSearch()}
      />
    )
  } else if (home && !events.length) {
    content = (
      <div className="empty">
        <p>뉴스를 불러오지 못했어요.</p>
        <button className="cta" onClick={() => location.reload()}>
          다시 시도
        </button>
      </div>
    )
  } else if (home) {
    content = split ? <p className="empty">다른 분야나 검색어를 선택해 보세요.</p> : homeScreen
  } else if (nav.tab === 'issue') {
    content = (
      <IssueScreen
        activeKey={nav.openIssue}
        events={events}
        onOpenIssue={(key) => goTo({ ...nav, openIssue: key })}
        onBack={goBack}
        onOpenEvent={openEvent}
        onSave={toggleSave}
        isSaved={(id) => rows.some((r) => r.event.id === id)}
      />
    )
  } else if (nav.tab === 'bias') {
    content = (
      <BiasFeedScreen
        events={list}
        filter={filter}
        onClear={() =>
          replace({ ...HOME_NAV, tab: 'bias', region: '전체', query: undefined, kind: undefined })
        }
        kind={nav.kind}
        onKind={(kind) => replace({ kind })}
        onInfo={openOutletBias}
        onOpenEvent={openEvent}
      />
    )
  } else {
    content = (
      <MyInfoScreen
        onOpenOutletBias={openOutletBias}
        dark={dark}
        onTheme={changeTheme}
        onSaved={openSaved}
        count={rows.length}
        onIssues={() => changeTab('issue')}
        onSearch={() => openSearch()}
      />
    )
  }
  const stale = updatedAt && Date.now() - Date.parse(updatedAt) > 12 * 3600000
  const tabs = <BottomNav active={nav.tab} onChange={changeTab} />
  return (
    <>
      {(desktop || (showNav && home)) && (
        <Header
          onHome={() => changeTab('home')}
          onSearch={() => openSearch()}
          onSaved={openSaved}
          updateCount={updateCount}
        >
          {desktop && tabs}
        </Header>
      )}
      <div className={'app-shell' + (showNav ? ' with-nav' : '')}>
        {message && (
          <div className="sample-note" role="alert">
            {message}
          </div>
        )}
        {failed && !!events.length && (
          <div className="sample-note" role="status">
            새 뉴스를 확인하지 못해 이전 자료를 표시해요.
          </div>
        )}
        {stale && home && (showNav || split) && (
          <div className="sample-note">
            마지막 뉴스 수집 후 12시간이 지났어요. 최신 상황과 다를 수 있습니다.
          </div>
        )}
        <div className={split ? 'columns' : 'single'}>
          {split && homeScreen}
          <main>{content}</main>
        </div>
      </div>
      {showNav && !desktop && tabs}
    </>
  )
}
