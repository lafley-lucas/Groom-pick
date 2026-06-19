// 스캔 직후·결과 보기 전 로그인 게이트(결정: 결과를 로그인 뒤로). 카카오 로그인(주) +
// '로그인 없이 결과만 볼게'(보조 — 막다른 길 방지). 로그인 누르면 결과를 sessionStorage에 잠깐
// 저장하고 카카오로 이동 → 돌아오면 /result가 복원해 결과+추천템까지 보여준다.
import { Screen, Head, Body, LinkButton } from "../ui";
import type { ScanResponse } from "../api";
import { stashScan } from "../scanStash";
import { loginWithKakao } from "../auth";

export default function LoginGate({ scan, onSkip }: { scan: ScanResponse; onSkip: () => void }) {
  function login() {
    stashScan(scan); // 리다이렉트 왕복 동안 결과 보존(사진 없음, #9)
    loginWithKakao("/result"); // 돌아오면 /result가 stash에서 복원
  }
  return (
    <Screen>
      <Head>거의 다 됐어요!</Head>
      <Body>로그인하면 분석 결과와 추천템이 저장돼, 다음에 오셔도 비포/애프터가 그대로 이어져요.</Body>
      <button
        type="button"
        onClick={login}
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
