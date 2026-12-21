import { followups, confirmsFollowup, unrelated } from '../shared/story.mjs'
import { fromSource } from './lib-dates.mjs'
import { fetchRetry, sleep } from './lib-fetch.mjs'
import { decodeEntities } from './lib-quality.mjs'
import { sourceKey } from '../shared/feed.mjs'

// 새 라이브러리 설치 없이 Windows에서 첫 업데이트 직후에도 동작해야 한다.
// 본문 시작 뒤 페이지 전체를 읽지 않고 같은 깊이의 닫는 태그에서 끝낸다.
function bodyBlocks(html) {
  const blocks = []
  const stack = []
  const page = html
    .slice(0, 1500000)
    .replace(/<!--[\s\S]*?-->|<(script|style|head|noscript|svg|iframe)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ')
  const token = /<(\/?)([a-z][\w-]*)\b([^>]{0,3000})>|([^<]+)/gi
  for (const [, close, name, attrs, text] of page.matchAll(token)) {
    const top = stack.at(-1)
    if (text) {
      if (top?.block && !top.skip) top.block.parts.push(text)
      continue
    }
    const tag = name.toLowerCase()
    const boundary = /^(?:br|div|p|section|li|article|h[1-6]|table)$/.test(tag)
    if (boundary && top?.block) top.block.parts.push('\n')
    if (close) {
      for (let i = stack.length - 1; i >= 0; i--)
        if (stack[i].tag === tag) {
          stack.length = i
          break
        }
      continue
    }
    if (
      /^(?:br|hr|img|meta|input|link|source|area|embed|base|col|wbr|track|param)$/.test(tag) ||
      attrs.endsWith('/')
    )
      continue
    const labels = [...attrs.matchAll(/\b(?:id|class)=["']([^"']*)["']/gi)].map((m) => m[1]).join(' ')
    const skip =
      top?.skip ||
      /^(?:nav|header|footer|aside|figure|figcaption|form|button|video|picture|table)$/.test(tag) ||
      /copyright|promotion|banner|dablewidget|related|relation\b|recommend|reporter|byline|imgfloating|caption|article_report|(?:^|[ _-])(?:ad\d*|ads|sns|share|comment|photo|video)(?:$|[ _-])/i.test(
        labels,
      )
    let block = top?.block
    const priority = /itemprop\s*=\s*["']?articleBody/i.test(attrs)
      ? 4
      : /(?:^|\s)(?:newsviewcont|news_body|article-body-text|main_text|articlebodycontent|dic_area|view_content|article[_-]?(?:body|text|content)|news[_-]?(?:body|text|contents))(?:\s|$)/i.test(
            labels,
          )
        ? 3
        : tag === 'article'
          ? 2
          : tag === 'main'
            ? 1
            : 0
    if (!skip && priority > (block?.priority || 0)) {
      block = { priority, parts: [] }
      blocks.push(block)
    }
    stack.push({ tag, skip, block })
  }
  return blocks.sort((a, b) => b.priority - a.priority)
}
function readable(raw) {
  const lines = decodeEntities(raw)
    .split(/\n/)
    .map((s) => s.trim().replace(/\s+/g, ' '))
  const parts = []
  for (const line of lines) {
    if (
      /^(?:무단 전재|저작권자|관련\s*기사|많이 본|Copyright|ⓒ|▶\s*관련|기자 프로필|[※■]?\s*기사\s*제보)/i.test(
        line,
      )
    )
      break
    if (
      line.length < 13 ||
      /^(?:▲|광고|로그인|구독하기|사진[ =]|영상취재|영상편집|\[사진)|@\w+\.[a-z]+$/i.test(line)
    )
      continue
    parts.push(line)
  }
  const value = parts
    .join(' ')
    .replace(/\s+/g, ' ')
    .replace(
      /\s+(?:[\w.+-]+@[\w.-]+|URL이 복사되었습니다|◎공감언론|\[email protected\]|[<\[]?(?:Copyright|저작권자|ⓒ)|All rights reserved|무단\s*전재).{0,240}$/i,
      '',
    )
    .replace(/^\[[^\]]{2,26} 기자\]\s*/, '')
    .replace(
      /\s+(?:\((?:영상취재|사진=)|연합뉴스TV 기사문의|\[\s*[^\]]{1,25} 기자 \/|\[ⓒ|[가-힣]{2,5} 기자\([^)]*@).*$/,
      '',
    )
    .trim()
  if (
    value.length < 100 ||
    !/[가-힣]{2}/.test(value) ||
    /�{2,}|구독자 전용|자동입력 방지|로그인 후 이용/.test(value)
  )
    return ''
  if (value.length <= 4800) return value
  const truncated = value.slice(0, 4800)
  return truncated.slice(0, Math.max(0, truncated.lastIndexOf('. ') + 1)) || truncated
}

export function extractBody(html) {
  const blocks = bodyBlocks(html)
  for (const b of blocks) {
    if (b.priority < blocks[0].priority) break
    const text = readable(b.parts.join(''))
    if (text) return text
  }
  for (const m of html
    .slice(0, 1500000)
    .matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const object = JSON.parse(m[1])
      for (const x of [object].flatMap((v) => v?.['@graph'] || v).flat()) {
        if (typeof x?.articleBody === 'string') {
          const text = readable(x.articleBody.replace(/<[^>]*>/g, ' '))
          if (text) return text
        }
      }
    } catch {}
  }
  return ''
}

export async function primaryBody(ev, get = articleBody) {
  const verified = ev.articles?.find((a) => a.url === ev.summarySourceUrl)
  const url = verified?.url || ev._repUrl || ev.imageSourceUrl
  // 같은 사건의 진행 사실은 더 늦게 발행된 원문 본문에서 확인한다.
  const newer = followups(ev)
  for (const a of newer.slice(0, 2)) {
    const text = await get(a.url, ev.id)
    if (text && confirmsFollowup(ev, text)) {
      return {
        sourceUrl: a.url,
        sourceTitle: a.title,
        text,
        alternate: true,
        followup: true,
        ...fromSource(text, a.publishedAt),
      }
    }
  }
  if (newer.length) return null
  const original = await get(url, ev.id)
  if (original) {
    const article = [...(ev.articles || []), ...(ev.history || [])].find(
      (a) => sourceKey(a.url) === sourceKey(url),
    )
    return {
      sourceUrl: url,
      ...(verified && url !== (ev._repUrl || ev.imageSourceUrl) ? { alternate: true } : {}),
      text: original,
      sourceTitle: article?.title || ev.title,
      ...fromSource(original, article?.publishedAt),
    }
  }
  const seen = new Set([sourceKey(url)])
  for (const article of ev.articles || []) {
    const key = sourceKey(article.url)
    if (!key || seen.has(key) || unrelated(ev.title, article.title)) continue
    if (seen.size >= 4) break
    seen.add(key)
    const text = await get(article.url, ev.id)
    if (text)
      return {
        sourceUrl: article.url,
        text,
        sourceTitle: article.title,
        alternate: true,
        ...fromSource(text, article.publishedAt),
      }
  }
  return null
}

export function sourceMatches(row, ev) {
  const key = sourceKey(row.sourceUrl)
  return (
    (row.eventTitle || row.title) === ev.title &&
    !!key &&
    (key === sourceKey(ev._repUrl || ev.imageSourceUrl) ||
      (row.alternate === true &&
        ev.articles.some((a) => key === sourceKey(a.url) && a.title === row.sourceTitle)))
  )
}

// 여러 사건 또는 성향 비교에서 같은 주소를 두 번 요청하지 않는다.
const cache = new Map()
export async function articleBody(url, id) {
  if (!/^https?:\/\//i.test(url)) return ''
  if (cache.has(url)) return cache.get(url)
  if (Date.now() >= Number(process.env.WITCHHUNT_STEP_END)) return ''
  await sleep(250)
  let text = ''
  try {
    text = await fetchRetry(
      url.replace(/^http:\/\//i, 'https://'),
      { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; HannunBot/1.0)' } },
      {
        retries: 2,
        timeoutMs: 8500,
        read: async (r) => {
          const bytes = await r.arrayBuffer()
          const head = new TextDecoder().decode(bytes.slice(0, 2048))
          const encoding = /charset=["']?(euc-kr|cp949|ks_c_5601)/i.test(
            (r.headers.get('content-type') || '') + head,
          )
            ? 'euc-kr'
            : 'utf-8'
          return extractBody(new TextDecoder(encoding).decode(bytes))
        },
      },
    )
    if (!text) console.warn('본문 부족', id)
  } catch (e) {
    console.warn('본문 요청 실패', id, e.message)
  }
  cache.set(url, text)
  return text
}
