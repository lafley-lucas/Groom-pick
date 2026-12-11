// 카카오 로그인 동기화(모든 라우트 공통, 화면 없음).
// 1) 복귀 보정: 로그인 직전 loginWithKakao가 적어 둔 경로가 있으면, Supabase가 URL의 토큰 처리를
//    끝낸 뒤(getSession은 초기화를 기다린다) 그 경로로 옮긴다. 이미 제자리면 기록만 지운다.
// 2) 연결 보장: 세션이 있으면 이 기기를 계정에 연결한다. 어느 화면으로 들어오든, 지난번 연결이
//    실패했어도 앱에 들어올 때마다 다시 확인한다(성공 기록이 있으면 요청 없이 끝).
import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "../supabase";
import { hasLoginReturn, linkKakaoSession, popLoginReturn } from "../auth";

export default function AuthSync() {
  const nav = useNavigate();
  useEffect(() => {
    if (!supabase) return;
    let alive = true;
    const returning = hasLoginReturn();
    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (data.session) void linkKakaoSession();
      })
      .catch(() => {})
      .finally(() => {
        if (!alive || !returning) return;
        const target = popLoginReturn();
        if (target && window.location.pathname !== target) nav(target, { replace: true });
      });
    // 이 탭에서 새로 로그인되는 순간(다른 화면의 로그인 버튼 포함)에도 바로 연결.
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_IN" && session) void linkKakaoSession();
    });
    return () => {
      alive = false;
      sub.subscription.unsubscribe();
    };
    // 앱 진입 시 1회 — 로그인 왕복은 항상 전체 페이지 로드로 돌아온다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}
