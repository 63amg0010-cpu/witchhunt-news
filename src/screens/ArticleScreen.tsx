import { LEAN_LABEL, type Article, type NewsEvent, type ViewTake } from '../types'
import LeanBadge from '../components/LeanBadge'
import Thumbnail from '../components/Thumbnail'
import SummaryBox from '../components/SummaryBox'
import { splitSentences } from '../lib/text'
import { displayBias, LEAN_KO, coverageLabel } from '../lib/bias'
import { HeadlineCompare, ReportTimeline } from '../components/ReadingTools'
import { IconBookmark } from '../components/icons'

import { allReports, otherSide } from '../lib/reading'
import './reader.css'

interface Props {
  context: React.ReactNode
  event: NewsEvent
  saved: boolean
  onSave: () => void
  onBack: () => void
  onOpenArticle: (id: string) => void
}

interface EventProps extends Props {
  archived: boolean
  pair?: string[]
  expanded?: 'compare' | 'timeline'
  onExpand: (tool?: 'compare' | 'timeline') => void
  onPair: (pair: string[]) => void
}

function ReaderHeader({ event, onBack, saved, onSave }: Props) {
  return (
    <>
      <div className="detail-top">
        <button className="back-btn" onClick={onBack} aria-label="뒤로">
          <span className="back-btn__chev">‹</span> 뒤로
        </button>
        <span className="muted" style={{ fontSize: 13, fontWeight: 700 }}>
          {event.category}
        </span>
        <button className="save-control" onClick={onSave} aria-pressed={saved}>
          <IconBookmark size={17} />
          {saved ? '저장 해제' : '관심 사건 저장'}
        </button>
      </div>

      {/* 대표 사진 */}
      <Thumbnail src={event.imageUrl} ogUrl={event.imageSourceUrl} className="thumb--hero" />
    </>
  )
}

function ArticleList({ items, open }: { items: Article[]; open: (id: string) => void }) {
  return (
    <ul>
      {items.map((a) => (
        <li key={a.id}>
          <button className="article-row" onClick={() => open(a.id)}>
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
  )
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

export function EventReader(props: EventProps) {
  const { event, archived, onOpenArticle, pair, onPair, expanded, onExpand } = props
  const { counts, pct, total } = displayBias(event)
  const meta = archived ? '저장 당시 자료' : event.timeAgo
  return (
    <div className="reader">
      <ReaderHeader {...props} />
      {/* 제목 + 보도 언론사 수 · 시간 */}
      <h1 className="detail-title">{event.title}</h1>
      <div className="detail-meta">
        {coverageLabel(event)} · {meta}
      </div>

      {/* 큰 성향 분포 막대 (막대 안에 퍼센트, 아래에 언론사 수) */}
      {total > 0 && (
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
            <div
              className="biasbar-large__seg biasbar-large__seg--center"
              style={{ width: `${pct.center}%` }}
            >
              {pct.center >= 9 ? pct.center + '%' : ''}
            </div>
            <div className="biasbar-large__seg biasbar-large__seg--cons" style={{ width: `${pct.cons}%` }}>
              {pct.cons >= 9 ? pct.cons + '%' : ''}
            </div>
          </div>
          <div className="biasbar-large__legend">
            <span className={`lean-prog ${counts.prog === 0 ? 'lean-zero' : ''}`}>진보 {counts.prog}</span>
            <span className={`lean-center ${counts.center === 0 ? 'lean-zero' : ''}`}>
              중도 {counts.center}
            </span>
            <span className={`lean-cons ${counts.cons === 0 ? 'lean-zero' : ''}`}>보수 {counts.cons}</span>
            <span className="biasbar__unit">개 언론사</span>
          </div>
        </div>
      )}

      {event.articles.length > 1 && (
        <details
          className="reading-tools"
          open={expanded === 'compare'}
          onToggle={(e) => {
            if (e.currentTarget.open) {
              if (expanded !== 'compare') onExpand('compare')
            } else if (expanded === 'compare') onExpand()
          }}
        >
          <summary>언론사 제목 비교</summary>
          {expanded === 'compare' && (
            <HeadlineCompare event={event} open={onOpenArticle} pair={pair} onPair={onPair} />
          )}
        </details>
      )}
      <details
        className="reading-tools"
        open={expanded === 'timeline'}
        onToggle={(e) => {
          if (e.currentTarget.open) {
            if (expanded !== 'timeline') onExpand('timeline')
          } else if (expanded === 'timeline') onExpand()
        }}
      >
        <summary>사건 타임라인 · {allReports(event).length}건</summary>
        {expanded === 'timeline' && <ReportTimeline event={event} open={onOpenArticle} />}
      </details>
      {event.views && (
        <>
          <h2 className="compare__title">두 매체는 이렇게 봅니다</h2>
          {event.views.issue ? (
            <p className="compare__issue">
              <b>쟁점</b> {event.views.issue}
            </p>
          ) : (
            <p className="compare__sub">진보·보수 매체가 이 사건에서 무엇을 앞세웠는지 정리했어요.</p>
          )}
          <div className="compare__pair">
            <ViewPane view={event.views.left} onOpen={onOpenArticle} />
            <ViewPane view={event.views.right} onOpen={onOpenArticle} />
          </div>
        </>
      )}

      {/* 사건 간단 요약 */}
      <SummaryBox excerpt={!event.background} fallback={event.summary} />

      {/* 사건 배경 설명 (있을 때만) */}
      {event.background && (
        <div className="article-summary article-summary--bg">
          <div className="article-summary__label">배경 설명</div>
          <div className="article-summary__body">
            {splitSentences(event.background).map((s, i) => (
              <p key={i} className="article-summary__line">
                {s}
              </p>
            ))}
          </div>
        </div>
      )}

      {props.context}

      {/* 전체 기사 목록 */}
      <h2 className="section-title">언론사별 기사 {event.articles.length}건</h2>
      <ArticleList items={event.articles} open={onOpenArticle} />
    </div>
  )
}

export function ArticleReader(props: Props & { articleId: string }) {
  const { event, articleId, onOpenArticle, onBack } = props
  const article = allReports(event).find((a) => a.id === articleId)
  if (!article)
    return (
      <div className="reader">
        <button className="back-btn" onClick={onBack}>
          ‹ 뒤로
        </button>
        <p className="empty">기사를 찾을 수 없어요.</p>
      </div>
    )
  const alternatives = otherSide(event.articles, article)
  const view = [event.views?.left, event.views?.right].find((v) => v?.articleId === article.id)
  const others = event.articles
    .filter((a) => a.id !== article.id)
    .sort((a, b) => Number(a.lean === article.lean) - Number(b.lean === article.lean))

  return (
    <div className="reader">
      <ReaderHeader {...props} />
      {/* 언론사 + 성향 */}
      <div className="article-outlet">
        <span className={`article-outlet__dot lean-bg-${article.lean}`} />
        <span className="article-outlet__name">{article.outlet}</span>
        <LeanBadge lean={article.lean} />
      </div>

      {/* 제목 + 시간 */}
      <h1 className="detail-title">{article.title}</h1>
      <div className="detail-meta">
        {article.outlet} ·{' '}
        {article.publishedAt
          ? new Date(article.publishedAt).toLocaleString('ko-KR', {
              timeZone: 'Asia/Seoul',
              month: 'long',
              day: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
            }) + ' (한국 시간)'
          : '발행 시각 미상'}
      </div>

      <details className="reading-tools">
        <summary>{article.lean === 'center' ? '다른 성향의 기사 보기' : '반대편 시각 보기'}</summary>
        <p className="tool-note">
          {alternatives.length
            ? '언론사 분류를 기준으로 골랐어요. 실제 기사 내용은 비슷할 수 있어요.'
            : '수집한 기사에서 비교할 다른 성향의 보도를 확인하지 못했어요.'}
        </p>
        <ArticleList items={alternatives} open={onOpenArticle} />
      </details>
      {view && (
        <div className="article-summary">
          <div className="article-summary__label">이 매체가 강조한 점</div>
          <p className="article-summary__line">{view.text}</p>
        </div>
      )}
      <SummaryBox
        excerpt
        fallback={
          article.summary === event.summary && article.url !== event.imageSourceUrl
            ? undefined
            : article.summary
        }
      />

      {/* 성향 안내 */}
      <div className={`article-note article-note--${article.lean}`}>
        이 기사는 <b>{article.outlet}</b>의 보도예요. WitchHunt는 이 언론사를{' '}
        <b className={`lean-${article.lean}`}>{LEAN_LABEL[article.lean]}</b> 성향으로 분류합니다.
        <span className="ref" style={{ marginLeft: 6 }}>
          참고용
        </span>
      </div>

      {/* 원문 보기 버튼 */}
      <a className="read-original" href={article.url} target="_blank" rel="noreferrer">
        원문 보기 <span className="read-original__arrow">↗</span>
      </a>
      <p className="read-original__hint">원문은 {article.outlet} 사이트(새 탭)에서 열립니다.</p>

      {props.context}

      {/* 이 사건의 다른 기사 */}
      {others.length > 0 && (
        <>
          <h2 className="section-title">이 사건의 다른 기사</h2>
          <ArticleList items={others} open={onOpenArticle} />
        </>
      )}
    </div>
  )
}
