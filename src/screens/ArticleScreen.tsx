import { LEAN_LABEL, type NewsEvent } from '../types'
import { allReports, otherSide, reportTime } from '../lib/reading'
import { Sources } from '../components/ReadingTools'
import SummaryBox from '../components/SummaryBox'
import { Bar, SaveButton } from '../components/Header'

interface Props {
  event: NewsEvent
  articleId: string
  onBack: () => void
  onOpenArticle: (articleId: string) => void
  saved: boolean
  onSave: () => void
}

export default function ArticleScreen({ event, articleId, onBack, onOpenArticle, saved, onSave }: Props) {
  const article = allReports(event).find((a) => a.id === articleId)
  const bar = (
    <Bar back={onBack} title="기사 보기">
      <SaveButton saved={saved} onSave={onSave} />
    </Bar>
  )
  if (!article)
    return (
      <>
        {bar}
        <p className="empty">기사를 찾을 수 없어요.</p>
      </>
    )
  const view = [event.views?.left, event.views?.right].find((v) => v?.articleId === articleId)
  const alternatives = otherSide(event.articles, article)
  const others = event.articles.filter((a) => a.id !== article.id && !alternatives.includes(a))
  return (
    <>
      {bar}
      <div className="pad">
        <article className="card storytext">
          <b className={article.lean}>
            <i className="dot" />
            {article.outlet} · {LEAN_LABEL[article.lean]}
          </b>
          <h1>{article.title}</h1>
          <small>
            {reportTime(article)
              ? new Date(reportTime(article)).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' }) +
                ' (한국 시간)'
              : '발행 시각 미상'}
          </small>
          {view && (
            <>
              <h3>이 매체가 강조한 점</h3>
              <p>{view.text}</p>
            </>
          )}
          <SummaryBox
            excerpt
            fallback={
              article.summary === event.summary && article.url !== event.imageSourceUrl
                ? undefined
                : article.summary
            }
          />
          <a className="cta" href={article.url} target="_blank" rel="noreferrer">
            {article.outlet} 원문 보기 ↗
          </a>
          <div className="note">
            원문은 새 탭에서 열려요. 성향은 언론사 기준이며 개별 기사 내용과 다를 수 있어요.
          </div>
        </article>
        <section className="card feed">
          <h3>{article.lean === 'center' ? '다른 성향의 기사' : '반대편 시각'}</h3>
          {alternatives.length ? (
            <Sources items={alternatives} open={onOpenArticle} bare />
          ) : (
            <p className="note">수집한 기사에서 비교할 다른 성향의 보도를 확인하지 못했어요.</p>
          )}
        </section>
        {!!others.length && <Sources items={others} open={onOpenArticle} />}
      </div>
    </>
  )
}
