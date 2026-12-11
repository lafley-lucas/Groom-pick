// 결과 보기 직전 로그인 게이트(결정: 결과를 로그인 뒤로). 카카오 로그인(주) +
// '로그인 없이 결과만 볼게'(보조 — 막다른 길 방지). 화면만 담당하고, 로그인 전에 무엇을 보존해
// 어디로 돌아올지는 호출하는 쪽(onLogin)이 정한다: 사진 결과(Result)는 스캔을 stash하고 /result로,
// v2 설문(SurveyV2)은 이미 stash된 타입 리포트로 /test/quick|precision에 돌아온다.
import { Screen, Head, Body, LinkButton } from "../ui";

const DEFAULT_BODY =
  "로그인하면 분석 결과와 추천템이 저장돼, 다음에 오셔도 비포/애프터가 그대로 이어져요.";

export default function LoginGate({
  onLogin,
  onSkip,
  body = DEFAULT_BODY,
}: {
  onLogin: () => void;
  onSkip: () => void;
  body?: string;
}) {
  return (
    <Screen>
      <Head>거의 다 됐어요!</Head>
      <Body>{body}</Body>
      <button
        type="button"
        onClick={onLogin}
        style={{
          width: "100%",
          marginTop: 18,
          padding: "15px",
          borderRadius: "var(--nl-card-radius)",
          border: "none",
          background: "#FEE500", // 카카오 브랜드 노랑(로그인 버튼 한정)
          color: "#191600",
          fontSize: 15,
          fontWeight: 700,
          cursor: "pointer",
          fontFamily: "inherit",
        }}
      >
        카카오로 로그인하고 결과 보기
      </button>
      <LinkButton onClick={onSkip}>로그인 없이 결과만 볼게요</LinkButton>
    </Screen>
  );
}
