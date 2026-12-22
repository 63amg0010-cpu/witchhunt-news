// 앱 전체에서 쓰는 데이터 모양(타입) 정의

// 성향: 진보 / 중도 / 보수
export type Lean = 'prog' | 'center' | 'cons'

// 성향 비율(%) — 세 값의 합은 100
export interface BiasRatio {
  prog: number
  center: number
  cons: number
}

// 언론사별 기사 하나
export interface Article {
  id: string
  outlet: string // 언론사명 (가상)
  lean: Lean // 그 언론사의 성향
  title: string // 그 언론사가 뽑은 제목
  url: string // 원문 링크 (1단계에서는 가상)
  timeAgo?: string // 그 기사 보도 시각 ("3시간 전") — 있을 때만
  publishedAt?: string // 기사 원문 보도 시각(ISO) — 시간 표시를 다시 계산할 때 사용
  summary?: string // 기사 간단 요약 (네이버 검색 결과의 설명) — 있을 때만
}

// 사건(이슈) 하나
// ===== 이슈 해설 =====
// 뉴스가 '무슨 일'만 알려준다면, 이슈 해설은 '무슨 뜻이고 나한테 무슨 상관인지'를 쉽게 풀어준다.
export interface IssueTerm {
  word: string // 어려운 말
  desc: string // 쉬운 풀이
}
export interface IssueIntent {
  label: string // 해석의 짧은 이름 (예: "협상용 압박")
  text: string // 그렇게 보는 이유
}
export interface IssueExplain {
  sourceUrl?: string
  eventId?: string // 연결된 사건(있으면 그 뉴스로 이동)
  createdAt?: string
  imageUrl?: string // 썸네일 — 연결된 사건의 대표 사진을 재사용
  imageSourceUrl?: string // 사진 원본을 찾을 기사 주소(og:image 대체용)
  category: string
  title: string // 쉬운 말로 다시 지은 이슈 제목
  oneLine: string // 한 줄 요약
  whatHappened: string // 무슨 일이 있었나 (사실 정리)
  terms: IssueTerm[] // 어려운 말 풀이
  meaning: string // 이게 무슨 의미냐면
  intents: IssueIntent[] // 왜 이런 일이 벌어졌나 (가능한 해석들 — 단정하지 않음)
  impact: string // 나한테 무슨 상관?
  watch: string // 앞으로 이걸 보면 된다
}

// 한 진영의 논조 한 칸 (근거가 된 실제 기사로 이동할 수 있게 articleId를 함께 들고 있다)
export interface ViewTake {
  sourceUrl?: string
  lean: Lean
  outlet: string
  articleId: string
  text: string
}

export interface NewsEvent {
  summarySourceUrl?: string
  summarizedAt?: string
  life?: { topic: string; question: string; answer: string; basis: string; sourceUrl?: string }[]
  related?: { id: string; kind: 'reply' | 'original' | 'related'; source: string; at: string }[]
  id: string
  category: '정치' | '경제' | '사회' | '국제' | '주식' | '크립토' | '예측시장'
  title: string
  imageUrl: string // 기본/대체 썸네일 (샘플 데이터용 사진)
  imageSourceUrl?: string // 대표기사 주소 — 여기서 실제 사진(og:image)을 가져옴
  summary?: string // 사건 간단 요약 (대표 기사 요약) — 있을 때만
  background?: string // 사건 배경 설명 (맥락) — 있을 때만
  importance?: number // 코덱스가 매긴 중요도 1~10 (정렬용) — 있을 때만
  // 진영별 주장 — AI가 양 진영 기사를 읽고 "각 진영이 이 사건을 두고 무엇을 주장하는지" 쓴 것.
  // (있는 진영 중 가장 벌어진 둘. 진보가 없으면 중도 vs 보수가 될 수 있다)
  views?: {
    issue?: string // 쟁점 한 줄 — 두 진영이 '무엇을 두고' 갈리는지
    left: ViewTake
    right: ViewTake
  }
  outletCount: number // 보도 언론사 수 (보도량 = 정렬 보조)
  timeAgo: string // "3시간 전" 같은 표시
  publishedAt?: string // 대표기사 보도 시각(ISO) — 최신순 정렬·시간 재계산용
  firstSeen?: string // 피드에 처음 등장한 시각(ISO) — 시각 추정 보조
  bias: BiasRatio
  biasWarning: boolean // 한쪽 진영만 집중 보도 중인지
  dominantLean?: Lean // 편향 경고일 때 어느 쪽으로 쏠렸는지
  frameProg: string // 진보 매체 제목 (프레임 차이 비교용)
  frameCons: string // 보수 매체 제목
  history?: Article[]
  articles: Article[]
}

// 성향 한글 이름
export const LEAN_LABEL: Record<Lean, string> = {
  prog: '진보',
  center: '중도',
  cons: '보수',
}

export interface DebatePersona {
  id: string
  name: string
  initial: string
  role: string
  bio: string
  topics?: string[]
  conflicts?: string[]
}
export interface DebateMessage {
  id: string
  personaId: string
  replyTo: string | null
  text: string
}
export interface DebateThread {
  id: string
  eventId?: string | null
  category: string
  title: string
  issueSummary: string
  messages: DebateMessage[]
  pointSummary: string
}
export interface DebatesData {
  generatedAt?: string
  personas: DebatePersona[]
  threads: DebateThread[]
}
