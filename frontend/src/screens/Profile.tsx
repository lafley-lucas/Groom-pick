// 프로필 탭 — 경량. 레벨/레벨명 + 계정(카카오 로그인) + 설정 자리표시 + 익명 기기 ID.
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { getProgress, postAuthLink, type ProgressResponse } from "../api";
import { getDeviceId } from "../device";
import { supabase } from "../supabase";
import { KAKAO_CHANNEL_CHAT_URL, openContactChannel } from "../config/contact";

const card: CSSProperties = {
  marginTop: 12,
  padding: "var(--nl-card-pad)",
  borderRadius: "var(--nl-card-radius)",
  background: "var(--nl-surface)",
  border: "1px solid var(--nl-border)",
};

function Row({
  label,
  hint,
  disabled = false,
  onClick,
}: {
  label: string;
  hint?: string;
  disabled?: boolean;
  onClick?: () => void;
}) {
  const clickable = !!onClick && !disabled;
  return (
    <div
      role={clickable ? "button" : undefined}
      tabIndex={clickable ? 0 : undefined}
      onClick={clickable ? onClick : undefined}
      onKeyDown={
        clickable
          ? (e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onClick?.();
              }
            }
          : undefined
      }
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        padding: "13px var(--nl-card-pad)",
        borderBottom: "1px solid var(--nl-border)",
        opacity: disabled ? 0.55 : 1,
        cursor: clickable ? "pointer" : "default",
      }}
    >
      <span style={{ fontSize: 14, color: "var(--nl-text-primary)" }}>{label}</span>
      <span style={{ fontSize: 12, color: "var(--nl-text-muted)" }}>{hint ?? "›"}</span>
    </div>
  );
}

export default function Profile() {
  const [progress, setProgress] = useState<ProgressResponse | null>(null);
  // 로그인 상태: nick(표시 닉네임). null = 비로그인. supabase 미설정이면 버튼은 '준비중'.
  const [nick, setNick] = useState<string | null>(null);
  const linkedFor = useRef<string | null>(null); // 같은 세션 중복 link 방지

  useEffect(() => {
    getProgress()
      .then(setProgress)
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!supabase) return;
    // 카카오 로그인 콜백 처리: 세션이 잡히면 백엔드에 토큰을 보내 이 기기 유저를 계정에 연결.
    async function applySession(session: { access_token: string; user?: { user_metadata?: Record<string, unknown> } } | null) {
      if (!session) {
        setNick(null);
        return;
      }
      const meta = session.user?.user_metadata ?? {};
      const metaNick =
        (meta.name as string) || (meta.nickname as string) || (meta.full_name as string) || "회원";
      setNick(metaNick);
      // 토큰당 한 번만 link 호출(불필요한 재요청 방지). 실패해도 화면은 로그인 상태 유지.
      if (linkedFor.current !== session.access_token) {
        linkedFor.current = session.access_token;
        try {
          const res = await postAuthLink(session.access_token);
          if (res.nickname) setNick(res.nickname);
        } catch {
          /* A5: 네트워크/검증 실패는 조용히 — 토큰/본문을 surface 하지 않는다. */
        }
      }
    }

    supabase.auth.getSession().then(({ data }) => applySession(data.session));
    const { data: sub } = supabase.auth.onAuthStateChange((_e, session) => {
      applySession(session);
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  async function loginKakao() {
    if (!supabase) return;
    // 같은 출처(/profile)로 복귀 — Supabase Site URL/redirect 허용목록에 등록돼 있어야 함.
    await supabase.auth.signInWithOAuth({
      provider: "kakao",
      options: {
        redirectTo: `${window.location.origin}/profile`,
        // 닉네임/프로필을 명시 요청(표시용). 이메일(account_email)은 GoTrue가 기본 포함하는데,
        // 카카오 '개인 개발자 비즈니스 등록' 후 이메일 동의항목을 켜야 KOE205가 풀린다(콘솔 설정).
        scopes: "profile_nickname profile_image",
      },
    });
  }

  async function logout() {
    if (!supabase) return;
    await supabase.auth.signOut();
    linkedFor.current = null;
    setNick(null);
  }

  const did = getDeviceId();
  const masked = did.length > 8 ? `${did.slice(0, 8)}…` : did;

  return (
    <div
      style={{
        maxWidth: "var(--nl-app-max)",
        margin: "0 auto",
        padding: "8px var(--nl-screen-pad-x) 24px",
      }}
    >
      <header style={{ padding: "18px 0 8px" }}>
        <h1 style={{ fontSize: 20, fontWeight: 800, letterSpacing: "-0.02em", margin: 0 }}>프로필</h1>
      </header>

      <div style={{ ...card, display: "flex", alignItems: "center", gap: 14 }}>
        <div
          style={{
            width: 46,
            height: 46,
            borderRadius: 99,
            background: "var(--nl-accent-soft)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            color: "var(--nl-accent)",
            fontWeight: 800,
          }}
          aria-hidden
        >
          {progress ? progress.level : "–"}
        </div>
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: 15, fontWeight: 700 }}>
            {progress ? progress.level_name : "그루밍 입문자"}
          </div>
          <div style={{ fontSize: 12, color: "var(--nl-text-muted)" }}>
            {progress ? `Lv.${progress.level} · ${progress.total_xp}XP` : "불러오는 중…"}
          </div>
        </div>
      </div>

      <div style={{ fontSize: 11, fontWeight: 600, color: "var(--nl-text-muted)", margin: "20px 0 6px" }}>
        계정
      </div>
      {nick ? (
        // 로그인됨: 닉네임 + 로그아웃.
        <div style={{ ...card, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <span style={{ fontSize: 14, fontWeight: 600 }}>{nick}님 · 카카오 연결됨</span>
          <button
            type="button"
            onClick={logout}
            style={{
              background: "transparent",
              border: "1px solid var(--nl-border)",
              borderRadius: "var(--nl-radius-sm)",
              color: "var(--nl-text-secondary)",
              fontSize: 12,
              padding: "7px 12px",
              cursor: "pointer",
              fontFamily: "inherit",
            }}
          >
            로그아웃
          </button>
        </div>
      ) : supabase ? (
        // 설정됨(키 있음): 실제 카카오 로그인 버튼.
        <button
          type="button"
          onClick={loginKakao}
          style={{
            width: "100%",
            padding: "14px",
            borderRadius: "var(--nl-card-radius)",
            border: "none",
            background: "#FEE500", // 카카오 브랜드 노랑(로그인 버튼 한정 — 결과/평가 UI엔 신호등색 금지)
            color: "#191600",
            fontSize: 15,
            fontWeight: 700,
            cursor: "pointer",
            fontFamily: "inherit",
          }}
        >
          카카오로 로그인
        </button>
      ) : (
        // 미설정(키 없음): 준비중.
        <div style={{ ...card, padding: 0, overflow: "hidden" }}>
          <Row label="카카오로 로그인" hint="준비중" disabled />
        </div>
      )}

      <div style={{ fontSize: 11, fontWeight: 600, color: "var(--nl-text-muted)", margin: "20px 0 6px" }}>
        설정
      </div>
      <div style={{ ...card, padding: 0, overflow: "hidden" }}>
        <Row label="알림" hint="준비중" disabled />
        <Row label="데이터·개인정보" />
        {/* 문의하기 → 카카오톡 채널 채팅(설정 시). URL 미설정이면 '준비중'으로 안전 폴백. */}
        {KAKAO_CHANNEL_CHAT_URL ? (
          <Row label="문의하기" hint="카톡 ›" onClick={() => openContactChannel()} />
        ) : (
          <Row label="문의하기" hint="준비중" disabled />
        )}
      </div>

      <p style={{ fontSize: 11, color: "var(--nl-text-faint)", marginTop: 18, textAlign: "center" }}>
        익명 기기 ID: {masked}
      </p>
    </div>
  );
}
