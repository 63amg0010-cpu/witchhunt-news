// 가상 자료만 사용한다. 전용 임시 폴더에서 운영용 초안·검수·저장·복구 경로를 통과해야 한다.
import { join } from 'node:path'
import { createEditor } from './lib-editor.mjs'
import { generate, prompt, reviewedRows } from './lib-ai.mjs'
import { readJson } from './lib-files.mjs'
import { parseResults } from './lib-quality.mjs'
import { screen } from './lib-review.mjs'

const short =
  '다솔시의회는 새 도서관 건립 예산을 승인했다. 다솔시는 도서관 문을 8월에 열 계획이다. 주민들은 도서관이 멀어 이용하기 어렵다며 시의회에 청원서를 제출했다. 새 도서관은 주민센터 옆에 들어선다.'
const medium = [
  '해솔시는 시내버스 환승 요금을 면제하는 시범 사업을 시작한다고 발표했다.',
  '사업은 4월에 시작해 9월까지 이어진다. 시는 출퇴근길에 버스를 갈아타는 시민의 교통비 부담을 줄이려고 이 사업을 마련했다.',
  '그동안 외곽 지역 주민들은 도심으로 이동할 때 직행 노선이 없어 버스를 여러 번 갈아타야 했다.',
  '주민들은 버스를 바꿔 탈 때마다 요금을 다시 내는 점을 불편으로 꼽았다. 지역 주민협의회는 교통비를 줄여 달라는 의견을 시에 전달했다.',
  '시범 사업에는 시에서 운영하는 일반 시내버스만 참여한다. 광역버스와 공항버스는 참여 대상에서 빠진다.',
  '승객이 처음 이용하는 버스에서는 기존 요금을 그대로 낸다. 하차할 때 교통카드를 단말기에 대고 하차 기록을 남겨야 한다.',
  '하차 기록이 없으면 환승 할인이 적용되지 않는다. 현금 승객은 이용 내역을 확인할 수 없어 할인 대상에 포함되지 않는다.',
  '시는 버스 정류장과 주민센터에 안내문을 붙이기로 했다. 교통카드 이용 내역에서 할인 적용 여부를 볼 수 있다.',
  '시는 시범 기간에 승객 수와 교통비 변화를 조사한다. 조사 결과를 바탕으로 사업을 연장할지 결정한다.',
].join(' ')
const long = [
  '나래시는 맞벌이 가정의 돌봄 공백을 줄이기 위해 초등학생 대상 저녁 돌봄 교실을 열기로 결정했다.',
  '시는 3월부터 관내 공립 초등학교 도서실에서 저녁 돌봄 교실을 운영한다고 발표했다.',
  '기존 돌봄 교실은 오후 5시에 끝났다. 새로 여는 교실은 평일 오후 5시부터 오후 8시까지 문을 연다.',
  '시는 학부모 간담회에서 퇴근 전 자녀를 맡길 곳이 부족하다는 의견을 들었다.',
  '학부모들은 아이가 혼자 집에서 기다리는 시간이 길어져 안전이 걱정된다고 말했다.',
  '인근 직장에 다니는 부모도 대중교통을 이용하면 기존 교실이 문을 닫는 시각에 맞춰 도착하기 어려웠다.',
  '일부 가정은 자녀를 따로 학원에 보내면서 추가 비용을 부담해 왔다.',
  '나래시 교육지원청은 별도 건물을 새로 짓기보다 수업이 끝난 학교 공간을 쓰면 준비 기간을 줄일 수 있다고 설명했다.',
  '교육지원청은 각 학교와 협의해 학생들이 걸어서 이동할 수 있는 장소를 우선 선정했다.',
  '나래시의회는 운영 인력과 간식 비용을 포함한 사업 예산을 의결했다.',
  '시는 예산이 확보돼 학부모가 별도 이용료를 내지 않아도 된다고 밝혔다.',
  '학생들은 수업을 마친 뒤 담당 교사의 안내를 받아 도서실로 이동한다.',
  '돌봄 전담 인력이 책 읽기와 놀이 활동을 지도한다. 저녁 시간에는 학교에서 간단한 식사를 제공한다.',
  '식품 알레르기가 있는 학생의 보호자는 신청서에 관련 정보를 기재할 수 있다.',
  '신청 대상은 나래시 공립 초등학교에 다니는 학생이다. 보호자는 학교 홈페이지에서 신청서를 내려받을 수 있다.',
  '신청서는 학생이 다니는 학교 행정실에 제출한다. 방문하기 어려운 가정은 학교 전자우편으로도 접수할 수 있다.',
  '신청자가 정원보다 많으면 보호자가 늦게까지 일하는 가정의 자녀를 우선 선정한다.',
  '학교는 선정 결과와 대기 순서를 보호자에게 개별 통보한다. 취소하는 학생이 나오면 대기 순서대로 연락한다.',
  '학생이 귀가할 때는 사전에 등록한 보호자가 학교에 와서 직접 데려가야 한다.',
  '학교는 학생이 교실에 도착하거나 보호자와 함께 귀가하면 휴대전화로 알림을 보낸다.',
  '주말과 공휴일에는 운영하지 않는다. 방학 중 운영 시간은 별도 수요 조사를 거쳐 학교별로 정한다.',
  '시는 첫 학기 이용자 수와 대기 인원을 공개할 예정이다. 시는 대기자가 많은 학교를 중심으로 교실을 추가할지 검토한다.',
  '시 교육위원회는 학기 말에 학부모 의견과 예산 집행 결과를 함께 살펴보기로 했다.',
  '교육지원청은 조사 결과에 따라 다음 학기의 참여 학교 명단과 운영 시간을 발표할 계획이다.',
].join(' ')

export const samples = [short, medium, long].map((text, i) => ({
  editorialVersion: 3,
  id: 'sample-' + i,
  category: '사회',
  text,
  title: [
    '다솔시의회, 도서관 건립 예산 승인',
    '해솔시, 시내버스 환승 요금 면제 시범 사업',
    '나래시, 초등학생 저녁 돌봄 교실 운영',
  ][i],
}))

export async function verifyProduction(dir, call) {
  const report = {}
  const askAI = createEditor({ dir, call, report, writePrompt: prompt, verify: true })
  const until = Date.now() + 10 * 60000
  async function check(rows, issues) {
    const result = await generate(rows, issues, { dir, report, askAI, until })
    if (result.count !== rows.length) throw Error(result.reason || 'sample')
    const raw = JSON.stringify(readJson(join(dir, issues ? '_issue_out.json' : '_summaries.json')))
    const parsed = parseResults(raw, rows, issues)
    const checked = reviewedRows(issues, dir)
    for (const row of rows) {
      const copy = parsed.get(row.eventId || row.id)
      if (!screen(row, copy) || !checked(row, copy)) throw Error('sample')
    }
    return parsed
  }
  const articles = await check(samples, false)
  const item = articles.get('sample-2')
  await check(
    [
      {
        editorialVersion: 3,
        eventId: 'issue-sample',
        category: '사회',
        title: item.headline,
        mainText: long,
        otherText: '',
        summary: item.summary,
        background: item.background,
        articleTitles: [],
      },
    ],
    true,
  )
}
