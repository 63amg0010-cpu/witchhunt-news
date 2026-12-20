import { comparisonCards } from '../lib/reading'
import { LEAN_LABEL, type NewsEvent } from '../types'
import SummaryBox from '../components/SummaryBox'
import { splitSentences } from '../lib/text'
import { coverageLabel } from '../lib/bias'
import { HeadlineCompare, ReportTimeline, Sources } from '../components/ReadingTools'
import { IconClock, IconSplit } from '../components/icons'
import { Bar, SaveButton } from '../components/Header'
import { Distribution } from '../components/BiasBar'

export type Tool = 'compare' | 'timeline' | 'all'
interface Props {
  context: React.ReactNode
  event: NewsEvent
  saved: boolean
  archived: boolean
  onSave: () => void
  onBack?: () => void
  onOpenArticle: (articleId: string) => void
  tool?: Tool
  onTool: (tool: Tool) => void
  pair?: string[]
  onPair: (pair: string[]) => void
}

export default function DetailScreen({
  context,
  event,
  onBack,
  onOpenArticle,
  saved,
  archived,
  onSave,
  tool,
  onTool,
  pair,
  onPair,
}: Props) {
  const { views, articles } = event
  const cards = comparisonCards(event)
  const meta = archived ? '저장 당시 자료' : event.timeAgo
  const save = <SaveButton saved={saved} onSave={onSave} />
  const all = () => onTool('all')
  const sources = <Sources items={articles} open={onOpenArticle} />
  if (tool)
    return (
      <>
        <Bar title={{ compare: '제목 비교', timeline: '타임라인', all: '언론사별 기사' }[tool]} back={onBack}>
          {save}
        </Bar>
        <div className="pad">
          <h1>{event.title}</h1>
          {tool === 'compare' && (
            <>
              <HeadlineCompare event={event} open={onOpenArticle} pair={pair} onPair={onPair} />
              <button className="cta" onClick={all}>
                기사 {articles.length}건 모두 보기 〉
              </button>
            </>
          )}
          {tool === 'timeline' && <ReportTimeline event={event} open={onOpenArticle} />}
          {tool === 'all' && sources}
        </div>
      </>
    )

  return (
    <>
      <section className="night">
        <Bar title="사건 분석" back={onBack}>
          {save}
        </Bar>
        <div className="darkin">
          <div className="meta">
            {event.category} · {meta} · {coverageLabel(event)}
          </div>
          <h1>{event.title}</h1>
          <div className={'dataflex' + (cards.length ? ' paired' : '')}>
            <Distribution event={event} onAll={all} />
            {!!cards.length && (
              <div className="viewpoints">
                {cards.map((v) => (
                  <button
                    className={'view ' + v.lean}
                    key={v.articleId}
                    onClick={() => onOpenArticle(v.articleId)}
                  >
                    <b>
                      {LEAN_LABEL[v.lean]} · {v.outlet}
                      <span>↗</span>
                    </b>
                    <span className="take">{v.text}</span>
                    {!views && <span className="headline-hint">기사 제목</span>}
                  </button>
                ))}
              </div>
            )}
          </div>
          {views?.issue && (
            <p className="focus">
              <b>쟁점</b> {views.issue}
            </p>
          )}
          <div className="quick">
            {articles.length > 1 && (
              <button onClick={() => onTool('compare')}>
                <IconSplit size={17} />
                제목 비교
              </button>
            )}
            <button onClick={() => onTool('timeline')}>
              <IconClock size={17} />
              타임라인
            </button>
          </div>
        </div>
      </section>
      <div className="below">
        {(event.summary || event.background) && (
          <section className="card storytext">
            <SummaryBox fallback={event.summary} />
            {event.background && (
              <>
                <h3>사건의 배경</h3>
                {splitSentences(event.background).map((s, i) => (
                  <p key={i}>{s}</p>
                ))}
              </>
            )}
          </section>
        )}
        {context}
        {sources}
        <p className="note">
          언론사 분류는 참고용이며 개별 기사의 논조와 다를 수 있어요. 보도 분포에서는 분류할 수 있는 매체를 한
          번씩 셉니다.
        </p>
      </div>
    </>
  )
}
