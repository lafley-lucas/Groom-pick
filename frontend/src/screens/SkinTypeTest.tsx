// 피부타입 테스트 자리표시 화면 — 핸드오프(groompick_handoff_copy_skintype_260612.md PART B)의
// "30초 피부타입 테스트"(3문항·셀피 불필요·결정론 판정, B2 금지: 2차 LLM ❌)가 들어올 자리.
// 홈 캐러셀이 먼저 배포되므로 막다른 길(§9-A)이 되지 않게 준비중 안내 + 회복 경로(사진 분석)를 둔다.
// 설문 구현 시 이 컴포넌트를 본 설문 플로우로 교체하면 된다(라우트 /skin-type 유지).
// 톤: 진단어 금지(#8) — '테스트/타입'이라 말하고 '진단'이라 하지 않는다.
import { useNavigate } from "react-router-dom";
import { Screen, Kicker, Head, Body, PrimaryButton, LinkButton } from "../ui";

export default function SkinTypeTest() {
  const nav = useNavigate();
  return (
    <Screen>
      <Kicker>피부타입</Kicker>
      <Head>30초 피부타입 테스트, 곧 열려요</Head>
      <Body>
        사진 없이 3문항만 답하면 내 피부타입과 맞는 추천까지 알려주는 테스트를 준비하고 있어.
        조금만 기다려줘 — 그동안은 사진 분석으로 더 정확하게 볼 수 있어.
      </Body>
      <PrimaryButton onClick={() => nav("/start")}>사진으로 먼저 분석해보기</PrimaryButton>
      <LinkButton onClick={() => nav("/")}>홈으로</LinkButton>
    </Screen>
  );
}
