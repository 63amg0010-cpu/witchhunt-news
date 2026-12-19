import { Fragment } from 'react'
import { LEAN_LABEL, type Article, type NewsEvent } from '../types'
import { allReports, comparisonCards, otherSide, reportTime } from '../lib/reading'
import { IconInfo, IconSwap } from './icons'

type Open = (id: string) => void

export function Sources({ items, open, bare }: { items: Article[]; open: Open; bare?: boolean }) {
  const rows = items.map((a) => (
    <button key={a.id} className="source" onClick={() => open(a.id)}>
      <span>
        <small className={a.lean}>
          {a.outlet} · {LEAN_LABEL[a.lean]}
        </small>
        <strong>{a.title}</strong>
      </span>
      <span>〉</span>
    </button>
  ))
  return bare ? (
    <>{rows}</>
  ) : (
    <section className="card feed">
      <h3>언론사별 기사 {items.length}건</h3>
      {rows}
    </section>
  )
}

export function HeadlineCompare({
  event,
  open,
  pair,
  onPair,
}: {
  event: NewsEvent
  open: Open
  pair?: string[]
  onPair: (pair: string[]) => void
}) {
  const items = event.articles
  const [first, second] = comparisonCards(event)
  const left =
    items.find((a) => a.id === (pair?.[0] ?? first?.articleId)) ??
    items.find((a) => a.lean === 'prog') ??
    items[0]
  if (!left) return null
  const right =
    items.find((a) => a.id === (pair?.[1] ?? second?.articleId) && a.id !== left.id) ??
    otherSide(items, left)[0] ??
    items.find((a) => a.id !== left.id)
  if (!right) return <p className="note">비교할 기사가 부족해요.</p>
  const swap = () => onPair([right.id, left.id])
  const select = (index: number, article: Article) => (
    <select
      aria-label={index === 0 ? '첫 번째 언론사' : '두 번째 언론사'}
      value={article.id}
      onChange={(e) => {
        const id = e.target.value
        const next = [left.id, right.id]
        if (id === next[1 - index]) return swap()
        next[index] = id
        onPair(next)
      }}
    >
      {items.map((a) => (
        <option key={a.id} value={a.id}>
          {a.outlet}
        </option>
      ))}
    </select>
  )
  return (
    <>
      <div className="selects">
        {select(0, left)}
        <button className="ib" aria-label="순서 바꾸기" onClick={swap}>
          <IconSwap />
        </button>
        {select(1, right)}
      </div>
      {[left, right].map((a, i) => {
        const words = new Set((i ? left : right).title.toLowerCase().match(/[가-힣a-z0-9]+/g))
        const view = [event.views?.left, event.views?.right].find((v) => v?.articleId === a.id)
        return (
          <article key={a.id} className={'card quote ' + a.lean}>
            <div className="between">
              <strong>
                <i className="dot" />
                {a.outlet} · {LEAN_LABEL[a.lean]}
              </strong>
              <button className="quiet" onClick={() => open(a.id)}>
                기사 보기 〉
              </button>
            </div>
            <h3>
              <button onClick={() => open(a.id)}>
                {a.title
                  .split(/([가-힣A-Za-z0-9]+)/)
                  .map((word, j) =>
                    j % 2 && word.length > 1 && !words.has(word.toLowerCase()) ? (
                      <mark key={j}>{word}</mark>
                    ) : (
                      word
                    ),
                  )}
              </button>
            </h3>
            {view && <p>{view.text}</p>}
          </article>
        )
      })}
      <p className="note">
        <IconInfo size={16} />
        한쪽 제목에만 나온 단어에 밑줄을 그었어요. 조사와 띄어쓰기에 따라 달라질 수 있어요.
      </p>
    </>
  )
}

export function ReportTimeline({ event, open }: { event: NewsEvent; open: Open }) {
  const reports = allReports(event).sort((a, b) => (reportTime(a) || Infinity) - (reportTime(b) || Infinity))
  const times = reports.map((a) =>
    reportTime(a) ? new Date(reportTime(a) + 9 * 3600000).toISOString() : null,
  )
  const dated = times.filter(Boolean).length
  return (
    <>
      <p className="sub">수집한 보도 {reports.length}건을 발행 순서로 정리했어요. 한국 시간 기준이에요.</p>
      <section className="card tl">
        {reports.map((a, i) => {
          const date = times[i]?.slice(0, 10)
          return (
            <Fragment key={a.id}>
              {(!i || date !== times[i - 1]?.slice(0, 10)) && (
                <h3>{date?.split('-').join('.') || '발행 시각 미상'}</h3>
              )}
              <button className="moment" onClick={() => open(a.id)}>
                <span className="stamp">{times[i]?.slice(11, 16) || '—'}</span>
                <i className={'dot ' + a.lean} />
                <span>
                  <strong className={a.lean}>{a.outlet}</strong>
                  {date && <small>{!i ? ' · 첫 보도' : i === dated - 1 ? ' · 최근 보도' : ''}</small>}
                  <span className="report-title">{a.title}</span>
                </span>
              </button>
            </Fragment>
          )
        })}
      </section>
    </>
  )
}
