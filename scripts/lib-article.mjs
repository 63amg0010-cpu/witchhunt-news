import { fetchRetry, sleep } from './lib-fetch.mjs'
import { decodeEntities } from './lib-quality.mjs'

export function extractBody(html) {
  const page = html
    .slice(0, 1500000)
    .replace(
      /<(script|style|head|nav|aside|footer|header|form|noscript|iframe|svg)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,
      ' ',
    )
    .replace(/<!--[\s\S]*?-->/g, ' ')
  const article =
    page.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i)?.[1] ||
    page.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1] ||
    page
  const main =
    article.split(
      /<(?:div|section)\b[^>]*(?:id|class)=["'][^"']*(?:article[_-]?(?:body|text)|news[_-]?(?:body|text)|dic_area|view_content)[^"']*["'][^>]*>/i,
    )[1] || article
  const plain = decodeEntities(
    main.replace(/<\/?(?:p|br|div|li|section)\b[^>]*>/gi, '\n').replace(/<[^>]*>/g, ''),
  )
  const text = plain
    .split(/\n/)
    .map((s) => s.trim())
    .filter(
      (s) =>
        s.length > 12 &&
        !/^(?:무단 전재|저작권자|관련 기사|많이 본|광고|로그인|구독하기|Copyright|ⓒ)/i.test(s),
    )
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
  return text.length >= 100 && /[가-힣]{2}/.test(text) && !/�{2,}/.test(text) ? text.slice(0, 4800) : ''
}

// 여러 사건 또는 성향 비교에서 같은 주소를 두 번 요청하지 않는다.
const cache = new Map()
export async function articleBody(url, id) {
  if (!/^https?:\/\//i.test(url)) return ''
  if (cache.has(url)) return cache.get(url)
  await sleep(250)
  let text = ''
  try {
    text = await fetchRetry(
      url,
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
