// 피부 타입 테스트 단일 진입점(핸드오프 §B-1) — 트랙 선택 카드 2장.
// 사진 카피·권한 요청 없음(CP-1). "진단" 금지 — 테스트/리포트 언어만.
import { useNavigate } from "react-router-dom";
import { usePageMeta } from "../seo";
import { Screen, Kicker, Head, Body, ChoiceCard, LinkButton } from "../ui";

export default function TrackSelect() {
  usePageMeta(
    "남자 피부 타입 테스트 — 간단 체크·정밀 리포트 | 그룸픽",
    "설문만으로 바우만 16타입 기반 내 피부 타입을 확인하고 맞춤 루틴을 추천받아요. 무료.",
  );
  const nav = useNavigate();
  return (
    <Screen>
      <Kicker>피부 타입 테스트</Kicker>
      <Head>어떤 걸로 해볼까요?</Head>
      <Body>둘 다 결과에서 타입과 맞춤 루틴을 알려드려요. 언제든 정밀 리포트로 확정할 수 있어요.</Body>

      <div style={{ marginTop: 20 }}>
        <ChoiceCard
          title="간단 체크 · 12문항 · 약 1분"
          sub="빠르게 내 타입 경향을 확인해요"
          onClick={() => nav("/test/quick")}
        />
        <ChoiceCard
          title="정밀 리포트 · 64문항 · 약 5분"
          sub="4축을 촘촘하게 재서 타입을 확정해요"
          onClick={() => nav("/test/precision")}
          emphasis
        />
      </div>

      <LinkButton onClick={() => nav("/")}>홈으로</LinkButton>
    </Screen>
  );
}
