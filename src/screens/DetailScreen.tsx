import type { NewsEvent, ViewTake } from '../types'
import LeanBadge from '../components/LeanBadge'
import Thumbnail from '../components/Thumbnail'
import SummaryBox from '../components/SummaryBox'
import { splitSentences } from '../lib/text'
import { displayBias, LEAN_KO, coverageLabel } from '../lib/bias'
import { HeadlineCompare, ReportTimeline } from '../components/ReadingTools'
import { IconBookmark } from '../components/icons'

interface Props {
  event: NewsEvent
  saved: boolean
  archived: boolean
  onSave: () => void
  onBack: () => void
  onOpenArticle: (articleId: string) => void
}

// 진영 주장 한 칸 — "이 진영은 이 사건을 두고 무엇을 주장하는가"
function ViewPane({ view, onOpen }: { view: ViewTake; onOpen: (id: string) => void }) {
  const lean = view.lean
  return (
    <button className={`vs-pane vs-pane--${lean}`} onClick={() => onOpen(view.articleId)}>
      <div className={`vs-pane__tag vs-pane__tag--${lean}`}>
        {LEAN_KO[lean]} · {view.outlet}
      </div>
      <p className="vs-pane__take">{view.text}</p>
      <span className={`vs-pane__more vs-pane__more--${lean}`}>근거 기사 보기 ›</span>
    </button>
  )
}

export default function DetailScreen({ event, onBack, onOpenArticle, saved, archived, onSave }: Props) {
  const { counts, pct } = displayBias(event)
  const meta = archived ? '저장 당시 자료' : event.timeAgo

  return (
    <div className="screen">
      <div className="detail-top">
        <button className="back-btn" onClick={onBack} aria-label="뒤로">
          <span className="back-btn__chev">‹</span> 뒤로
        </button>
        <span className="muted" style={{ fontSize: 13, fontWeight: 700 }}>{event.category}</span>
        <button className="save-control" onClick={onSave} aria-pressed={saved}>
          <IconBookmark size={17} />{saved ? '저장 해제' : '관심 사건 저장'}
        </button>
      </div>

      {/* 대표 사진 */}
      <Thumbnail src={event.imageUrl} ogUrl={event.imageSourceUrl} className="thumb--hero" />

      {/* 제목 + 보도 언론사 수 · 시간 */}
      <h1 className="detail-title">{event.title}</h1>
      <div className="detail-meta">
        {coverageLabel(event)} · {meta}
      </div>

      {/* 큰 성향 분포 막대 (막대 안에 퍼센트, 아래에 언론사 수) */}
      <div className="biasbar-large">
        <div className="biasbar-large__head">
          <b>진영별 보도 분포</b>
          <span className="biasbar__legend" style={{ marginLeft: 'auto' }}>
            <span className="ref">참고용</span>
          </span>
        </div>
        <div className="biasbar-large__track">
          <div className="biasbar-large__seg biasbar-large__seg--prog" style={{ width: `${pct.prog}%` }}>
            {pct.prog >= 9 ? pct.prog + '%' : ''}
          </div>
          <div className="biasbar-large__seg biasbar-large__seg--center" style={{ width: `${pct.center}%` }}>
            {pct.center >= 9 ? pct.center + '%' : ''}
          </div>
          <div className="biasbar-large__seg biasbar-large__seg--cons" style={{ width: `${pct.cons}%` }}>
            {pct.cons >= 9 ? pct.cons + '%' : ''}
          </div>
        </div>
        <div className="biasbar-large__legend">
          <span className={`lean-prog ${counts.prog === 0 ? 'lean-zero' : ''}`}>진보 {counts.prog}</span>
          <span className={`lean-center ${counts.center === 0 ? 'lean-zero' : ''}`}>중도 {counts.center}</span>
          <span className={`lean-cons ${counts.cons === 0 ? 'lean-zero' : ''}`}>보수 {counts.cons}</span>
          <span className="biasbar__unit">개 언론사</span>
        </div>
      </div>

      {/* 진영별 논조 — 각 진영이 이 사건을 어떻게 보는지(주장) */}
      <HeadlineCompare event={event} open={onOpenArticle} />
      <ReportTimeline event={event} open={onOpenArticle} />
      {event.views && (
        <>
          <h2 className="compare__title">두 매체는 이렇게 봅니다</h2>
          {event.views.issue
            ? <p className="compare__issue"><b>쟁점</b> {event.views.issue}</p>
            : <p className="compare__sub">진보·보수 매체가 이 사건에서 무엇을 앞세웠는지 정리했어요.</p>}
          <div className="compare__pair">
            <ViewPane view={event.views.left} onOpen={onOpenArticle} />
            <ViewPane view={event.views.right} onOpen={onOpenArticle} />
          </div>
        </>
      )}

      {/* 사건 간단 요약 */}
      <SummaryBox fallback={event.summary} />

      {/* 사건 배경 설명 (있을 때만) */}
      {event.background && (
        <div className="article-summary article-summary--bg">
          <div className="article-summary__label">배경 설명</div>
          <div className="article-summary__body">
            {splitSentences(event.background).map((s, i) => (
              <p key={i} className="article-summary__line">{s}</p>
            ))}
          </div>
        </div>
      )}

      {/* 전체 기사 목록 */}
      <h2 className="section-title">언론사별 기사 {event.articles.length}건</h2>
      <ul>
        {event.articles.map((a) => (
          <li key={a.id}>
            <button className="article-row" onClick={() => onOpenArticle(a.id)}>
              <span className={`article-row__strip article-row__strip--${a.lean}`} />
              <span className="article-row__body">
                <span className="article-row__head">
                  <span className="article-row__outlet">{a.outlet}</span>
                  <LeanBadge lean={a.lean} />
                </span>
                <span className="article-row__title">{a.title}</span>
              </span>
              <span className="article-row__arrow">›</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
