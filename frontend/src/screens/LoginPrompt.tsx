// 결과 직후 카카오 로그인 권유(결정: 첫 분석 결과 직후 노출). 이미 로그인했거나 Supabase 키가
// 없으면 아무것도 렌더하지 않는다(앱이 안 깨짐). 로그인 성공 콜백/계정연결은 /profile에서 처리되므로
// redirectTo를 /profile로 둔다(돌아오면 'OO님 카카오 연결됨'). 진행도는 device_id 기준이라 유실 없음.
import { useEffect, useState, type CSSProperties } from "react";
import { supabase } from "../supabase";

const card: CSSProperties = {
  marginTop: 18,
  padding: "var(--nl-card-pad)",
  borderRadius: "var(--nl-card-radius)",
  background: "var(--nl-surface)",
  border: "1px solid var(--nl-border)",
};

export default function LoginPrompt() {
  // null = 아직 모름(렌더 보류), true = 로그인됨, false = 비로그인.
  const [loggedIn, setLoggedIn] = useState<boolean | null>(null);

  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => setLoggedIn(!!data.session));
  }, []);

  // 키 미설정 / 이미 로그인 / 상태 미확정이면 노출 안 함.
  if (!supabase || loggedIn !== false) return null;

  function login() {
    supabase?.auth.signInWithOAuth({
      provider: "kakao",
      options: {
        redirectTo: `${window.location.origin}/profile`,
        scopes: "profile_nickname profile_image",
      },
    });
  }

  return (
    <div style={card}>
      <div style={{ fontSize: 14, fontWeight: 700 }}>이 결과, 저장해둘까?</div>
      <div style={{ fontSize: 12, color: "var(--nl-text-muted)", marginTop: 4, lineHeight: 1.5 }}>
        로그인하면 다음에 와도 비포/애프터와 진행도가 그대로 이어져.
      </div>
      <button
        type="button"
        onClick={login}
        style={{
          width: "100%",
          marginTop: 12,
          padding: "13px",
          borderRadius: "var(--nl-card-radius)",
          border: "none",
          background: "#FEE500", // 카카오 브랜드 노랑(로그인 버튼 한정)
          color: "#191600",
          fontSize: 14,
          fontWeight: 700,
          cursor: "pointer",
          fontFamily: "inherit",
        }}
      >
        카카오로 로그인하고 저장
      </button>
    </div>
  );
}
