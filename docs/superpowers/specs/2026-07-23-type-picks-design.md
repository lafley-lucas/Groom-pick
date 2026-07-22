# 타입 추천 전용 페이지(/test/picks) 설계 — 2026-07-23

## 배경 (MJ 피드백)
v2 타입 리포트에서 "다른 추천템 보기"를 누르면 최대 9개가 한번에 쏟아지고, 카드마다 사용법·성분
설명이 길어 가독성이 떨어진다. 리포트에서 제품을 빼고, 버튼 → 전용 페이지로 분리한다.

## 확정 결정 (MJ 3택)
1. 결과 페이지: 제품 리스트 **완전 제거**, "내 타입 화장품 추천받기" 버튼만.
2. 새 페이지 카드: **초간단**(썸네일+제품명+브랜드+가격+구매 링크). 사용법·성분 없음 — 기존
   ProductPicks `compact` 모드 재사용.
3. 대안 2개는 **단계별 접힘 토글**("다른 추천템 보기 (2)") — 한번에 쏟아지지 않음.
+ 추가 지시: 불필요한 글 전부 제거, 직관 우선.

## 구조 (A안: 스태시 기반, 백엔드 변경 0)
- 데이터: 리포트 응답을 라우터 state로 전달 + sessionStorage `gp_type_report_v2` 폴백(이중화).
  스태시 헬퍼는 `src/survey/typeReportStash.ts`로 분리(SurveyV2와 공유). 둘 다 없으면 /test 리다이렉트.
- 그룹핑: `ProductCard.category` = v3 slot_id("CL-O","TO-S"…) → 접두사 매핑(CL 클렌징/TO 토너/
  MO 보습/SU 선크림, SE-H 수분세럼), 도착 순서(루틴 순서) 보존. 미지값은 원문 표기.
- 화면 `TypePicks`(/test/picks): Kicker 맞춤 추천 / Head "{코드} 타입 추천템" / 광고 아님 Notice
  한 줄 / 단계별 ProductPicks(compact+collapsible, instrumentId 전달) / BundleCta(수요 신호) /
  리포트로 돌아가기·홈으로. 그 외 텍스트 0.
- 안전: severe 게이트 리포트로 진입 시 제품 대신 피부과 카드(버튼 자체가 안 보이지만 딥링크 방어).
- 트래킹: 클릭 link_clicked+instrument_id 유지, GA `picks_view_v2`.
- 범위 밖: 백엔드, 기존 /picks(스캔용), 설문 화면.

## 테스트
TypePicks: 그룹핑·초간단(사용법 텍스트 부재)·단계별 토글·리포트 없음 리다이렉트·severe 방어·
GA/트래킹 전달. TypeReportView: 제품 리스트 부재 + 버튼 존재·클릭 시 /test/picks(state.report).
기존 스위트 회귀 0.
