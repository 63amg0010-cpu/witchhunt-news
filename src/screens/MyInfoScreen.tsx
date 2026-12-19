import { Bar, Brand } from '../components/Header'
import { IconBook, IconGraph, IconMoon, IconBookmark, IconSearch, IconInfo } from '../components/icons'

interface Props {
  dark: boolean
  onTheme: () => void
  onSaved: () => void
  onOpenOutletBias: () => void
  onSearch: () => void
  onIssues: () => void
  count: number
}

export default function MyInfoScreen({
  onOpenOutletBias,
  dark,
  onTheme,
  onSaved,
  count,
  onSearch,
  onIssues,
}: Props) {
  return (
    <>
      <Bar title="정보" />
      <div className="pad settings">
        <section className="card about">
          <Brand />
          <h3>같은 사건, 다른 시선</h3>
          <p>
            한 사건을 여러 언론사가 어떻게 다뤘는지 비교해 보세요. 각 매체가 무엇에 주목했는지 한눈에 살펴볼
            수 있어요.
          </p>
        </section>
        <h3 className="rowtitle">내 설정</h3>
        <div className="card preferences">
          <button className="setting" onClick={onSaved}>
            <IconBookmark />
            관심 사건<span>{count}건 〉</span>
          </button>
          <button className="setting" onClick={onTheme} role="switch" aria-checked={dark}>
            <IconMoon />
            다크 모드
            <span>
              <i className={'toggle' + (dark ? ' enabled' : '')} />
            </span>
          </button>
        </div>
        <h3 className="rowtitle">이용 안내</h3>
        <div className="card preferences">
          <button className="setting" onClick={onOpenOutletBias}>
            <IconGraph />
            언론사 성향과 경고 기준<span>〉</span>
          </button>
          <button className="setting" onClick={onIssues}>
            <IconBook />
            이슈 해설<span>〉</span>
          </button>
          <button className="setting" onClick={onSearch}>
            <IconSearch />
            뉴스 검색<span>〉</span>
          </button>
        </div>
        <p className="note">
          <IconInfo size={16} />
          관심 사건과 화면 설정은 현재 사용하는 브라우저에 저장돼요.
        </p>
      </div>
    </>
  )
}
