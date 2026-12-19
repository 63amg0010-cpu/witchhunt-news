import { useState } from 'react'
import { LEAN_LABEL, type Article, type NewsEvent } from '../types'
import { allReports, otherSide, reportTime } from '../lib/reading'

type Open = (id: string) => void

// 편향 판정 없이 제목에 실제로 쓰인 표현만 대조한다.
function Headline({ article, other, open }: {article: Article; other: Article; open: Open}) {
  const words = new Set(other.title.toLowerCase().match(/[가-힣a-z0-9]+/g))
  return (
    <button className={'vs-pane vs-pane--' + article.lean} onClick={() => open(article.id)}>
      <div className={'vs-pane__tag lean-' + article.lean}>{article.outlet} · {LEAN_LABEL[article.lean]}</div>
      <p className="vs-pane__quote">{article.title.split(/([가-힣A-Za-z0-9]+)/).map((word, i) =>
        i % 2 && word.length > 1 && !words.has(word.toLowerCase()) ? <mark key={i}>{word}</mark> : word
      )}</p>
      <span className={'vs-pane__more lean-' + article.lean}>기사 보기 ›</span>
    </button>
  )
}

export function HeadlineCompare({ event, open }: {event: NewsEvent; open: Open}) {
  const items = event.articles
  const first = items.find(a => a.lean === 'prog') ?? items[0]
  const [leftId, setLeft] = useState(first.id)
  const [rightId, setRight] = useState(otherSide(items, first)[0]?.id)
  const left = items.find(a => a.id === leftId) ?? first
  const right = items.find(a => a.id === rightId && a.id !== left.id) ?? items.find(a => a.id !== left.id)
  if (!right) return null
  return (
    <details className="reading-tools">
      <summary>언론사 제목 비교</summary>
      <div className="compare__pair">
        <div className="compare-tools">
          {[left, right].map((article, i) => (
            <select key={i} aria-label={i === 0 ? '첫 번째 언론사' : '두 번째 언론사'}
              value={article.id} onChange={e => {
                const next = items.find(a => a.id === e.target.value)!
                if (i === 0) {
                  if (next.id === right.id) setRight(left.id)
                  setLeft(next.id)
                } else {
                  if (next.id === left.id) setLeft(right.id)
                  setRight(next.id)
                }
              }}>
              {items.map(a => <option key={a.id} value={a.id}>{a.outlet} · {LEAN_LABEL[a.lean]}</option>)}
            </select>
          ))}
        </div>
        <p className="tool-note">한쪽 제목에만 나온 단어에 밑줄을 그었어요. 조사와 띄어쓰기에 따라 달라질 수 있어요.</p>
        <Headline article={left} other={right} open={open} />
        <Headline article={right} other={left} open={open} />
      </div>
    </details>
  )
}

export function ReportTimeline({ event, open }: {event: NewsEvent; open: Open}) {
  const reports = allReports(event).sort((a,b) => (reportTime(a) || Infinity) - (reportTime(b) || Infinity))
  const dated = reports.filter(reportTime)
  const format = new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  })
  return (
    <details className="reading-tools">
      <summary>사건 타임라인 · {reports.length}건</summary>
      <p className="tool-note">수집한 보도를 발행 순서로 정리했어요. 한국 시간 기준이며 시각 미상 기사는 맨 아래에 있어요.</p>
      <ol className="timeline">
        {reports.map(a => <li key={a.id}>
          <button onClick={() => open(a.id)}>
            <span>{a === dated[0] ? '첫 보도 · ' : a === dated[dated.length-1] ? '최근 보도 · ' : ''}
              {reportTime(a) ? format.format(reportTime(a)) : '시각 미상'} · {a.outlet}</span>
            {a.title}
          </button>
        </li>)}
      </ol>
    </details>
  )
}

export function Opposite({ event, article, open }: {event: NewsEvent; article: Article; open: Open}) {
  const alternatives = otherSide(event.articles, article)
  return (
    <details className="reading-tools">
      <summary>{article.lean === 'center' ? '다른 성향의 기사 보기' : '반대편 시각 보기'}</summary>
      <p className="tool-note">{alternatives.length
        ? '언론사 분류를 기준으로 골랐어요. 실제 기사 내용은 비슷할 수 있어요.'
        : '수집한 기사에서 비교할 다른 성향의 보도를 확인하지 못했어요.'}</p>
      {alternatives.map(a => <button className="article-row" key={a.id} onClick={() => open(a.id)}>
        <span className="article-row__body">
          <b className={'lean-' + a.lean}>{a.outlet} · {LEAN_LABEL[a.lean]}</b>
          <span className="article-row__title">{a.title}</span>
        </span>
        <span className="article-row__arrow">›</span>
      </button>)}
    </details>
  )
}
