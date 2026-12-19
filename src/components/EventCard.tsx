import { comparisonCards } from '../lib/reading'
import type { NewsEvent } from '../types'
import BiasBar from './BiasBar'
import Thumbnail from './Thumbnail'
import { biasBadge, coverageLabel } from '../lib/bias'
import { IconGraph, IconGlobe, IconArrow } from './icons'
import { SaveButton } from './Header'
import { splitSentences } from '../lib/text'

interface Props {
  event: NewsEvent
  onClick: () => void
  current?: boolean
  saved?: boolean
  onSave?: () => void
}

function BiasTag({ event }: { event: NewsEvent }) {
  const badge = biasBadge(event)
  return badge && <span className={'badge ' + badge.lean}>{badge.text}</span>
}

export function Lead({ event, onClick, saved, onSave }: Props) {
  const cards = comparisonCards(event)
  return (
    <article className="card lead">
      <div className="between">
        <span className="meta">
          <IconGlobe size={15} />
          {event.category} · {event.timeAgo} <BiasTag event={event} />
        </span>
        {onSave && <SaveButton saved={!!saved} onSave={onSave} />}
      </div>
      <button className="mainstory" onClick={onClick}>
        <span className="headline">{event.title}</span>
        <Thumbnail src={event.imageUrl} ogUrl={event.imageSourceUrl} className="hero" />
      </button>
      <BiasBar event={event} />
      {cards.length ? (
        <div className="intro">
          {cards.map((v) => (
            <div key={v.articleId}>
              <b className={v.lean}>{v.outlet}</b>
              <span>{event.views ? splitSentences(v.text)[0] : v.text}</span>
            </div>
          ))}
        </div>
      ) : (
        event.summary && <p className="leadtext">{splitSentences(event.summary)[0]}</p>
      )}
      <button className="cta" onClick={onClick}>
        <IconGraph size={17} />
        보도 분석 보기
        <IconArrow size={17} />
      </button>
    </article>
  )
}

export default function EventCard({ event, onClick, current, onSave }: Props) {
  return (
    <div className={'short' + (current ? ' current' : '')}>
      <button className="hit" onClick={onClick} aria-current={current || undefined}>
        {onSave && <Thumbnail src={event.imageUrl} ogUrl={event.imageSourceUrl} className="hero" />}
        <span className="brief">
          <small>
            {event.category} · {coverageLabel(event)} · {event.timeAgo}
          </small>
          <b>{event.title}</b>
          <BiasTag event={event} />
          <BiasBar event={event} compact />
        </span>
        {!onSave && <Thumbnail src={event.imageUrl} ogUrl={event.imageSourceUrl} />}
      </button>
      {onSave && <SaveButton saved onSave={onSave} />}
    </div>
  )
}
