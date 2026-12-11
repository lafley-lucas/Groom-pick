// 카카오(Supabase) 로그인 헬퍼 — 결과 게이트/홈/프로필 공용.
// OAuth는 페이지 전체 리다이렉트라(인앱 팝업 아님) redirectPath로 돌아온다. linkKakaoSession은
// 현재 세션을 백엔드에 연결(기기→계정)하며 access_token만 본문으로 보낸다(A5: 토큰/본문 비로깅).
import { supabase } from "./supabase";
import { HttpError, postAuthLink } from "./api";
import { getDeviceId } from "./device";

// 로그인 왕복 후 돌아갈 경로. Supabase 리다이렉트 허용목록에 경로가 없으면 Site URL로 떨어지므로,
// 떠나기 전에 경로를 적어 두고 AuthSync가 다른 곳에 떨어진 경우에도 원래 화면으로 되돌린다.
const RETURN_KEY = "gp_login_return";
const RETURN_TTL_MS = 10 * 60 * 1000; // 카카오에서 그냥 이탈한 기록이 나중 방문을 끌고 가지 않게
// 결과 전 게이트에서 '로그인 없이'를 고른 결과에는 새로고침해도 다시 묻지 않는다. 새 결과가 나오면
// clearLoginGateSkipped()로 지워서, 설문을 끝낼 때마다(비로그인이면) 게이트가 항상 뜬다.
const GATE_SKIP_KEY = "gp_login_gate_skipped";
// 서버가 연결을 확인한 (카카오 계정, 기기) 쌍. 없으면 다음 진입 때 다시 연결을 시도한다.
const LINKED_KEY = "gp_kakao_linked";

export function loginWithKakao(redirectPath: string): void {
  try {
    sessionStorage.setItem(RETURN_KEY, JSON.stringify({ path: redirectPath, at: Date.now() }));
  } catch {
    /* noop — 기록 없이도 허용목록에 있는 경로면 그대로 돌아온다 */
  }
  void supabase?.auth.signInWithOAuth({
    provider: "kakao",
    options: {
      redirectTo: `${window.location.origin}${redirectPath}`,
      scopes: "profile_nickname profile_image",
    },
  });
}

/** 로그인 직전에 적어 둔 복귀 경로를 꺼내며 지운다. 없거나 오래됐으면 null. */
export function popLoginReturn(): string | null {
  try {
    const raw = sessionStorage.getItem(RETURN_KEY);
    if (!raw) return null;
    sessionStorage.removeItem(RETURN_KEY);
    const { path, at } = JSON.parse(raw) as { path?: unknown; at?: unknown };
    if (typeof path !== "string" || !path.startsWith("/") || path.startsWith("//")) return null;
    if (typeof at !== "number" || Date.now() - at > RETURN_TTL_MS) return null;
    return path;
  } catch {
    return null;
  }
}

/** 로그인 복귀 기록이 남아 있는지(꺼내지 않음). */
export function hasLoginReturn(): boolean {
  try {
    return sessionStorage.getItem(RETURN_KEY) !== null;
  } catch {
    return false;
  }
}

export function markLoginGateSkipped(): void {
  try {
    sessionStorage.setItem(GATE_SKIP_KEY, "1");
  } catch {
    /* noop */
  }
}

export function clearLoginGateSkipped(): void {
  try {
    sessionStorage.removeItem(GATE_SKIP_KEY);
  } catch {
    /* noop */
  }
}

export function isLoginGateSkipped(): boolean {
  try {
    return sessionStorage.getItem(GATE_SKIP_KEY) === "1";
  } catch {
    return false;
  }
}

function linkedMarker(authUserId: string): string {
  return `${authUserId}:${getDeviceId()}`;
}

function isMarkedLinked(authUserId: string): boolean {
  try {
    return localStorage.getItem(LINKED_KEY) === linkedMarker(authUserId);
  } catch {
    return false;
  }
}

function markLinked(authUserId: string): void {
  try {
    localStorage.setItem(LINKED_KEY, linkedMarker(authUserId));
  } catch {
    /* noop — 다음 진입 때 한 번 더 연결(서버는 멱등) */
  }
}

// 409(이 기기가 다른 카카오 계정에 이미 연결) / 400(요청 자체 오류)은 다시 보내도 같다.
// 401은 토큰 무효 외에 서버→Supabase 검증 호출의 일시 실패도 같은 코드라 재시도 대상이다.
function isRetryable(err: unknown): boolean {
  if (err instanceof HttpError) return err.status !== 409 && err.status !== 400;
  return true; // 네트워크(서버 잠듦·끊김)
}

const RETRY_DELAYS_MS = [1500, 4000, 10000];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let inflight: Promise<string | null> | null = null;

/**
 * 로그인 세션이 있으면 이 기기 유저를 계정에 연결하고 닉네임을 반환(세션 없으면 null).
 * 서버 확인까지 최대 4번 시도하고, 성공하면 (계정, 기기) 쌍을 기록해 다음부턴 건너뛴다.
 * 실패로 끝나면 기록이 없으니 다음 앱 진입 때 AuthSync가 다시 시도한다. 동시에 여러 곳에서
 * 불러도 요청은 하나만 나간다.
 */
export function linkKakaoSession(): Promise<string | null> {
  if (!supabase) return Promise.resolve(null);
  if (!inflight) {
    inflight = doLink().finally(() => {
      inflight = null;
    });
  }
  return inflight;
}

async function doLink(): Promise<string | null> {
  const { data } = await supabase!.auth.getSession();
  const session = data.session;
  if (!session) return null;
  const meta = (session.user?.user_metadata ?? {}) as Record<string, unknown>;
  const fallbackNick = typeof meta.name === "string" ? meta.name : null;
  const authUserId: string | undefined = session.user?.id;
  if (authUserId && isMarkedLinked(authUserId)) return fallbackNick;

  for (let attempt = 0; ; attempt++) {
    try {
      // 재시도 사이에 토큰이 갱신됐을 수 있어 매번 최신 세션의 토큰을 쓴다.
      const fresh = (await supabase!.auth.getSession()).data.session ?? session;
      const r = await postAuthLink(fresh.access_token);
      const linkedId = fresh.user?.id ?? authUserId;
      if (linkedId) markLinked(linkedId);
      return r.nickname ?? fallbackNick;
    } catch (err) {
      if (!isRetryable(err) || attempt >= RETRY_DELAYS_MS.length) return null; // A5: 조용히
      await sleep(RETRY_DELAYS_MS[attempt]);
    }
  }
}
