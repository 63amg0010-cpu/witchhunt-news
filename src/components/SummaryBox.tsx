import { splitSentences } from '../lib/text'

// 원문 발췌가 잘렸거나 사진 설명·기자명 등이 섞여 있으면 표시하지 않는다.
export default function SummaryBox({ fallback, excerpt = false }: { fallback?: string; excerpt?: boolean }) {
  const text = fallback?.trim()
  if (
    !text ||
    !/[.!?。][”’"']?$/.test(text) ||
    (excerpt &&
      /…|\.\.\.|&(?:#?\w+);|사진\s*(?:=|제공)|기자(?:\s|[‘“=])|촬영|무단 전재|재배포|저작권자|@|\.([가-힣])/.test(
        text,
      ))
  )
    return null
  return (
    <div className="article-summary">
      <h3>{excerpt ? '기사 요약' : '무슨 일이 있었나'}</h3>
      <div className="article-summary__body">
        {splitSentences(text).map((s, i) => (
          <p key={i} className="article-summary__line">
            {s}
          </p>
        ))}
      </div>
    </div>
  )
}
