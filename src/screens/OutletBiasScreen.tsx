import { OUTLETS_BY_LEAN } from '../data/outletBias'
import { LEAN_LABEL } from '../types'
import { Bar } from '../components/Header'

export default function OutletBiasScreen({
  onBack,
  onSearch,
}: {
  onBack: () => void
  onSearch: (q: string) => void
}) {
  return (
    <>
      <Bar title="언론사 성향" back={onBack} />
      <div className="pad">
        <h1>언론사 분류 기준</h1>
        <p className="sub">
          언론사를 기준으로 분류합니다. 개별 기사의 주장이나 독자의 성향을 판단하지 않아요. 매체 이름을 누르면
          관련 뉴스를 검색할 수 있어요.
        </p>
        {(['prog', 'center', 'cons'] as const).map((k) => (
          <section key={k} className="card media">
            <h3 className={k}>
              <i className="dot" />
              {LEAN_LABEL[k]} {OUTLETS_BY_LEAN[k].length}곳
            </h3>
            <div>
              {OUTLETS_BY_LEAN[k].map((name) => (
                <button key={name} onClick={() => onSearch(name)}>
                  {name}
                </button>
              ))}
            </div>
          </section>
        ))}
        <section className="card storytext">
          <h3>경고는 언제 표시하나요?</h3>
          <p>
            정치·사회·국제 분야에서 진보와 보수 매체의 보도가 모두 있고 그중 한쪽이 75% 이상이면 보도 쏠림으로
            표시해요. 한쪽만 3곳 이상 확인되면 반대쪽 보도 미확인으로 표시해요.
          </p>
          <p>
            목록에 없는 언론사는 성향 비율 계산에서 빠집니다. 수집한 기사 기준이므로 전체 언론의 보도 상황과
            다를 수 있어요.
          </p>
        </section>
      </div>
    </>
  )
}
