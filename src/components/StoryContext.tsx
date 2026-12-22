import { useId, useState } from 'react'
import type { NewsEvent } from '../types'
import { sourceKey } from '../../shared/feed.mjs'
import { allReports } from '../lib/reading'
import './story-context.css'

const label = { reply: '반론', original: '앞선 주장', related: '관련 기사' }
function outlet(event: NewsEvent) {
  const key = sourceKey(event.summarySourceUrl)
  return key ? allReports(event).find((a) => sourceKey(a.url) === key)?.outlet : undefined
}
function SymbolIcon({ path }: { path: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={path} />
    </svg>
  )
}
function Impact({ event }: { event: NewsEvent }) {
  const [topic, setTopic] = useState('')
  const [open, setOpen] = useState(false)
  const evidenceId = useId()
  const topics = event.life
    ?.filter((item) => item.basis && item.question && item.answer && item.topic)
    .slice(0, 2)
  const current = topics?.find((item) => item.topic === topic) ?? topics?.[0]
  const url = sourceKey(current?.sourceUrl || event.summarySourceUrl)
  const report = allReports(event).find((a) => sourceKey(a.url) === url)
  if (!topics || !current || !url || (current.sourceUrl && !report)) return null
  return (
    <section className="context-card card">
      <h2>
        <SymbolIcon path="M3 10 12 3l9 7v10H3zM9 20v-7h6v7" />내 생활에는 어떤 영향이 있나요?
      </h2>
      {topics.length > 1 ? (
        <div className="context-topics" role="group" aria-label="생활 주제">
          {topics.map((item) => (
            <button
              key={item.topic}
              aria-pressed={current.topic === item.topic}
              onClick={() => {
                if (item !== current) {
                  setTopic(item.topic)
                  setOpen(false)
                }
              }}
            >
              {item.topic}
            </button>
          ))}
        </div>
      ) : (
        <span className="context-topic">{current.topic}</span>
      )}
      <div className="context-impact">
        <div aria-live="polite" aria-atomic="true">
          <strong>{current.question}</strong>
          <p>{current.answer}</p>
        </div>
        <button
          className="context-why"
          aria-controls={evidenceId}
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open ? '기사 근거 접기' : '기사 근거 보기'}
          <SymbolIcon path="m6 9 6 6 6-6" />
        </button>
        <div className="context-evidence" hidden={!open} id={evidenceId}>
          <small>근거가 된 기사 요약</small>
          <p>{current.basis}</p>
          <a href={url} target="_blank" rel="noreferrer">
            {report?.outlet} 원문 보기 <span aria-hidden="true">↗</span>
          </a>
        </div>
      </div>
    </section>
  )
}
type Props = { event: NewsEvent; events: NewsEvent[]; onOpen: (id: string) => void }
export default function StoryContext({ event, events, onOpen }: Props) {
  const links = (event.related ?? [])
    .flatMap((link) => {
      const target = events.find((e) => e.id === link.id)
      if (
        !target ||
        target.id === event.id ||
        !link.at ||
        link.at !== target.summarizedAt ||
        !link.source ||
        link.source !== target.summarySourceUrl ||
        !Object.prototype.hasOwnProperty.call(label, link.kind)
      )
        return []
      return [{ target, kind: link.kind }]
    })
    .slice(0, 2)
  return (
    <>
      <Impact event={event} />
      {links.length > 0 && (
        <section className="context-card card">
          <h2>
            <SymbolIcon path="m10 14 4-4m-6 0-3 3a4.25 4.25 0 0 0 6 6l3-3M10 8l3-3a4.25 4.25 0 0 1 6 6l-3 3" />
            함께 읽으면 좋은 기사
          </h2>
          {links.map(({ target, kind }) => (
            <button className="context-link" key={target.id} onClick={() => onOpen(target.id)}>
              <span>
                <small>
                  <em className={kind}>{label[kind]}</em>
                  {outlet(target) ?? target.category}
                </small>
                <strong>{target.title}</strong>
              </span>
              <SymbolIcon path="m9 5 7 7-7 7" />
            </button>
          ))}
        </section>
      )}
    </>
  )
}
