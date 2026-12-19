// --- 도메인 → 언론사명 + 성향 ---
const DOMAIN_OUTLET = {
  'hani.co.kr': { name: '한겨레', lean: 'prog' },
  'khan.co.kr': { name: '경향신문', lean: 'prog' },
  'ohmynews.com': { name: '오마이뉴스', lean: 'prog' },
  'pressian.com': { name: '프레시안', lean: 'prog' },
  'mediatoday.co.kr': { name: '미디어오늘', lean: 'prog' },
  'newstapa.org': { name: '뉴스타파', lean: 'prog' },
  'vop.co.kr': { name: '민중의소리', lean: 'prog' },
  'imbc.com': { name: 'MBC', lean: 'prog' },
  'yna.co.kr': { name: '연합뉴스', lean: 'center' },
  'yonhapnewstv.co.kr': { name: '연합뉴스TV', lean: 'center' },
  'news1.kr': { name: '뉴스1', lean: 'center' },
  'newsis.com': { name: '뉴시스', lean: 'center' },
  'kbs.co.kr': { name: 'KBS', lean: 'center' },
  'ytn.co.kr': { name: 'YTN', lean: 'center' },
  'sbs.co.kr': { name: 'SBS', lean: 'center' },
  'hankookilbo.com': { name: '한국일보', lean: 'center' },
  'seoul.co.kr': { name: '서울신문', lean: 'center' },
  'kmib.co.kr': { name: '국민일보', lean: 'center' },
  'nocutnews.co.kr': { name: '노컷뉴스', lean: 'center' },
  'jtbc.co.kr': { name: 'JTBC', lean: 'center' },
  'mt.co.kr': { name: '머니투데이', lean: 'center' },
  'asiae.co.kr': { name: '아시아경제', lean: 'center' },
  'heraldcorp.com': { name: '헤럴드경제', lean: 'center' },
  'edaily.co.kr': { name: '이데일리', lean: 'center' },
  'fnnews.com': { name: '파이낸셜뉴스', lean: 'center' },
  'newspim.com': { name: '뉴스핌', lean: 'center' },
  'ajunews.com': { name: '아주경제', lean: 'center' },
  'etoday.co.kr': { name: '이투데이', lean: 'center' },
  'bizwatch.co.kr': { name: '비즈워치', lean: 'center' },
  'bloter.net': { name: '블로터', lean: 'center' },
  'ddaily.co.kr': { name: '디지털데일리', lean: 'center' },
  'zdnet.co.kr': { name: '지디넷코리아', lean: 'center' },
  'sisain.co.kr': { name: '시사IN', lean: 'prog' },
  'joongang.co.kr': { name: '중앙일보', lean: 'center' },
  'joins.com': { name: '중앙일보', lean: 'center' },
  // 전문지(크립토·예측시장·IT — 정파성 낮아 중도 취급)
  'tokenpost.kr': { name: '토큰포스트', lean: 'center' },
  'coinreaders.com': { name: '코인리더스', lean: 'center' },
  'digitaltoday.co.kr': { name: '디지털투데이', lean: 'center' },
  'blockmedia.co.kr': { name: '블록미디어', lean: 'center' },
  'coindeskkorea.com': { name: '코인데스크코리아', lean: 'center' },
  'decenter.kr': { name: '디센터', lean: 'center' },
  'sisajournal.com': { name: '시사저널', lean: 'center' },
  'etnews.com': { name: '전자신문', lean: 'center' },
  'chosun.com': { name: '조선일보', lean: 'cons' },
  'donga.com': { name: '동아일보', lean: 'cons' },
  'munhwa.com': { name: '문화일보', lean: 'cons' },
  'segye.com': { name: '세계일보', lean: 'cons' },
  'tvchosun.com': { name: 'TV조선', lean: 'cons' },
  'ichannela.com': { name: '채널A', lean: 'cons' },
  'mbn.co.kr': { name: 'MBN', lean: 'cons' },
  'hankyung.com': { name: '한국경제', lean: 'cons' },
  'mk.co.kr': { name: '매일경제', lean: 'cons' },
  'sedaily.com': { name: '서울경제', lean: 'cons' },
  'dt.co.kr': { name: '디지털타임스', lean: 'cons' },
  'dailian.co.kr': { name: '데일리안', lean: 'cons' },
}
export function outletFromUrl(url) {
  if (!url) return null
  let host = ''
  try {
    host = new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return null
  }
  for (const d of Object.keys(DOMAIN_OUTLET)) {
    if (host === d || host.endsWith('.' + d)) return DOMAIN_OUTLET[d]
  }
  return null
}


export const outlets = new Map(Object.values(DOMAIN_OUTLET).map(({ name, lean }) => [name, lean]))
