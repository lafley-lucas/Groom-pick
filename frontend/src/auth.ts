// 카카오(Supabase) 로그인 헬퍼 — 결과 게이트/홈/프로필 공용.
// OAuth는 페이지 전체 리다이렉트라(인앱 팝업 아님) redirectPath로 돌아온다. linkKakaoSession은
// 현재 세션을 백엔드에 연결(기기→계정)하며 access_token만 본문으로 보낸다(A5: 토큰/본문 비로깅).
import { supabase } from "./supabase";
import { postAuthLink } from "./api";

export function loginWithKakao(redirectPath: string): void {
  void supabase?.auth.signInWithOAuth({
    provider: "kakao",
    options: {
      redirectTo: `${window.location.origin}${redirectPath}`,
      scopes: "profile_nickname profile_image",
    },
  });
}

/** 로그인 세션이 있으면 이 기기를 계정에 연결하고 닉네임을 반환(없으면 null). 멱등(서버). */
export async function linkKakaoSession(): Promise<string | null> {
  if (!supabase) return null;
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) return null;
  try {
    const r = await postAuthLink(token);
    return r.nickname ?? null;
  } catch {
    return null; // A5: 네트워크/검증 실패는 조용히
  }
}
